import { onlineManager } from '@tanstack/react-query';

export interface ConnectivitySnapshot {
  readonly isConnected: boolean | null;
  readonly isInternetReachable: boolean | null;
}

export interface NetInfoAdapter {
  addEventListener(listener: (state: ConnectivitySnapshot) => void): () => void;
  fetch?: () => Promise<ConnectivitySnapshot>;
}

let currentOnline = true;
let activeUnsubscribe: (() => void) | null = null;
let monitoringGeneration = 0;
const connectivityListeners = new Set<(online: boolean) => void>();

export function isConnectivitySnapshotOnline(state: ConnectivitySnapshot): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false;
}

function notifyConnectivityListeners(online: boolean): void {
  for (const listener of Array.from(connectivityListeners)) {
    listener(online);
  }
}

function updateLocalConnectivity(nextOnline: boolean): void {
  if (currentOnline !== nextOnline) {
    currentOnline = nextOnline;
    notifyConnectivityListeners(nextOnline);
  }
}

function isBrowserDomEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof window.addEventListener === 'function'
  );
}

function readBrowserConnectivitySnapshot(): ConnectivitySnapshot {
  const online =
    typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean'
      ? true
      : navigator.onLine;
  return {
    isConnected: online,
    isInternetReachable: online,
  };
}

function createBrowserConnectivityAdapter(): NetInfoAdapter | null {
  if (!isBrowserDomEnvironment()) {
    return null;
  }
  return {
    addEventListener: (listener) => {
      const emitCurrent = (): void => {
        listener(readBrowserConnectivitySnapshot());
      };
      window.addEventListener('online', emitCurrent);
      window.addEventListener('offline', emitCurrent);
      return () => {
        window.removeEventListener('online', emitCurrent);
        window.removeEventListener('offline', emitCurrent);
      };
    },
    fetch: () => Promise.resolve(readBrowserConnectivitySnapshot()),
  };
}

async function loadDefaultNetInfoAdapter(): Promise<NetInfoAdapter | null> {
  const browserAdapter = createBrowserConnectivityAdapter();
  if (browserAdapter !== null) {
    return browserAdapter;
  }
  try {
    const netInfoModule = await import('@react-native-community/netinfo');
    const candidate = netInfoModule.default;
    if (typeof candidate?.addEventListener !== 'function') {
      return null;
    }
    return {
      addEventListener: (listener) => candidate.addEventListener(listener),
      fetch: () => candidate.fetch(),
    };
  } catch {
    return null;
  }
}

function attachAdapter(adapter: NetInfoAdapter, generation: number): void {
  if (generation !== monitoringGeneration) {
    return;
  }

  let adapterUnsubscribe: (() => void) | null = null;

  onlineManager.setEventListener((setOnline) => {
    adapterUnsubscribe = adapter.addEventListener((state) => {
      if (generation !== monitoringGeneration) {
        return;
      }
      const nextOnline = isConnectivitySnapshotOnline(state);
      setOnline(nextOnline);
      updateLocalConnectivity(nextOnline);
    });

    if (typeof adapter.fetch === 'function') {
      void adapter
        .fetch()
        .then((state) => {
          if (generation !== monitoringGeneration) {
            return;
          }
          const nextOnline = isConnectivitySnapshotOnline(state);
          setOnline(nextOnline);
          updateLocalConnectivity(nextOnline);
        })
        .catch(() => undefined);
    }

    return () => {
      if (adapterUnsubscribe !== null) {
        adapterUnsubscribe();
        adapterUnsubscribe = null;
      }
    };
  });

  activeUnsubscribe = () => {
    if (adapterUnsubscribe !== null) {
      adapterUnsubscribe();
      adapterUnsubscribe = null;
    }
  };
}

export function startNetworkMonitoring(adapter?: NetInfoAdapter): () => void {
  stopNetworkMonitoring();
  const generation = monitoringGeneration;

  if (adapter !== undefined) {
    attachAdapter(adapter, generation);
    return () => {
      if (generation === monitoringGeneration) {
        stopNetworkMonitoring();
      }
    };
  }

  void loadDefaultNetInfoAdapter().then((resolvedAdapter) => {
    if (resolvedAdapter !== null && generation === monitoringGeneration) {
      attachAdapter(resolvedAdapter, generation);
    }
  });

  return () => {
    if (generation === monitoringGeneration) {
      stopNetworkMonitoring();
    }
  };
}

export function stopNetworkMonitoring(): void {
  monitoringGeneration += 1;
  if (activeUnsubscribe !== null) {
    activeUnsubscribe();
    activeUnsubscribe = null;
  }
  onlineManager.setEventListener(() => undefined);
}

export function getIsOnline(): boolean {
  return currentOnline;
}

export function subscribeConnectivity(listener: (online: boolean) => void): () => void {
  connectivityListeners.add(listener);
  return () => {
    connectivityListeners.delete(listener);
  };
}

export function setOnlineStatusForTesting(online: boolean): void {
  onlineManager.setOnline(online);
  updateLocalConnectivity(online);
}
