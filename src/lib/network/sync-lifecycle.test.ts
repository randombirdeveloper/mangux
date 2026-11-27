import { AppState } from 'react-native';

import { setOnlineStatusForTesting } from './connectivity';
import { subscribeSyncLifecycle } from './sync-lifecycle';

jest.mock('react-native', () => ({
  AppState: { addEventListener: jest.fn() },
}));

describe('shared sync lifecycle', () => {
  afterEach(() => {
    setOnlineStatusForTesting(true);
    jest.clearAllMocks();
  });

  it('shares one app subscription and only notifies registered listeners', () => {
    const addEventListener = jest.mocked(AppState.addEventListener);
    const remove = jest.fn();
    addEventListener.mockReturnValue({ remove });
    const library = { onForeground: jest.fn(), onConnectivityChange: jest.fn() };
    const tiers = { onForeground: jest.fn(), onConnectivityChange: jest.fn() };
    const unsubscribeLibrary = subscribeSyncLifecycle(library);
    const unsubscribeTiers = subscribeSyncLifecycle(tiers);

    try {
      expect(addEventListener).toHaveBeenCalledTimes(1);
      const foregroundListener = addEventListener.mock.calls[0]?.[1];
      foregroundListener?.('background');
      expect(library.onForeground).not.toHaveBeenCalled();
      foregroundListener?.('active');
      expect(library.onForeground).toHaveBeenCalledTimes(1);
      expect(tiers.onForeground).toHaveBeenCalledTimes(1);

      setOnlineStatusForTesting(false);
      expect(library.onConnectivityChange).toHaveBeenCalledWith(false);
      expect(tiers.onConnectivityChange).toHaveBeenCalledWith(false);
      unsubscribeLibrary();
      expect(remove).not.toHaveBeenCalled();

      setOnlineStatusForTesting(true);
      expect(library.onConnectivityChange).toHaveBeenCalledTimes(1);
      expect(tiers.onConnectivityChange).toHaveBeenLastCalledWith(true);
    } finally {
      unsubscribeLibrary();
      unsubscribeTiers();
    }

    expect(remove).toHaveBeenCalledTimes(1);
  });
});
