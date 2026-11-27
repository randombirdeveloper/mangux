import { createUuid } from '@/lib/storage';
import {
  createTierDomainError,
  validateTierBoardDescription,
  validateTierBoardDocument,
  validateTierBoardTitle,
  validateTierRowLabel,
} from './schemas';
import {
  DEFAULT_TIER_DEFINITIONS,
  TIER_BOARD_MAX_ITEMS,
  TIER_BOARD_MAX_TIERS,
  TIER_BOARD_MIN_TIERS,
  type PublicTierBoardDto,
  type TierBoardDocument,
  type TierBoardKind,
  type TierColorKey,
  type TierItem,
  type TierRow,
  type TierUndoSnapshot,
} from './types';

export interface CreateTierBoardInput {
  readonly id?: string;
  readonly kind: TierBoardKind;
  readonly title: string;
  readonly description?: string;
  readonly tiers?: ReadonlyArray<{
    readonly id?: string;
    readonly label: string;
    readonly colorKey: TierColorKey;
  }>;
  readonly items?: ReadonlyArray<{
    readonly id?: string;
    readonly mediaId: string;
    readonly tierId?: string | null;
  }>;
  readonly now?: () => string;
  readonly generateId?: () => string;
}

export interface AddTierRowInput {
  readonly id?: string;
  readonly label: string;
  readonly colorKey?: TierColorKey;
  readonly beforeTierId?: string | null;
}

export interface AddTierItemsResult {
  readonly document: TierBoardDocument;
  readonly addedItems: readonly TierItem[];
  readonly alreadyPresentMediaIds: readonly string[];
  readonly rejectedMediaIds: readonly string[];
}

export interface DuplicateTierBoardOptions {
  readonly id?: string;
  readonly title?: string;
  readonly now?: () => string;
  readonly generateId?: () => string;
}

export interface CreateTemplateFromBoardOptions {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  readonly includeMediaIds?: readonly string[];
  readonly now?: () => string;
  readonly generateId?: () => string;
}

export interface CloneTemplateToBoardOptions {
  readonly id?: string;
  readonly title?: string;
  readonly now?: () => string;
  readonly generateId?: () => string;
}

export interface CanonicalMergeResult {
  readonly document: TierBoardDocument;
  readonly changed: boolean;
  readonly remappedCount: number;
  readonly deduplicatedCount: number;
}

export interface DeleteBoardCommandResult {
  readonly boardId: string;
  readonly deletedAt: string;
}

function defaultNow(): string {
  return new Date().toISOString();
}

function groupKeyForTier(tierId: string | null): string {
  return tierId === null ? '__pool__' : `tier:${tierId}`;
}

function renumberTiers(tiers: readonly TierRow[]): readonly TierRow[] {
  return tiers.map((tier, index) => ({
    ...tier,
    position: index,
  }));
}

function renumberItemsByGroup(
  items: readonly TierItem[],
  tiers: readonly TierRow[],
): readonly TierItem[] {
  const tierOrder = new Map<string, number>();
  for (const tier of tiers) {
    tierOrder.set(tier.id, tier.position);
  }

  const buckets = new Map<string, TierItem[]>();
  for (const item of items) {
    const key = groupKeyForTier(item.tierId);
    const existing = buckets.get(key);
    if (existing === undefined) {
      buckets.set(key, [item]);
    } else {
      existing.push(item);
    }
  }

  const normalized: TierItem[] = [];
  const orderedKeys = [...tiers]
    .sort((left, right) => left.position - right.position)
    .map((tier) => groupKeyForTier(tier.id));
  orderedKeys.push(groupKeyForTier(null));

  for (const key of orderedKeys) {
    const bucket = buckets.get(key);
    if (bucket === undefined) {
      continue;
    }
    const sorted = [...bucket].sort((left, right) => {
      if (left.position !== right.position) {
        return left.position - right.position;
      }
      return left.id.localeCompare(right.id);
    });
    for (let index = 0; index < sorted.length; index += 1) {
      const entry = sorted[index];
      if (entry !== undefined) {
        normalized.push({
          ...entry,
          position: index,
        });
      }
    }
  }

  return normalized;
}

