import { z } from 'zod';
import { createAppError, primaryMediaKindSchema, type AppError } from '@/types';
import {
  MAX_TIER_PAYLOAD_BYTES,
  TIER_BOARD_DESCRIPTION_MAX_LENGTH,
  TIER_BOARD_ERROR_CODES,
  TIER_BOARD_KINDS,
  TIER_BOARD_MAX_ITEMS,
  TIER_BOARD_MAX_TIERS,
  TIER_BOARD_MIN_TIERS,
  TIER_BOARD_TITLE_MAX_LENGTH,
  TIER_BOARD_TITLE_MIN_LENGTH,
  TIER_COLOR_KEYS,
  TIER_CONFLICT_RESOLUTION_CHOICES,
  TIER_OUTBOX_OPERATION_KINDS,
  TIER_OUTBOX_STATES,
  TIER_ROW_LABEL_MAX_LENGTH,
  TIER_ROW_LABEL_MIN_LENGTH,
  TIER_SYNC_STATUSES,
  TIER_VISIBILITIES,
  TierDomainError,
  type TierBoardDocument,
  type TierBoardError,
  type TierBoardErrorCode,
  type TierItem,
  type TierRow,
} from './types';

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

export const tierBoardKindSchema = z.enum(TIER_BOARD_KINDS);
export const tierVisibilitySchema = z.enum(TIER_VISIBILITIES);
export const tierColorKeySchema = z.enum(TIER_COLOR_KEYS);
export const tierSyncStatusSchema = z.enum(TIER_SYNC_STATUSES);
export const tierOutboxOperationKindSchema = z.enum(TIER_OUTBOX_OPERATION_KINDS);
export const tierOutboxStateSchema = z.enum(TIER_OUTBOX_STATES);
export const tierBoardErrorCodeSchema = z.enum(TIER_BOARD_ERROR_CODES);
export const tierConflictResolutionChoiceSchema = z.enum(TIER_CONFLICT_RESOLUTION_CHOICES);

export function normalizeTierText(raw: string): string {
  return raw.normalize('NFC').trim();
}

export function getUnicodeCodePointLength(text: string): number {
  return Array.from(text).length;
}

export function hasControlCharacters(text: string): boolean {
  return CONTROL_CHAR_REGEX.test(text);
}

export function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return Buffer.byteLength(text, 'utf8');
}

export function createTierDomainError(
  code: TierBoardErrorCode,
  messageKey: string,
  options: {
    readonly field?: string | null;
    readonly retryable?: boolean;
    readonly serverRevision?: number;
    readonly retryAfterSeconds?: number | null;
  } = {},
): TierDomainError {
  const field = options.field ?? null;
  const retryable = options.retryable ?? false;

  let appError: AppError;
  switch (code) {
    case 'REVISION_CONFLICT':
    case 'PREVIEW_CHANGED':
    case 'IDEMPOTENCY_MISMATCH':
      appError = createAppError({
        kind: 'conflict',
        messageKey,
        field: field ?? 'revision',
        serverRevision: options.serverRevision ?? 0,
        retryable: false,
      });
      break;
    case 'AUTH_REQUIRED':
      appError = createAppError({
        kind: 'reauthRequired',
        messageKey,
        retryable: false,
      });
      break;
    case 'NOT_FOUND':
      appError = createAppError({
        kind: 'notFound',
        messageKey,
        retryable: false,
      });
      break;
    case 'UNAVAILABLE':
      appError = createAppError({
        kind: 'network',
        messageKey,
        retryable: true,
      });
      break;
    default:
      appError = createAppError({
        kind: 'validation',
        messageKey,
        field,
        retryable: false,
      });
      break;
  }

  const details: TierBoardError = {
    code,
    messageKey,
    field,
    retryable,
    ...(options.serverRevision !== undefined ? { serverRevision: options.serverRevision } : {}),
    ...(options.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: options.retryAfterSeconds }
      : {}),
  };

  return new TierDomainError(details, appError);
}

export function validateNormalizedTierText(
  raw: string,
  options: {
    readonly field: string;
    readonly minLength: number;
    readonly maxLength: number;
    readonly emptyMessageKey: string;
    readonly lengthMessageKey: string;
    readonly controlCharMessageKey: string;
  },
): string {
  const normalized = normalizeTierText(raw);
  if (hasControlCharacters(normalized)) {
    throw createTierDomainError('INVALID_INPUT', options.controlCharMessageKey, {
      field: options.field,
    });
  }
  const length = getUnicodeCodePointLength(normalized);
  if (length < options.minLength) {
    throw createTierDomainError('INVALID_INPUT', options.emptyMessageKey, {
      field: options.field,
    });
  }
  if (length > options.maxLength) {
    throw createTierDomainError('INVALID_INPUT', options.lengthMessageKey, {
      field: options.field,
    });
  }
  return normalized;
}

