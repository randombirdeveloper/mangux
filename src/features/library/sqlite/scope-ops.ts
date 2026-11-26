import type { SqliteDriver } from '@/lib/storage';
import type { UnitProgressRecord, UserMediaEntry } from '@/types';
import {
  isGuestScope,
  type ManualMediaRecord,
  type ScopeExportData,
  type ScopeSnapshot,
} from '../types';
import {
  findUnitProgress,
  getEntryFromDriver,
  insertUserMedia,
  listEntriesFromDriver,
  listManualMediaFromDriver,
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
  const [entries, unitProgress, manualMedia] = await Promise.all([
    listEntriesFromDriver(driver, scopeId),
    listUnitProgressFromDriver(driver, scopeId),
    listManualMediaFromDriver(driver, scopeId),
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
  };
}

export async function purgeScopeData(driver: SqliteDriver, scopeId: string): Promise<void> {
  await driver.withTransaction(async () => {
    await driver.run('DELETE FROM sync_outbox WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM tracking_events WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM user_unit_progress WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM user_media WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_manual_media WHERE scope_id = ?', [scopeId]);
    await driver.run('DELETE FROM local_profile WHERE scope_id = ?', [scopeId]);
  });
}
