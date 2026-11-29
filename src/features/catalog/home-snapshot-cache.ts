import { createSafeAsyncStorage } from '@/theme/storage';
import type { CatalogMediaItem } from '@/types';
import type { ContentLanguage } from './normalizer';
import type { CatalogMode } from './provider-registry';
import {
  homeShelvesResponseSchema,
  type HomeShelf,
  type HomeShelvesResponse,
} from './repository';

export interface HomeSnapshotKeyParams {
  readonly catalogMode: CatalogMode;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode: boolean;
}

const HOME_SNAPSHOT_KEY_PREFIX = 'mangux.catalog.home.snapshot.v1';
const snapshotStorage = createSafeAsyncStorage();

function isNoStoreProvider(provider: CatalogMediaItem['provider']): boolean {
  return provider === 'kitsu' || provider === 'mangaupdates';
}

export function createHomeSnapshotStorageKey(params: HomeSnapshotKeyParams): string {
  const safeModeSegment = params.safeMode ? 'safe' : 'unrestricted';
  return `${HOME_SNAPSHOT_KEY_PREFIX}:${params.catalogMode}:${params.contentLanguage}:${params.region}:${safeModeSegment}`;
}

export function sanitizeHomeSnapshotForStorage(
  response: HomeShelvesResponse,
): HomeShelvesResponse | null {
  if (response.freshness.noStore) {
    return null;
  }

  const featured = response.featured.filter((item) => !isNoStoreProvider(item.provider));
  const shelves: HomeShelf[] = [];

  for (const shelf of response.shelves) {
    if (isNoStoreProvider(shelf.provider)) {
      continue;
    }
    const storableItems = shelf.items.filter((item) => !isNoStoreProvider(item.provider));
    if (storableItems.length === 0) {
      continue;
    }
    shelves.push({
      ...shelf,
      items: storableItems,
    });
  }

  if (featured.length === 0 && shelves.length === 0) {
    return null;
  }

  return {
    ...response,
    featured,
    shelves,
  };
}

export async function readHomeSnapshot(
  params: HomeSnapshotKeyParams,
): Promise<HomeShelvesResponse | null> {
  try {
    const raw = await snapshotStorage.getItem(createHomeSnapshotStorageKey(params));
    if (raw === null) {
      return null;
    }
    const parsedJson: unknown = JSON.parse(raw);
    const parsed = homeShelvesResponseSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return null;
    }
    const sanitized = sanitizeHomeSnapshotForStorage(parsed.data);
    if (sanitized === null) {
      return null;
    }
    return {
      ...sanitized,
      freshness: {
        ...sanitized.freshness,
        stale: true,
      },
    };
  } catch {
    return null;
  }
}

export async function writeHomeSnapshot(
  params: HomeSnapshotKeyParams,
  response: HomeShelvesResponse,
): Promise<void> {
  const sanitized = sanitizeHomeSnapshotForStorage(response);
  if (sanitized === null) {
    return;
  }
  try {
    await snapshotStorage.setItem(
      createHomeSnapshotStorageKey(params),
      JSON.stringify(sanitized),
    );
  } catch {
    return;
  }
}

export async function clearHomeSnapshot(params: HomeSnapshotKeyParams): Promise<void> {
  try {
    await snapshotStorage.removeItem(createHomeSnapshotStorageKey(params));
  } catch {
    return;
  }
}
