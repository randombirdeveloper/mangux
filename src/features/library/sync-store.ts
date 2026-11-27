import { create } from 'zustand';

export type SyncBannerStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncStoreData {
  readonly status: SyncBannerStatus;
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly conflictCount: number;
  readonly lastErrorKey: string | null;
  readonly lastSyncedAt: string | null;
}

export interface SyncStoreState extends SyncStoreData {
  readonly triggerManualSync: (() => Promise<void>) | null;
  readonly setStatus: (status: SyncBannerStatus, lastErrorKey?: string | null) => void;
  readonly setCounts: (counts: {
    readonly pendingCount: number;
    readonly failedCount: number;
    readonly conflictCount: number;
  }) => void;
  readonly setLastSyncedAt: (lastSyncedAt: string | null) => void;
  readonly setTriggerManualSync: (trigger: (() => Promise<void>) | null) => void;
  readonly resetSyncStore: () => void;
}

export const INITIAL_SYNC_STORE_STATE: SyncStoreData = {
  status: 'idle',
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  lastErrorKey: null,
  lastSyncedAt: null,
};

export const useSyncStore = create<SyncStoreState>()((set) => ({
  ...INITIAL_SYNC_STORE_STATE,
  triggerManualSync: null,
  setStatus: (status, lastErrorKey = null) =>
    set({
      status,
      lastErrorKey,
    }),
  setCounts: (counts) =>
    set({
      pendingCount: counts.pendingCount,
      failedCount: counts.failedCount,
      conflictCount: counts.conflictCount,
    }),
  setLastSyncedAt: (lastSyncedAt) => set({ lastSyncedAt }),
  setTriggerManualSync: (triggerManualSync) => set({ triggerManualSync }),
  resetSyncStore: () =>
    set({
      ...INITIAL_SYNC_STORE_STATE,
      triggerManualSync: null,
    }),
}));
