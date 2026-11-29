import type { SqliteDriver } from '@/lib/storage';
import type { UnitProgressRecord, UserMediaEntry } from '@/types';
import {
  isGuestScope,
  type ApplyRemoteSnapshotOptions,
  type ManualMediaRecord,
  type ScopeExportData,
  type ScopeSnapshot,
} from '../types';
import {
  findUnitProgress,
  getEntryFromDriver,
  getMonthlyGoalsFromDriver,
  insertUserMedia,
  listEntriesFromDriver,
  listEntryTagsFromDriver,
  listManualMediaFromDriver,
  listReleaseRemindersFromDriver,
  listTrackingEventsFromDriver,
  listUnitProgressFromDriver,
  updateUserMedia,
  upsertManualMedia,
  upsertUnitProgress,
} from './event-store';
import { listOutbox } from './sync-ops';

export async function applyRemoteSnapshot(
  deps: {
    readonly driver: SqliteDriver;
    readonly generateId: (prefix: string) => string;
  },
  scopeId: string,
  entries: readonly UserMediaEntry[],
  unitProgress: readonly UnitProgressRecord[],
  manualMedia: readonly ManualMediaRecord[] = [],
  options: ApplyRemoteSnapshotOptions = {},
): Promise<void> {
  await deps.driver.withTransaction(async () => {
    for (const manual of manualMedia) {
      await upsertManualMedia(deps.driver, manual, scopeId);
    }

    for (const entry of entries) {
      const existing = await getEntryFromDriver(deps.driver, scopeId, entry.mediaId);
      const scopedEntry: UserMediaEntry = {
        ...entry,
        id: existing !== null ? existing.id : deps.generateId('um'),
        scopeId,
        episodeProgress:
          entry.episodeProgress !== undefined
            ? entry.episodeProgress
            : existing !== null
              ? (existing.episodeProgress ?? null)
              : null,
        lastProgressAt:
          entry.lastProgressAt !== undefined
            ? entry.lastProgressAt
            : existing !== null
              ? (existing.lastProgressAt ?? null)
              : null,
        syncState: isGuestScope(scopeId) ? 'local' : 'synced',
      };
      if (existing === null) {
        await insertUserMedia(deps.driver, scopedEntry);
      } else {
        await updateUserMedia(deps.driver, scopedEntry);
      }
    }

    for (const unit of unitProgress) {
      const existingUnit = await findUnitProgress(
        deps.driver,
        scopeId,
        unit.mediaId,
        unit.runId,
        unit.unitId,
      );
      await upsertUnitProgress(deps.driver, {
        ...unit,
        id: existingUnit !== null ? existingUnit.id : deps.generateId('up'),
        scopeId,
      });
    }

    if (options.reconcileDeletions === true && !isGuestScope(scopeId)) {
      const protectedIds = new Set<string>(options.protectedMediaIds ?? []);
      const outboxItems = await listOutbox(deps.driver, scopeId);
      for (const item of outboxItems) {
        if (item.status === 'pending' || item.status === 'conflict') {
          protectedIds.add(item.mediaId);
        }
      }

      const remoteMediaIds = new Set(entries.map((entry) => entry.mediaId));
      const remoteUnitKeys = new Set(
        unitProgress.map((unit) => `${unit.mediaId}::${unit.runId}::${unit.unitId}`),
      );
      const remoteManualIds = new Set(manualMedia.map((manual) => manual.id));

      const localEntries = await listEntriesFromDriver(deps.driver, scopeId);
      const nonSyncedLocalMediaIds = new Set<string>();
      for (const localEntry of localEntries) {
        if (localEntry.syncState !== 'synced') {
          nonSyncedLocalMediaIds.add(localEntry.mediaId);
        }
      }

      for (const localEntry of localEntries) {
        if (
          localEntry.syncState === 'synced' &&
          !protectedIds.has(localEntry.mediaId) &&
          !remoteMediaIds.has(localEntry.mediaId)
        ) {
          await deps.driver.run(
            'DELETE FROM user_unit_progress WHERE scope_id = ? AND media_id = ?',
            [scopeId, localEntry.mediaId],
          );
          await deps.driver.run('DELETE FROM user_media WHERE scope_id = ? AND media_id = ?', [
            scopeId,
            localEntry.mediaId,
          ]);
          if (localEntry.isManual && !remoteManualIds.has(localEntry.mediaId)) {
            await deps.driver.run(
              'DELETE FROM local_manual_media WHERE scope_id = ? AND id = ?',
              [scopeId, localEntry.mediaId],
            );
          }
        }
      }

      const localUnits = await listUnitProgressFromDriver(deps.driver, scopeId);
      for (const localUnit of localUnits) {
        if (
          protectedIds.has(localUnit.mediaId) ||
          nonSyncedLocalMediaIds.has(localUnit.mediaId)
        ) {
          continue;
        }
        const unitKey = `${localUnit.mediaId}::${localUnit.runId}::${localUnit.unitId}`;
        if (!remoteUnitKeys.has(unitKey)) {
          await deps.driver.run('DELETE FROM user_unit_progress WHERE scope_id = ? AND id = ?', [
            scopeId,
            localUnit.id,
          ]);
        }
      }

      const localManuals = await listManualMediaFromDriver(deps.driver, scopeId);
      for (const manual of localManuals) {
        if (
          protectedIds.has(manual.id) ||
          nonSyncedLocalMediaIds.has(manual.id) ||
          remoteManualIds.has(manual.id) ||
          remoteMediaIds.has(manual.id)
        ) {
          continue;
        }
        const remainingEntry = await getEntryFromDriver(deps.driver, scopeId, manual.id);
        if (remainingEntry === null) {
          await deps.driver.run(
            'DELETE FROM local_manual_media WHERE scope_id = ? AND id = ?',
            [scopeId, manual.id],
          );
        }
      }
    }
  });
}

