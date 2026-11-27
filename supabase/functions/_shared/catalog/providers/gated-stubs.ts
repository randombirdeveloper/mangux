import type {
  CanonicalMediaDetail,
  CanonicalMediaItem,
  CatalogProviderId,
  CatalogResult,
} from '../types.ts';
import {
  DEFAULT_PROVIDER_POLICIES,
  isProviderEnabled,
  type ProviderPolicy,
} from '../policy.ts';
import type {
  ProviderChangeEntry,
  ProviderChangesParams,
  ProviderDetailsParams,
  ProviderDiscoverParams,
  ProviderPageResult,
  ProviderPort,
  ProviderSearchParams,
  ProviderUserListImportParams,
} from './port.ts';

abstract class GatedStubProvider implements ProviderPort {
  public abstract readonly providerId: CatalogProviderId;
  private readonly policy: ProviderPolicy;

  constructor(policy: ProviderPolicy) {
    this.policy = policy;
  }

  public getPolicy(): ProviderPolicy {
    return this.policy;
  }

  private rejectForOperation<T>(operation: string): Promise<CatalogResult<T>> {
    if (!isProviderEnabled(this.policy)) {
      return Promise.resolve({
        ok: false,
        error: {
          kind: 'providerDisabled',
          provider: this.providerId,
          retryable: false,
        },
      });
    }
    return Promise.resolve({
      ok: false,
      error: {
        kind: 'unsupportedOperation',
        provider: this.providerId,
        operation,
        retryable: false,
      },
    });
  }

  public search(
    _params: ProviderSearchParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    return this.rejectForOperation('search');
  }

  public getDetails(_params: ProviderDetailsParams): Promise<CatalogResult<CanonicalMediaDetail>> {
    return this.rejectForOperation('getDetails');
  }

  public getDiscoverPage(
    _params: ProviderDiscoverParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    return this.rejectForOperation('getDiscoverPage');
  }

  public getChanges(
    _params: ProviderChangesParams,
  ): Promise<CatalogResult<ProviderPageResult<ProviderChangeEntry>>> {
    return this.rejectForOperation('getChanges');
  }

  public importUserList(
    _params: ProviderUserListImportParams,
  ): Promise<CatalogResult<readonly CanonicalMediaItem[]>> {
    return this.rejectForOperation('importUserList');
  }
}

export class AniListProvider extends GatedStubProvider {
  public readonly providerId = 'anilist';

  constructor(policy: ProviderPolicy = DEFAULT_PROVIDER_POLICIES.anilist) {
    super(policy);
  }
}

export class KitsuProvider extends GatedStubProvider {
  public readonly providerId = 'kitsu';

  constructor(policy: ProviderPolicy = DEFAULT_PROVIDER_POLICIES.kitsu) {
    super(policy);
  }
}

export class MalProvider extends GatedStubProvider {
  public readonly providerId = 'mal';

  constructor(policy: ProviderPolicy = DEFAULT_PROVIDER_POLICIES.mal) {
    super(policy);
  }
}

export class MangaUpdatesProvider extends GatedStubProvider {
  public readonly providerId = 'mangaupdates';

  constructor(policy: ProviderPolicy = DEFAULT_PROVIDER_POLICIES.mangaupdates) {
    super(policy);
  }
}