function commitDocumentChange(
  previous: TierBoardDocument,
  patch: {
    readonly title?: string;
    readonly description?: string;
    readonly tiers?: readonly TierRow[];
    readonly items?: readonly TierItem[];
  },
  now: () => string,
): TierBoardDocument {
  const nextTiers = renumberTiers(patch.tiers ?? previous.tiers);
  const nextItems = renumberItemsByGroup(patch.items ?? previous.items, nextTiers);
  return validateTierBoardDocument({
    ...previous,
    title: patch.title ?? previous.title,
    description: patch.description ?? previous.description,
    tiers: nextTiers,
    items: nextItems,
    draftRevision: previous.draftRevision + 1,
    updatedAt: now(),
  });
}

export function createBoard(input: CreateTierBoardInput): TierBoardDocument {
  const generateId = input.generateId ?? createUuid;
  const now = input.now ?? defaultNow;
  const boardId = input.id ?? generateId();
  const title = validateTierBoardTitle(input.title);
  const description = validateTierBoardDescription(input.description ?? '');

  const rawTiers: ReadonlyArray<{
    readonly id?: string;
    readonly label: string;
    readonly colorKey: TierColorKey;
  }> = input.tiers ?? DEFAULT_TIER_DEFINITIONS;
  if (rawTiers.length < TIER_BOARD_MIN_TIERS || rawTiers.length > TIER_BOARD_MAX_TIERS) {
    throw createTierDomainError('LIMIT_REACHED', 'tierLists:errors.tierCountOutOfRange', {
      field: 'tiers',
    });
  }

  const tiers: TierRow[] = rawTiers.map((tier, index) => ({
    id: tier.id ?? generateId(),
    label: validateTierRowLabel(tier.label),
    colorKey: tier.colorKey,
    position: index,
  }));

  const rawItems = input.items ?? [];
  const groupCounts = new Map<string, number>();
  const items: TierItem[] = rawItems.map((item) => {
    const tierId = item.tierId ?? null;
    if (input.kind === 'template' && tierId !== null) {
      throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.templateItemsMustBeUnranked', {
        field: 'items',
      });
    }
    const key = groupKeyForTier(tierId);
    const pos = groupCounts.get(key) ?? 0;
    groupCounts.set(key, pos + 1);
    return {
      id: item.id ?? generateId(),
      mediaId: item.mediaId,
      tierId,
      position: pos,
    };
  });

  return validateTierBoardDocument({
    id: boardId,
    kind: input.kind,
    title,
    description,
    tiers,
    items,
    draftRevision: 1,
    updatedAt: now(),
  });
}

export function renameBoard(
  document: TierBoardDocument,
  title: string,
  now: () => string = defaultNow,
): TierBoardDocument {
  const normalizedTitle = validateTierBoardTitle(title);
  return commitDocumentChange(document, { title: normalizedTitle }, now);
}

export function setDescription(
  document: TierBoardDocument,
  description: string,
  now: () => string = defaultNow,
): TierBoardDocument {
  const normalizedDescription = validateTierBoardDescription(description);
  return commitDocumentChange(document, { description: normalizedDescription }, now);
}

export function addTier(
  document: TierBoardDocument,
  input: AddTierRowInput,
  now: () => string = defaultNow,
  generateId: () => string = createUuid,
): TierBoardDocument {
  if (document.tiers.length >= TIER_BOARD_MAX_TIERS) {
    throw createTierDomainError('LIMIT_REACHED', 'tierLists:errors.tierCountOutOfRange', {
      field: 'tiers',
    });
  }

  const label = validateTierRowLabel(input.label);
  const colorKey: TierColorKey = input.colorKey ?? 'slate';
  const sortedTiers = [...document.tiers].sort((left, right) => left.position - right.position);

  const newRow: TierRow = {
    id: input.id ?? generateId(),
    label,
    colorKey,
    position: sortedTiers.length,
  };

  if (input.beforeTierId === undefined || input.beforeTierId === null) {
    sortedTiers.push(newRow);
  } else {
    const targetIndex = sortedTiers.findIndex((tier) => tier.id === input.beforeTierId);
    if (targetIndex < 0) {
      throw createTierDomainError('NOT_FOUND', 'tierLists:errors.targetTierNotFound', {
        field: 'beforeTierId',
      });
    }
    sortedTiers.splice(targetIndex, 0, newRow);
  }

  return commitDocumentChange(document, { tiers: sortedTiers }, now);
}

