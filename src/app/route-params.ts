import type { Href } from 'expo-router';
import { z } from 'zod';

import {
  authCallbackParamsSchema,
  sanitizeInternalReturnRoute,
} from '@/features/auth';
import type { DiscoverCategoryFilter } from '@/features/discover';
import { normalizeHandle, validateHandle } from '@/features/profile';
import { appConfig } from '@/lib/config';
import {
  discoverSortSchema,
  primaryMediaKindSchema,
  type DiscoverSort,
  type PrimaryMediaKind,
} from '@/types';

const MEDIA_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;
const MAX_RETURN_TO_LENGTH = 256;
const MAX_MANUAL_TITLE_LENGTH = 200;

export function firstParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value[0];
  }
  return undefined;
}

export const mediaIdParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(MEDIA_ID_PATTERN)
  .refine((value) => !value.includes('..'));

export const uuidParamSchema = z.string().trim().regex(UUID_PATTERN);

export const tierBoardKindParamSchema = z.enum(['list', 'template']);
export type TierBoardKindParam = z.infer<typeof tierBoardKindParamSchema>;

export const newTierBoardParamsSchema = z.object({
  kind: tierBoardKindParamSchema.optional(),
  fromBoardId: uuidParamSchema.optional(),
});

export const handleParamSchema = z
  .string()
  .transform((value) => normalizeHandle(value))
  .refine((normalized) => validateHandle(normalized).valid);

export const discoverCategoryParamSchema: z.ZodType<DiscoverCategoryFilter> = z.union([
  z.literal('all'),
  primaryMediaKindSchema,
]);

export const discoverParamsSchema = z.object({
  category: discoverCategoryParamSchema.optional(),
  sort: discoverSortSchema.optional(),
});

const libraryBooleanStringSchema = z.union([
  z.boolean(),
  z.enum(['1', 'true', '0', 'false']).transform((value) => value === '1' || value === 'true'),
]);

export const libraryParamsSchema = z.object({
  openManualAdd: libraryBooleanStringSchema.optional(),
  manualTitle: z
    .string()
    .trim()
    .min(1)
    .max(MAX_MANUAL_TITLE_LENGTH)
    .refine((value) => !CONTROL_CHAR_PATTERN.test(value))
    .optional(),
  manualKind: primaryMediaKindSchema.optional(),
  manualNonce: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((value) => !CONTROL_CHAR_PATTERN.test(value))
    .optional(),
});

export const returnToParamSchema = z
  .string()
  .refine((value) => !CONTROL_CHAR_PATTERN.test(value) && !value.includes('\\'))
  .transform((value) => sanitizeInternalReturnRoute(value))
  .refine(
    (value): value is string =>
      value !== null && value.length <= MAX_RETURN_TO_LENGTH,
  );

export const authCallbackRouteParamsSchema = authCallbackParamsSchema.transform((parsed) => {
  const sanitizedReturnTo =
    parsed.returnTo !== undefined
      ? returnToParamSchema.safeParse(parsed.returnTo)
      : null;

  return {
    ...(parsed.type !== undefined ? { type: parsed.type } : {}),
    ...(parsed.code !== undefined ? { code: parsed.code } : {}),
    ...(parsed.token_hash !== undefined ? { token_hash: parsed.token_hash } : {}),
    ...(parsed.access_token !== undefined ? { access_token: parsed.access_token } : {}),
    ...(parsed.refresh_token !== undefined ? { refresh_token: parsed.refresh_token } : {}),
    ...(parsed.error !== undefined ? { error: parsed.error } : {}),
    ...(parsed.error_code !== undefined ? { error_code: parsed.error_code } : {}),
    ...(parsed.error_description !== undefined
      ? { error_description: parsed.error_description }
      : {}),
    ...(sanitizedReturnTo !== null && sanitizedReturnTo.success
      ? { returnTo: sanitizedReturnTo.data }
      : {}),
  };
});

export const resetPasswordModeSchema = z.enum(['request', 'update']);
export type ResetPasswordMode = z.infer<typeof resetPasswordModeSchema>;

export const resetPasswordParamsSchema = z.object({
  mode: resetPasswordModeSchema.optional(),
});