export function validateTierBoardTitle(rawTitle: string): string {
  return validateNormalizedTierText(rawTitle, {
    field: 'title',
    minLength: TIER_BOARD_TITLE_MIN_LENGTH,
    maxLength: TIER_BOARD_TITLE_MAX_LENGTH,
    emptyMessageKey: 'tierLists:errors.titleRequired',
    lengthMessageKey: 'tierLists:errors.titleTooLong',
    controlCharMessageKey: 'tierLists:errors.invalidCharacters',
  });
}

export function validateTierBoardDescription(rawDescription: string): string {
  return validateNormalizedTierText(rawDescription, {
    field: 'description',
    minLength: 0,
    maxLength: TIER_BOARD_DESCRIPTION_MAX_LENGTH,
    emptyMessageKey: 'tierLists:errors.descriptionInvalid',
    lengthMessageKey: 'tierLists:errors.descriptionTooLong',
    controlCharMessageKey: 'tierLists:errors.invalidCharacters',
  });
}

export function validateTierRowLabel(rawLabel: string): string {
  return validateNormalizedTierText(rawLabel, {
    field: 'label',
    minLength: TIER_ROW_LABEL_MIN_LENGTH,
    maxLength: TIER_ROW_LABEL_MAX_LENGTH,
    emptyMessageKey: 'tierLists:errors.tierLabelRequired',
    lengthMessageKey: 'tierLists:errors.tierLabelTooLong',
    controlCharMessageKey: 'tierLists:errors.invalidCharacters',
  });
}

export const tierRowSchema: z.ZodType<TierRow> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  colorKey: tierColorKeySchema,
  position: z.number().int().nonnegative(),
});

export const tierItemSchema: z.ZodType<TierItem> = z.object({
  id: z.string().min(1),
  mediaId: z.string().min(1).nullable(),
  tierId: z.string().min(1).nullable(),
  position: z.number().int().nonnegative(),
});

export const tierBoardDocumentSchema: z.ZodType<TierBoardDocument> = z.object({
  id: z.string().min(1),
  kind: tierBoardKindSchema,
  title: z.string().min(1),
  description: z.string(),
  tiers: z.array(tierRowSchema).min(TIER_BOARD_MIN_TIERS).max(TIER_BOARD_MAX_TIERS),
  items: z.array(tierItemSchema).max(TIER_BOARD_MAX_ITEMS),
  draftRevision: z.number().int().positive(),
  updatedAt: z.string().min(1),
});

export const tierPublicationSummarySchema = z.object({
  shareId: z.string().min(1),
  version: z.number().int().positive(),
  draftRevision: z.number().int().nonnegative(),
  publishedAt: z.string().min(1),
});

export const tierServerSnapshotSchema = z.object({
  document: tierBoardDocumentSchema,
  revision: z.number().int().nonnegative(),
  visibility: tierVisibilitySchema,
  publication: tierPublicationSummarySchema.nullable(),
});

export const tierConflictRecordSchema = z.object({
  boardId: z.string().min(1),
  reason: z.enum(['revisionConflict', 'deletedOnServer']),
  serverRevision: z.number().int().nonnegative(),
  serverSnapshot: tierServerSnapshotSchema.nullable(),
  localDraft: tierBoardDocumentSchema.nullable(),
  operationId: z.string().min(1),
  detectedAt: z.string().min(1),
});

export const tierBoardManifestEntrySchema = z.object({
  boardId: z.string().min(1),
  kind: tierBoardKindSchema,
  revision: z.number().int().nonnegative(),
  draftRevision: z.number().int().nonnegative(),
  visibility: tierVisibilitySchema,
  publication: tierPublicationSummarySchema.nullable(),
  updatedAt: z.string().min(1),
});

export const publicTierCardDtoSchema = z.object({
  mediaId: z.string().min(1),
  kind: primaryMediaKindSchema,
  title: z.string().min(1),
  posterUrl: z.string().url().nullable(),
  releaseYear: z.number().int().nullable(),
  position: z.number().int().nonnegative(),
  attribution: z.string().nullable(),
});

export const publicTierRowDtoSchema = z.object({
  position: z.number().int().nonnegative(),
  label: z.string().min(1),
  colorKey: tierColorKeySchema,
  items: z.array(publicTierCardDtoSchema),
});

export const publicTierBoardDtoSchema = z.object({
  schemaVersion: z.literal(1),
  shareId: z.string().min(1),
  kind: tierBoardKindSchema,
  version: z.number().int().positive(),
  title: z.string().min(1),
  description: z.string(),
  tiers: z.array(publicTierRowDtoSchema).min(TIER_BOARD_MIN_TIERS).max(TIER_BOARD_MAX_TIERS),
  poolItems: z.array(publicTierCardDtoSchema),
  copyVersion: z.string().min(1).nullable(),
  attributions: z.array(z.string()),
  publishedAt: z.string().min(1),
});

export const tierPublicationWarningCodeSchema = z.enum([
  'unrankedItemsExcluded',
  'ineligibleMediaExcluded',
  'privateMediaExcluded',
  'noEligibleRankedItems',
  'emptyPoolAllowed',
]);