export function renameTier(
  document: TierBoardDocument,
  tierId: string,
  label: string,
  now: () => string = defaultNow,
): TierBoardDocument {
  const normalizedLabel = validateTierRowLabel(label);
  const exists = document.tiers.some((tier) => tier.id === tierId);
  if (!exists) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.tierNotFound', {
      field: 'tierId',
    });
  }
  const nextTiers = document.tiers.map((tier) =>
    tier.id === tierId ? { ...tier, label: normalizedLabel } : tier,
  );
  return commitDocumentChange(document, { tiers: nextTiers }, now);
}

export function setTierColor(
  document: TierBoardDocument,
  tierId: string,
  colorKey: TierColorKey,
  now: () => string = defaultNow,
): TierBoardDocument {
  const exists = document.tiers.some((tier) => tier.id === tierId);
  if (!exists) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.tierNotFound', {
      field: 'tierId',
    });
  }
  const nextTiers = document.tiers.map((tier) =>
    tier.id === tierId ? { ...tier, colorKey } : tier,
  );
  return commitDocumentChange(document, { tiers: nextTiers }, now);
}

export function moveTier(
  document: TierBoardDocument,
  tierId: string,
  beforeTierId: string | null,
  now: () => string = defaultNow,
): TierBoardDocument {
  const sortedTiers = [...document.tiers].sort((left, right) => left.position - right.position);
  const sourceIndex = sortedTiers.findIndex((tier) => tier.id === tierId);
  if (sourceIndex < 0) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.tierNotFound', {
      field: 'tierId',
    });
  }
  const sourceTier = sortedTiers[sourceIndex];
  if (sourceTier === undefined) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.tierNotFound', {
      field: 'tierId',
    });
  }

  if (beforeTierId === tierId) {
    return document;
  }

  sortedTiers.splice(sourceIndex, 1);

  if (beforeTierId === null) {
    sortedTiers.push(sourceTier);
  } else {
    const targetIndex = sortedTiers.findIndex((tier) => tier.id === beforeTierId);
    if (targetIndex < 0) {
      throw createTierDomainError('NOT_FOUND', 'tierLists:errors.targetTierNotFound', {
        field: 'beforeTierId',
      });
    }
    sortedTiers.splice(targetIndex, 0, sourceTier);
  }

  return commitDocumentChange(document, { tiers: sortedTiers }, now);
}

export function removeTier(
  document: TierBoardDocument,
  tierId: string,
  now: () => string = defaultNow,
): TierBoardDocument {
  if (document.tiers.length <= TIER_BOARD_MIN_TIERS) {
    throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.cannotRemoveLastTier', {
      field: 'tiers',
    });
  }

  const tierExists = document.tiers.some((tier) => tier.id === tierId);
  if (!tierExists) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.tierNotFound', {
      field: 'tierId',
    });
  }

  const nextTiers = renumberTiers(
    [...document.tiers]
      .filter((tier) => tier.id !== tierId)
      .sort((left, right) => left.position - right.position),
  );

  const poolItems = document.items
    .filter((item) => item.tierId === null)
    .sort((left, right) => left.position - right.position);
  const displacedItems = document.items
    .filter((item) => item.tierId === tierId)
    .sort((left, right) => left.position - right.position);
  const otherItems = document.items.filter(
    (item) => item.tierId !== null && item.tierId !== tierId,
  );

  const appendedPool: TierItem[] = [...poolItems, ...displacedItems].map((item, index) => ({
    ...item,
    tierId: null,
    position: index,
  }));

  return commitDocumentChange(
    document,
    {
      tiers: nextTiers,
      items: [...otherItems, ...appendedPool],
    },
    now,
  );
}

