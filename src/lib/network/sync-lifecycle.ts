import { AppState, type NativeEventSubscription } from 'react-native';

import { subscribeConnectivity } from './connectivity';

interface SyncLifecycleListener {
  readonly onConnectivityChange: (online: boolean) => void;
  readonly onForeground: () => void;
}

const listeners = new Set<SyncLifecycleListener>();
let appStateSubscription: NativeEventSubscription | null = null;
let unsubscribeConnectivity: (() => void) | null = null;

export function subscribeSyncLifecycle(listener: SyncLifecycleListener): () => void {
  const registration = { ...listener };
  listeners.add(registration);
  if (listeners.size === 1) {
    unsubscribeConnectivity = subscribeConnectivity((online) => {
      for (const subscriber of [...listeners]) {
        subscriber.onConnectivityChange(online);
      }
    });
    appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        for (const subscriber of [...listeners]) {
          subscriber.onForeground();
        }
      }
    });
  }

  return () => {
    listeners.delete(registration);
    if (listeners.size === 0) {
      appStateSubscription?.remove();
      appStateSubscription = null;
      unsubscribeConnectivity?.();
      unsubscribeConnectivity = null;
    }
  };
}