export function parseMediaIdParam(raw: string | string[] | undefined): string | null {
  const candidate = firstParam(raw);
  if (candidate === undefined) {
    return null;
  }
  const parsed = mediaIdParamSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function parsePersonRouteParams(raw: Readonly<Record<string, string | string[] | undefined>>) {
  const provider = z.enum(['tmdb', 'kitsu', 'prototype']).safeParse(firstParam(raw.provider));
  const personId = parseMediaIdParam(raw.id);
  if (!provider.success || personId === null) return null;
  if (provider.data !== 'prototype' && !/^[1-9]\d{0,14}$/.test(personId)) return null;
  return { provider: provider.data, personId };
}

export function parseUuidParam(raw: string | string[] | undefined): string | null {
  const candidate = firstParam(raw);
  if (candidate === undefined) {
    return null;
  }
  const parsed = uuidParamSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function parseTierBoardIdParam(raw: string | string[] | undefined): string | null {
  return parseUuidParam(raw);
}

export function parseShareIdParam(raw: string | string[] | undefined): string | null {
  return parseUuidParam(raw);
}

export interface ParsedNewTierBoardRouteParams {
  readonly kind?: TierBoardKindParam;
  readonly fromBoardId?: string;
}

export function parseNewTierBoardRouteParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): ParsedNewTierBoardRouteParams {
  const kindCandidate = firstParam(raw.kind);
  const fromBoardIdCandidate = firstParam(raw.fromBoardId);

  const parsedKind =
    kindCandidate !== undefined ? tierBoardKindParamSchema.safeParse(kindCandidate) : null;
  const parsedFromBoardId =
    fromBoardIdCandidate !== undefined ? parseUuidParam(fromBoardIdCandidate) : null;

  return {
    ...(parsedKind !== null && parsedKind.success ? { kind: parsedKind.data } : {}),
    ...(parsedFromBoardId !== null ? { fromBoardId: parsedFromBoardId } : {}),
  };
}

export function parseHandleParam(raw: string | string[] | undefined): string | null {
  const candidate = firstParam(raw);
  if (candidate === undefined) {
    return null;
  }
  const parsed = handleParamSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export interface ParsedDiscoverRouteParams {
  readonly category?: DiscoverCategoryFilter;
  readonly sort?: DiscoverSort;
}

export function parseDiscoverRouteParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): ParsedDiscoverRouteParams {
  const categoryCandidate = firstParam(raw.category);
  const sortCandidate = firstParam(raw.sort);
  const parsedCategory =
    categoryCandidate !== undefined
      ? discoverCategoryParamSchema.safeParse(categoryCandidate)
      : null;
  const parsedSort =
    sortCandidate !== undefined ? discoverSortSchema.safeParse(sortCandidate) : null;

  return {
    ...(parsedCategory !== null && parsedCategory.success
      ? { category: parsedCategory.data }
      : {}),
    ...(parsedSort !== null && parsedSort.success ? { sort: parsedSort.data } : {}),
  };
}

export interface ParsedLibraryRouteParams {
  readonly openManualAdd: boolean;
  readonly manualTitle?: string;
  readonly manualKind?: PrimaryMediaKind;
  readonly manualNonce?: string;
}

export function parseLibraryRouteParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): ParsedLibraryRouteParams {
  const rawOpen = firstParam(raw.openManualAdd);
  const rawTitle = firstParam(raw.manualTitle);
  const rawKind = firstParam(raw.manualKind);
  const rawNonce = firstParam(raw.manualNonce);

  const parsedOpen =
    rawOpen !== undefined ? libraryBooleanStringSchema.safeParse(rawOpen) : null;
  const parsedTitle =
    rawTitle !== undefined
      ? libraryParamsSchema.shape.manualTitle.safeParse(rawTitle)
      : null;
  const parsedKind =
    rawKind !== undefined
      ? primaryMediaKindSchema.safeParse(rawKind)
      : null;
  const parsedNonce =
    rawNonce !== undefined
      ? libraryParamsSchema.shape.manualNonce.safeParse(rawNonce)
      : null;

  return {
    openManualAdd: parsedOpen !== null && parsedOpen.success ? parsedOpen.data : false,
    ...(parsedTitle !== null && parsedTitle.success && parsedTitle.data !== undefined
      ? { manualTitle: parsedTitle.data }
      : {}),
    ...(parsedKind !== null && parsedKind.success
      ? { manualKind: parsedKind.data }
      : {}),
    ...(parsedNonce !== null && parsedNonce.success && parsedNonce.data !== undefined
      ? { manualNonce: parsedNonce.data }
      : {}),
  };
}

export function parseReturnToParam(
  raw: string | string[] | undefined,
): string | undefined {
  const candidate = firstParam(raw);
  if (candidate === undefined) {
    return undefined;
  }
  const parsed = returnToParamSchema.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

export function parseAuthCallbackRouteParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): Record<string, string | undefined> {
  const extracted: Record<string, string | undefined> = {
    type: firstParam(raw.type),
    code: firstParam(raw.code),
    token_hash: firstParam(raw.token_hash),
    access_token: firstParam(raw.access_token),
    refresh_token: firstParam(raw.refresh_token),
    error: firstParam(raw.error),
    error_code: firstParam(raw.error_code),
    error_description: firstParam(raw.error_description),
    returnTo: firstParam(raw.returnTo),
  };

  const parsed = authCallbackRouteParamsSchema.safeParse(extracted);
  if (!parsed.success) {
    return {};
  }
  return parsed.data;
}

export function parseResetPasswordRouteParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): { readonly mode: ResetPasswordMode } {
  const modeCandidate = firstParam(raw.mode);
  const parsed = resetPasswordParamsSchema.safeParse({
    ...(modeCandidate !== undefined ? { mode: modeCandidate } : {}),
  });
  return {
    mode: parsed.success && parsed.data.mode !== undefined ? parsed.data.mode : 'request',
  };
}