export function addItems(
  document: TierBoardDocument,
  mediaIds: readonly string[],
  now: () => string = defaultNow,
  generateId: () => string = createUuid,
): AddTierItemsResult {
  const existingMediaIds = new Set<string>();
  for (const item of document.items) {
    if (item.mediaId !== null) {
      existingMediaIds.add(item.mediaId);
    }
  }

  const poolItems = document.items
    .filter((item) => item.tierId === null)
    .sort((left, right) => left.position - right.position);
  let nextPoolPosition = poolItems.length;
  let totalCount = document.items.length;

  const addedItems: TierItem[] = [];
  const alreadyPresentMediaIds: string[] = [];
  const rejectedMediaIds: string[] = [];
  const seenInBatch = new Set<string>();

  for (const rawId of mediaIds) {
    const trimmed = rawId.trim();
    if (trimmed.length === 0) {
      rejectedMediaIds.push(rawId);
      continue;
    }
    if (existingMediaIds.has(trimmed) || seenInBatch.has(trimmed)) {
      if (!alreadyPresentMediaIds.includes(trimmed)) {
        alreadyPresentMediaIds.push(trimmed);
      }
      continue;
    }
    if (totalCount >= TIER_BOARD_MAX_ITEMS) {
      rejectedMediaIds.push(trimmed);
      continue;
    }

    seenInBatch.add(trimmed);
    const created: TierItem = {
      id: generateId(),
      mediaId: trimmed,
      tierId: null,
      position: nextPoolPosition,
    };
    addedItems.push(created);
    nextPoolPosition += 1;
    totalCount += 1;
  }

  if (addedItems.length === 0) {
    return {
      document,
      addedItems: [],
      alreadyPresentMediaIds,
      rejectedMediaIds,
    };
  }

  const nextDocument = commitDocumentChange(
    document,
    { items: [...document.items, ...addedItems] },
    now,
  );

  return {
    document: nextDocument,
    addedItems,
    alreadyPresentMediaIds,
    rejectedMediaIds,
  };
}

export function moveItem(
  document: TierBoardDocument,
  itemId: string,
  targetTierId: string | null,
  beforeItemId: string | null,
  now: () => string = defaultNow,
): TierBoardDocument {
  const sourceItem = document.items.find((item) => item.id === itemId);
  if (sourceItem === undefined) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.itemNotFound', {
      field: 'itemId',
    });
  }

  if (document.kind === 'template' && targetTierId !== null) {
    throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.templateItemsMustBeUnranked', {
      field: 'targetTierId',
    });
  }

  if (targetTierId !== null && !document.tiers.some((tier) => tier.id === targetTierId)) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.tierNotFound', {
      field: 'targetTierId',
    });
  }

  if (sourceItem.tierId === targetTierId && beforeItemId === itemId) {
    return document;
  }

  const remainingItems = document.items.filter((item) => item.id !== itemId);
  const targetGroup = remainingItems
    .filter((item) => item.tierId === targetTierId)
    .sort((left, right) => left.position - right.position);

  const movedItem: TierItem = {
    ...sourceItem,
    tierId: targetTierId,
  };

  if (beforeItemId === null) {
    targetGroup.push(movedItem);
  } else {
    const targetIndex = targetGroup.findIndex((item) => item.id === beforeItemId);
    if (targetIndex < 0) {
      throw createTierDomainError('NOT_FOUND', 'tierLists:errors.targetItemNotFound', {
        field: 'beforeItemId',
      });
    }
    targetGroup.splice(targetIndex, 0, movedItem);
  }

  const renumberedTarget = targetGroup.map((item, index) => ({
    ...item,
    position: index,
  }));

  const unaffectedAndSource = remainingItems.filter((item) => item.tierId !== targetTierId);

  return commitDocumentChange(
    document,
    { items: [...unaffectedAndSource, ...renumberedTarget] },
    now,
  );
}

export function removeItem(
  document: TierBoardDocument,
  itemId: string,
  now: () => string = defaultNow,
): TierBoardDocument {
  const exists = document.items.some((item) => item.id === itemId);
  if (!exists) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.itemNotFound', {
      field: 'itemId',
    });
  }

  const remaining = document.items.filter((item) => item.id !== itemId);
  return commitDocumentChange(document, { items: remaining }, now);
}

export function duplicateBoard(
  source: TierBoardDocument,
  options: DuplicateTierBoardOptions = {},
): TierBoardDocument {
  const generateId = options.generateId ?? createUuid;
  const now = options.now ?? defaultNow;
  const newBoardId = options.id ?? generateId();
  const title = validateTierBoardTitle(options.title ?? source.title);

  const sortedTiers = [...source.tiers].sort((left, right) => left.position - right.position);
  const tierIdMap = new Map<string, string>();
  const newTiers: TierRow[] = sortedTiers.map((tier, index) => {
    const newTierId = generateId();
    tierIdMap.set(tier.id, newTierId);
    return {
      id: newTierId,
      label: tier.label,
      colorKey: tier.colorKey,
      position: index,
    };
  });

  const orderedItems = renumberItemsByGroup(source.items, sortedTiers);
  const newItems: TierItem[] = [];
  for (const item of orderedItems) {
    if (item.mediaId === null) {
      continue;
    }
    const mappedTierId =
      source.kind === 'template' || item.tierId === null
        ? null
        : (tierIdMap.get(item.tierId) ?? null);
    newItems.push({
      id: generateId(),
      mediaId: item.mediaId,
      tierId: mappedTierId,
      position: item.position,
    });
  }

  return validateTierBoardDocument({
    id: newBoardId,
    kind: source.kind,
    title,
    description: source.description,
    tiers: newTiers,
    items: renumberItemsByGroup(newItems, newTiers),
    draftRevision: 1,
    updatedAt: now(),
  });
}