export async function getScopeSnapshot(
  driver: SqliteDriver,
  scopeId: string,
): Promise<ScopeSnapshot> {
  const [entries, unitProgress, manualMedia, events, outbox] = await Promise.all([
    listEntriesFromDriver(driver, scopeId),
    listUnitProgressFromDriver(driver, scopeId),
    listManualMediaFromDriver(driver, scopeId),
    listTrackingEventsFromDriver(driver, scopeId),
    listOutbox(driver, scopeId),
  ]);
  return {
    scopeId,
    entries,
    unitProgress,
    manualMedia,
    events,
    outbox,
  };
}

export async function exportScopeData(
  driver: SqliteDriver,
  now: () => string,
  scopeId: string,
): Promise<ScopeExportData> {
  const [entries, unitProgress, manualMedia, entryTags, monthlyGoals, releaseReminders] =
    await Promise.all([
      listEntriesFromDriver(driver, scopeId),
      listUnitProgressFromDriver(driver, scopeId),
      listManualMediaFromDriver(driver, scopeId),
      listEntryTagsFromDriver(driver, scopeId),
      getMonthlyGoalsFromDriver(driver, scopeId),
      listReleaseRemindersFromDriver(driver, scopeId),
    ]);

  return {
    exportedAt: now(),
    scopeId,
    entries: entries.map((entry) => ({
      mediaId: entry.mediaId,
      mediaKind: entry.mediaKind,
      trackingFormat: entry.trackingFormat,
      title: entry.snapshotTitle,
      status: entry.status,
      score: entry.score,
      isFavorite: entry.isFavorite,
      privateNote: entry.privateNote,
      showInShowcase: entry.showInShowcase,
      runCount: entry.runCount,
      chapterProgress: entry.chapterProgress,
      episodeProgress: entry.episodeProgress ?? null,
      isManual: entry.isManual,
      updatedAt: entry.updatedAt,
    })),
    unitProgress: unitProgress.map((unit) => ({
      mediaId: unit.mediaId,
      unitId: unit.unitId,
      runId: unit.runId,
      unitType: unit.unitType,
      runtimeMinutes: unit.runtimeMinutes,
      runtimeIsEstimate: unit.runtimeIsEstimate,
      completedAt: unit.completedAt,
      undoneAt: unit.undoneAt,
    })),
    manualMedia: manualMedia.map((manual) => ({
      id: manual.id,
      kind: manual.kind,
      title: manual.title,
      totalUnits: manual.totalUnits,
      runtimeMinutes: manual.runtimeMinutes,
      lastChapterLabel: manual.lastChapterLabel,
      releaseStatus: manual.releaseStatus,
    })),
    entryTags: entryTags.map((tag) => ({
      mediaId: tag.mediaId,
      tagName: tag.tagName,
      createdAt: tag.createdAt,
    })),
    monthlyGoals:
      monthlyGoals !== null
        ? {
            moviesTarget: monthlyGoals.moviesTarget,
            episodesTarget: monthlyGoals.episodesTarget,
            chaptersTarget: monthlyGoals.chaptersTarget,
            updatedAt: monthlyGoals.updatedAt,
          }
        : null,
    releaseReminders: releaseReminders.map((reminder) => ({
      mediaId: reminder.mediaId,
      enabled: reminder.enabled,
      updatedAt: reminder.updatedAt,
    })),
  };
}

export async function purgeScopeData(driver: SqliteDriver, scopeId: string): Promise<void> {
  await driver.withTransaction(async () => {
    await driver.run('DELETE FROM sync_outbox WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM tracking_events WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM user_unit_progress WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_entry_tags WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_release_reminders WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_goals WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM user_media WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_manual_media WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_profile WHERE scope_id = ?', [scopeId]);
  });
}