export const tierPublicationPreviewSchema = z.object({
  schemaVersion: z.literal(1),
  boardId: z.string().min(1),
  kind: tierBoardKindSchema,
  boardRevision: z.number().int().nonnegative(),
  draftRevision: z.number().int().nonnegative(),
  previewFingerprint: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  tiers: z.array(publicTierRowDtoSchema),
  poolItems: z.array(publicTierCardDtoSchema),
  warnings: z.array(tierPublicationWarningCodeSchema),
  excludedUnrankedCount: z.number().int().nonnegative(),
  excludedIneligibleCount: z.number().int().nonnegative(),
  canPublish: z.boolean(),
});

export const tierSaveOutboxPayloadSchema = z.object({
  kind: tierBoardKindSchema,
  title: z.string().min(1),
  description: z.string(),
  tiers: z.array(tierRowSchema),
  items: z.array(tierItemSchema),
  draftRevision: z.number().int().positive(),
});

export const tierDeleteOutboxPayloadSchema = z.object({
  boardId: z.string().min(1),
});

export function assertTierPayloadByteLimit(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  if (getUtf8ByteLength(serialized) > MAX_TIER_PAYLOAD_BYTES) {
    throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.payloadTooLarge', {
      field: 'document',
    });
  }
}

export function assertContiguousGroupPositions(
  items: readonly { readonly id: string; readonly position: number }[],
  field: string,
): void {
  const sorted = [...items].sort((left, right) => left.position - right.position);
  for (let index = 0; index < sorted.length; index += 1) {
    const entry = sorted[index];
    if (entry === undefined || entry.position !== index) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.invalidPositions', {
        field,
      });
    }
  }
}

export function validateTierBoardDocument(document: TierBoardDocument): TierBoardDocument {
  const title = validateTierBoardTitle(document.title);
  const description = validateTierBoardDescription(document.description);

  if (
    document.tiers.length < TIER_BOARD_MIN_TIERS ||
    document.tiers.length > TIER_BOARD_MAX_TIERS
  ) {
    throw createTierDomainError('LIMIT_REACHED', 'tierLists:errors.tierCountOutOfRange', {
      field: 'tiers',
    });
  }

  if (document.items.length > TIER_BOARD_MAX_ITEMS) {
    throw createTierDomainError('LIMIT_REACHED', 'tierLists:errors.itemLimitReached', {
      field: 'items',
    });
  }

  const tierIdSet = new Set<string>();
  const normalizedTiers: TierRow[] = [];
  for (const tier of document.tiers) {
    if (tier.id.trim().length === 0 || tierIdSet.has(tier.id)) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.duplicateTierId', {
        field: 'tiers',
      });
    }
    tierIdSet.add(tier.id);
    const parsedColor = tierColorKeySchema.safeParse(tier.colorKey);
    if (!parsedColor.success) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.invalidTierColor', {
        field: 'colorKey',
      });
    }
    normalizedTiers.push({
      id: tier.id,
      label: validateTierRowLabel(tier.label),
      colorKey: parsedColor.data,
      position: tier.position,
    });
  }
  assertContiguousGroupPositions(normalizedTiers, 'tiers');

  const itemIdSet = new Set<string>();
  const mediaIdSet = new Set<string>();
  const itemsByGroup = new Map<string, TierItem[]>();

  for (const item of document.items) {
    if (item.id.trim().length === 0 || itemIdSet.has(item.id)) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.duplicateItemId', {
        field: 'items',
      });
    }
    itemIdSet.add(item.id);

    if (item.mediaId !== null) {
      if (item.mediaId.trim().length === 0) {
        throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.invalidMediaId', {
          field: 'items',
        });
      }
      if (mediaIdSet.has(item.mediaId)) {
        throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.duplicateMediaInBoard', {
          field: 'items',
        });
      }
      mediaIdSet.add(item.mediaId);
    }

    if (document.kind === 'template' && item.tierId !== null) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.templateItemsMustBeUnranked', {
        field: 'items',
      });
    }

    if (item.tierId !== null && !tierIdSet.has(item.tierId)) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.unknownTierReference', {
        field: 'items',
      });
    }

    const groupKey = item.tierId === null ? '__pool__' : `tier:${item.tierId}`;
    const existingGroup = itemsByGroup.get(groupKey);
    if (existingGroup === undefined) {
      itemsByGroup.set(groupKey, [item]);
    } else {
      existingGroup.push(item);
    }
  }

  for (const groupItems of itemsByGroup.values()) {
    assertContiguousGroupPositions(groupItems, 'items');
  }

  const normalizedDoc: TierBoardDocument = {
    id: document.id,
    kind: document.kind,
    title,
    description,
    tiers: [...normalizedTiers].sort((left, right) => left.position - right.position),
    items: [...document.items],
    draftRevision: document.draftRevision,
    updatedAt: document.updatedAt,
  };

  assertTierPayloadByteLimit({
    kind: normalizedDoc.kind,
    title: normalizedDoc.title,
    description: normalizedDoc.description,
    tiers: normalizedDoc.tiers,
    items: normalizedDoc.items,
  });

  return normalizedDoc;
}