export function deleteBoard(
  document: TierBoardDocument,
  now: () => string = defaultNow,
): DeleteBoardCommandResult {
  return {
    boardId: document.id,
    deletedAt: now(),
  };
}

export function createTemplateFromBoard(
  source: TierBoardDocument,
  options: CreateTemplateFromBoardOptions,
): TierBoardDocument {
  const generateId = options.generateId ?? createUuid;
  const now = options.now ?? defaultNow;
  const newBoardId = options.id ?? generateId();
  const title = validateTierBoardTitle(options.title);
  const description = validateTierBoardDescription(options.description ?? source.description);

  const sortedTiers = [...source.tiers].sort((left, right) => left.position - right.position);
  const newTiers: TierRow[] = sortedTiers.map((tier, index) => ({
    id: generateId(),
    label: tier.label,
    colorKey: tier.colorKey,
    position: index,
  }));

  const allowedMediaSet =
    options.includeMediaIds !== undefined ? new Set(options.includeMediaIds) : null;
  const seenMediaIds = new Set<string>();
  const newItems: TierItem[] = [];

  const sourceOrderedItems = renumberItemsByGroup(source.items, sortedTiers);
  for (const item of sourceOrderedItems) {
    if (item.mediaId === null) {
      continue;
    }
    if (allowedMediaSet !== null && !allowedMediaSet.has(item.mediaId)) {
      continue;
    }
    if (seenMediaIds.has(item.mediaId)) {
      continue;
    }
    if (newItems.length >= TIER_BOARD_MAX_ITEMS) {
      break;
    }
    seenMediaIds.add(item.mediaId);
    newItems.push({
      id: generateId(),
      mediaId: item.mediaId,
      tierId: null,
      position: newItems.length,
    });
  }

  if (options.includeMediaIds !== undefined) {
    for (const candidateId of options.includeMediaIds) {
      const trimmed = candidateId.trim();
      if (trimmed.length === 0 || seenMediaIds.has(trimmed)) {
        continue;
      }
      if (newItems.length >= TIER_BOARD_MAX_ITEMS) {
        break;
      }
      seenMediaIds.add(trimmed);
      newItems.push({
        id: generateId(),
        mediaId: trimmed,
        tierId: null,
        position: newItems.length,
      });
    }
  }

  return validateTierBoardDocument({
    id: newBoardId,
    kind: 'template',
    title,
    description,
    tiers: newTiers,
    items: newItems,
    draftRevision: 1,
    updatedAt: now(),
  });
}

function isPublicTierBoardDto(
  source: TierBoardDocument | PublicTierBoardDto,
): source is PublicTierBoardDto {
  return 'shareId' in source && 'poolItems' in source;
}