function decodeSegmentSafely(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function resolveSafeReturnHref(rawReturnTo: string | null | undefined): Href {
  if (rawReturnTo === null || rawReturnTo === undefined) {
    return '/';
  }
  const parsedReturnTo = returnToParamSchema.safeParse(rawReturnTo);
  if (!parsedReturnTo.success) {
    return '/';
  }

  const sanitized = parsedReturnTo.data;
  const pathOnly = sanitized.split('?')[0]?.split('#')[0] ?? '/';
  const normalizedPath = pathOnly.length > 1 ? pathOnly.replace(/\/+$/, '') : pathOnly;

  switch (normalizedPath) {
    case '/':
    case '/(tabs)':
    case '/(tabs)/index':
      return '/';
    case '/discover':
    case '/(tabs)/discover':
      return '/discover';
    case '/search':
    case '/(tabs)/search':
      return '/search';
    case '/library':
    case '/(tabs)/library':
      return '/library';
    case '/profile':
    case '/(tabs)/profile':
      return '/profile';
    case '/profile/settings':
      return '/profile/settings';
    case '/profile/statistics':
      return '/profile/statistics';
    case '/tier-lists':
      return '/tier-lists';
    case '/tier-lists/new':
      return '/tier-lists/new';
    default:
      break;
  }

  if (normalizedPath.startsWith('/media/')) {
    const rawIdSegment = normalizedPath.slice('/media/'.length);
    if (!rawIdSegment.includes('/')) {
      const decodedId = decodeSegmentSafely(rawIdSegment);
      const validId = decodedId !== null ? parseMediaIdParam(decodedId) : null;
      if (validId !== null) {
        return { pathname: '/media/[id]', params: { id: validId } };
      }
    }
    return '/';
  }

  if (normalizedPath.startsWith('/u/')) {
    const rawHandleSegment = normalizedPath.slice('/u/'.length);
    if (!rawHandleSegment.includes('/')) {
      const decodedHandle = decodeSegmentSafely(rawHandleSegment);
      const validHandle = decodedHandle !== null ? parseHandleParam(decodedHandle) : null;
      if (validHandle !== null) {
        return { pathname: '/u/[handle]', params: { handle: validHandle } };
      }
    }
    return '/';
  }

  if (normalizedPath.startsWith('/tier-lists/')) {
    const remainder = normalizedPath.slice('/tier-lists/'.length);
    const segments = remainder.split('/');
    if (segments.length === 1 && segments[0] !== undefined) {
      const decodedId = decodeSegmentSafely(segments[0]);
      const validId = decodedId !== null ? parseTierBoardIdParam(decodedId) : null;
      if (validId !== null) {
        return { pathname: '/tier-lists/[id]', params: { id: validId } };
      }
    } else if (segments.length === 2 && segments[0] !== undefined && segments[1] === 'edit') {
      const decodedId = decodeSegmentSafely(segments[0]);
      const validId = decodedId !== null ? parseTierBoardIdParam(decodedId) : null;
      if (validId !== null) {
        return { pathname: '/tier-lists/[id]/edit', params: { id: validId } };
      }
    }
    return '/';
  }

  if (normalizedPath.startsWith('/tier-templates/')) {
    const remainder = normalizedPath.slice('/tier-templates/'.length);
    const segments = remainder.split('/');
    if (segments.length === 2 && segments[0] !== undefined && segments[1] === 'edit') {
      const decodedId = decodeSegmentSafely(segments[0]);
      const validId = decodedId !== null ? parseTierBoardIdParam(decodedId) : null;
      if (validId !== null) {
        return { pathname: '/tier-templates/[id]/edit', params: { id: validId } };
      }
    }
    return '/';
  }

  if (normalizedPath.startsWith('/t/')) {
    const rawShareSegment = normalizedPath.slice('/t/'.length);
    if (!rawShareSegment.includes('/')) {
      const decodedShareId = decodeSegmentSafely(rawShareSegment);
      const validShareId = decodedShareId !== null ? parseShareIdParam(decodedShareId) : null;
      if (validShareId !== null) {
        return { pathname: '/t/[shareId]', params: { shareId: validShareId } };
      }
    }
    return '/';
  }

  if (normalizedPath.startsWith('/templates/')) {
    const rawShareSegment = normalizedPath.slice('/templates/'.length);
    if (!rawShareSegment.includes('/')) {
      const decodedShareId = decodeSegmentSafely(rawShareSegment);
      const validShareId = decodedShareId !== null ? parseShareIdParam(decodedShareId) : null;
      if (validShareId !== null) {
        return { pathname: '/templates/[shareId]', params: { shareId: validShareId } };
      }
    }
    return '/';
  }

  return '/';
}

export function buildAuthCallbackRedirectUrl(returnTo?: string): string {
  const baseUrl = `${appConfig.publicProfileBaseUrl}/auth/callback`;
  const safeReturnTo = returnTo !== undefined ? parseReturnToParam(returnTo) : undefined;
  if (safeReturnTo === undefined) {
    return baseUrl;
  }
  return `${baseUrl}?returnTo=${encodeURIComponent(safeReturnTo)}`;
}
