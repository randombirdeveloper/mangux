import { onlineManager } from '@tanstack/react-query';
import {
  getIsOnline,
  isConnectivitySnapshotOnline,
  setOnlineStatusForTesting,
  startNetworkMonitoring,
  stopNetworkMonitoring,
  subscribeConnectivity,
  type ConnectivitySnapshot,
  type NetInfoAdapter,
} from './index';

describe('network connectivity monitoring', () => {
  afterEach(() => {
    stopNetworkMonitoring();
    setOnlineStatusForTesting(true);
  });

  it('evaluates NetInfo connectivity snapshots accurately', () => {
    expect(isConnectivitySnapshotOnline({ isConnected: false, isInternetReachable: true })).toBe(
      false,
    );
    expect(isConnectivitySnapshotOnline({ isConnected: true, isInternetReachable: false })).toBe(
      false,
    );
    expect(isConnectivitySnapshotOnline({ isConnected: null, isInternetReachable: false })).toBe(
      false,
    );
    expect(isConnectivitySnapshotOnline({ isConnected: true, isInternetReachable: true })).toBe(
      true,
    );
    expect(isConnectivitySnapshotOnline({ isConnected: true, isInternetReachable: null })).toBe(
      true,
    );
  });

  it('syncs transitions to subscribers and TanStack Query onlineManager', () => {
    let emittedListener: ((state: ConnectivitySnapshot) => void) | null = null;
    let unsubscribedCount = 0;

    const adapter: NetInfoAdapter = {
      addEventListener: (listener) => {
        emittedListener = listener;
        return () => {
          unsubscribedCount += 1;
          emittedListener = null;
        };
      },
    };

    const transitions: boolean[] = [];
    const unsubscribe = subscribeConnectivity((online) => {
      transitions.push(online);
    });

    const stop = startNetworkMonitoring(adapter);

    expect(getIsOnline()).toBe(true);
    expect(onlineManager.isOnline()).toBe(true);
    expect(emittedListener).not.toBeNull();

    const trigger = (snapshot: ConnectivitySnapshot): void => {
      if (emittedListener !== null) {
        emittedListener(snapshot);
      }
    };

    trigger({ isConnected: false, isInternetReachable: false });
    expect(getIsOnline()).toBe(false);
    expect(onlineManager.isOnline()).toBe(false);
    expect(transitions).toEqual([false]);

    trigger({ isConnected: true, isInternetReachable: false });
    expect(getIsOnline()).toBe(false);
    expect(onlineManager.isOnline()).toBe(false);
    expect(transitions).toEqual([false]);

    trigger({ isConnected: true, isInternetReachable: true });
    expect(getIsOnline()).toBe(true);
    expect(onlineManager.isOnline()).toBe(true);
    expect(transitions).toEqual([false, true]);

    unsubscribe();
    stop();
    expect(unsubscribedCount).toBe(1);
  });

  it('supports setOnlineStatusForTesting and does not crash in node when started without adapter', async () => {
    const transitions: boolean[] = [];
    const unsubscribe = subscribeConnectivity((online) => {
      transitions.push(online);
    });

    setOnlineStatusForTesting(false);
    expect(getIsOnline()).toBe(false);
    expect(onlineManager.isOnline()).toBe(false);

    setOnlineStatusForTesting(true);
    expect(getIsOnline()).toBe(true);
    expect(onlineManager.isOnline()).toBe(true);
    expect(transitions).toEqual([false, true]);

    unsubscribe();

    expect(() => startNetworkMonitoring()).not.toThrow();
    await Promise.resolve();
    stopNetworkMonitoring();
  });
});