export function cloneTemplateToBoard(
  template: TierBoardDocument | PublicTierBoardDto,
  options: CloneTemplateToBoardOptions = {},
): TierBoardDocument {
  if (template.kind !== 'template') {
    throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.sourceMustBeTemplate', {
      field: 'kind',
    });
  }

  const generateId = options.generateId ?? createUuid;
  const now = options.now ?? defaultNow;
  const boardId = options.id ?? generateId();
  const title = validateTierBoardTitle(options.title ?? template.title);

  const sortedTiers = [...template.tiers].sort((left, right) => left.position - right.position);
  const newTiers: TierRow[] = sortedTiers.map((tier, index) => ({
    id: generateId(),
    label: tier.label,
    colorKey: tier.colorKey,
    position: index,
  }));

  const rawPoolMediaIds: string[] = [];
  if (isPublicTierBoardDto(template)) {
    const sortedPool = [...template.poolItems].sort((left, right) => left.position - right.position);
    for (const card of sortedPool) {
      rawPoolMediaIds.push(card.mediaId);
    }
  } else {
    const sortedPool = [...template.items].sort((left, right) => left.position - right.position);
    for (const item of sortedPool) {
      if (item.mediaId !== null) {
        rawPoolMediaIds.push(item.mediaId);
      }
    }
  }

  const seenMediaIds = new Set<string>();
  const newItems: TierItem[] = [];
  for (const mediaId of rawPoolMediaIds) {
    if (seenMediaIds.has(mediaId) || newItems.length >= TIER_BOARD_MAX_ITEMS) {
      continue;
    }
    seenMediaIds.add(mediaId);
    newItems.push({
      id: generateId(),
      mediaId,
      tierId: null,
      position: newItems.length,
    });
  }

  return validateTierBoardDocument({
    id: boardId,
    kind: 'list',
    title,
    description: template.description,
    tiers: newTiers,
    items: newItems,
    draftRevision: 1,
    updatedAt: now(),
  });
}

export function applyCanonicalMerge(
  document: TierBoardDocument,
  canonicalMap: ReadonlyMap<string, string | null>,
  now: () => string = defaultNow,
): CanonicalMergeResult {
  const sortedTiers = [...document.tiers].sort((left, right) => left.position - right.position);
  const priorityOrdered = renumberItemsByGroup(document.items, sortedTiers);

  const seenMediaIds = new Set<string>();
  const keptItems: TierItem[] = [];
  let remappedCount = 0;
  let deduplicatedCount = 0;
  let changed = false;

  for (const item of priorityOrdered) {
    if (item.mediaId === null) {
      keptItems.push(item);
      continue;
    }

    const hasMapping = canonicalMap.has(item.mediaId);
    const resolvedMediaId = hasMapping ? (canonicalMap.get(item.mediaId) ?? null) : item.mediaId;

    if (resolvedMediaId === null) {
      if (item.mediaId !== null) {
        changed = true;
      }
      keptItems.push({
        ...item,
        mediaId: null,
      });
      continue;
    }

    if (hasMapping && resolvedMediaId !== item.mediaId) {
      remappedCount += 1;
      changed = true;
    }

    if (seenMediaIds.has(resolvedMediaId)) {
      deduplicatedCount += 1;
      changed = true;
      continue;
    }

    seenMediaIds.add(resolvedMediaId);
    keptItems.push({
      ...item,
      mediaId: resolvedMediaId,
    });
  }

  if (!changed) {
    return {
      document,
      changed: false,
      remappedCount: 0,
      deduplicatedCount: 0,
    };
  }

  const nextDocument = commitDocumentChange(document, { items: keptItems }, now);
  return {
    document: nextDocument,
    changed: true,
    remappedCount,
    deduplicatedCount,
  };
}

export function createUndoSnapshot(document: TierBoardDocument): TierUndoSnapshot {
  return {
    expectedDraftRevision: document.draftRevision + 1,
    previousDocument: {
      ...document,
      tiers: document.tiers.map((tier) => ({ ...tier })),
      items: document.items.map((item) => ({ ...item })),
    },
  };
}

export function undoLastLocalEdit(
  currentDocument: TierBoardDocument,
  undoSnapshot: TierUndoSnapshot | null,
  now: () => string = defaultNow,
): TierBoardDocument {
  if (undoSnapshot === null) {
    throw createTierDomainError('NOT_FOUND', 'tierLists:errors.nothingToUndo', {
      field: 'undo',
    });
  }
  if (currentDocument.id !== undoSnapshot.previousDocument.id) {
    throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.undoBoardMismatch', {
      field: 'boardId',
    });
  }
  if (currentDocument.draftRevision !== undoSnapshot.expectedDraftRevision) {
    throw createTierDomainError('REVISION_CONFLICT', 'tierLists:errors.undoSuperseded', {
      field: 'draftRevision',
      serverRevision: currentDocument.draftRevision,
    });
  }

  return commitDocumentChange(
    currentDocument,
    {
      title: undoSnapshot.previousDocument.title,
      description: undoSnapshot.previousDocument.description,
      tiers: undoSnapshot.previousDocument.tiers,
      items: undoSnapshot.previousDocument.items,
    },
    now,
  );
}
