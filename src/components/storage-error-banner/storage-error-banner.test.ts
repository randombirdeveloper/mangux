import fs from 'node:fs';
import path from 'node:path';

import { changeUiLanguage, ensureI18nInitialized, i18n } from '@/i18n';
import { i18nResources } from '@/i18n/resources';
import { setObservabilitySink, type ObservabilitySink } from '@/lib/observability';
import {
  DeferredNativeSqliteDriver,
  MemorySqliteDriver,
  StorageInitializationError,
  type StorageHealthState,
} from '@/lib/storage';

interface BannerViewContract {
  readonly visible: boolean;
  readonly messageKey?: string;
}

function deriveBannerContract(state: StorageHealthState): BannerViewContract {
  const visible = state.status === 'error';
  if (state.error !== null) {
    return {
      visible,
      messageKey: state.error.messageKey,
    };
  }
  return { visible };
}

describe('StorageErrorBanner contract and root layout wiring', () => {
  afterEach(() => {
    setObservabilitySink(null);
  });

  test('transitions DeferredNativeSqliteDriver health state idle -> error -> ready on retryOpen()', async () => {
    const capturedContexts: string[] = [];
    const sink: ObservabilitySink = {
      captureError: (context) => {
        capturedContexts.push(context);
      },
      captureEvent: () => undefined,
    };
    setObservabilitySink(sink);

    let openerAttempts = 0;
    let shouldFail = true;
    const backingDriver = new MemorySqliteDriver();

    const driver = new DeferredNativeSqliteDriver('mangux.db', async () => {
      openerAttempts += 1;
      if (shouldFail) {
        throw new Error('SQLite native open failed');
      }
      return backingDriver;
    });

    const observedStates: StorageHealthState[] = [];
    const unsubscribe = driver.subscribeHealth((state) => {
      observedStates.push(state);
    });

    expect(driver.getHealthState()).toEqual({ status: 'idle', error: null });
    expect(deriveBannerContract(driver.getHealthState())).toEqual({ visible: false });

    await expect(driver.getAll('SELECT 1')).rejects.toBeInstanceOf(StorageInitializationError);
    expect(openerAttempts).toBe(1);
    expect(capturedContexts).toEqual(['storage.open']);

    const errorState = driver.getHealthState();
    expect(errorState.status).toBe('error');
    expect(errorState.error).toEqual({
      kind: 'storage',
      messageKey: 'errors:storage',
      retryable: false,
    });
    expect(deriveBannerContract(errorState)).toEqual({
      visible: true,
      messageKey: 'errors:storage',
    });

    await expect(driver.retryOpen()).rejects.toBeInstanceOf(StorageInitializationError);
    expect(openerAttempts).toBe(2);
    expect(driver.getHealthState().status).toBe('error');
    expect(deriveBannerContract(driver.getHealthState()).visible).toBe(true);

    shouldFail = false;
    await expect(driver.retryOpen()).resolves.toBeUndefined();
    expect(openerAttempts).toBe(3);

    const readyState = driver.getHealthState();
    expect(readyState).toEqual({ status: 'ready', error: null });
    expect(deriveBannerContract(readyState)).toEqual({ visible: false });
    expect(observedStates.map((item) => item.status)).toEqual(['error', 'error', 'ready']);

    await driver.close();
    expect(driver.getHealthState()).toEqual({ status: 'idle', error: null });
    unsubscribe();
  });

  test('provides non-empty TR and EN dictionary keys for StorageErrorBanner', async () => {
    ensureI18nInitialized('en');

    const trErrors = i18nResources.tr.errors;
    const enErrors = i18nResources.en.errors;
    const trCommon = i18nResources.tr.common;
    const enCommon = i18nResources.en.common;

    expect(typeof trErrors.storageInitTitle).toBe('string');
    expect(trErrors.storageInitTitle.trim().length).toBeGreaterThan(0);
    expect(typeof enErrors.storageInitTitle).toBe('string');
    expect(enErrors.storageInitTitle.trim().length).toBeGreaterThan(0);

    expect(typeof trErrors.storage).toBe('string');
    expect(trErrors.storage.trim().length).toBeGreaterThan(0);
    expect(typeof enErrors.storage).toBe('string');
    expect(enErrors.storage.trim().length).toBeGreaterThan(0);

    expect(typeof trCommon.actions.retry).toBe('string');
    expect(trCommon.actions.retry.trim().length).toBeGreaterThan(0);
    expect(typeof enCommon.actions.retry).toBe('string');
    expect(enCommon.actions.retry.trim().length).toBeGreaterThan(0);

    expect(typeof trErrors.saveFailed).toBe('string');
    expect(trErrors.saveFailed.trim().length).toBeGreaterThan(0);
    expect(typeof enErrors.saveFailed).toBe('string');
    expect(enErrors.saveFailed.trim().length).toBeGreaterThan(0);

    expect(typeof trErrors.unknown).toBe('string');
    expect(trErrors.unknown.trim().length).toBeGreaterThan(0);
    expect(typeof enErrors.unknown).toBe('string');
    expect(enErrors.unknown.trim().length).toBeGreaterThan(0);

    await changeUiLanguage('tr');
    expect(i18n.t('errors:storageInitTitle')).toBe(trErrors.storageInitTitle);
    expect(i18n.t('errors:storage')).toBe(trErrors.storage);
    expect(i18n.t('common:actions.retry')).toBe(trCommon.actions.retry);

    await changeUiLanguage('en');
    expect(i18n.t('errors:storageInitTitle')).toBe(enErrors.storageInitTitle);
    expect(i18n.t('errors:storage')).toBe(enErrors.storage);
    expect(i18n.t('common:actions.retry')).toBe(enCommon.actions.retry);
  });

  test('wires StorageErrorBanner, startNetworkMonitoring, and useLibrarySync without silent native fallback in _layout.tsx', () => {
    const rootLayoutPath = path.join(process.cwd(), 'src', 'app', '_layout.tsx');
    const rootLayoutSource = fs.readFileSync(rootLayoutPath, 'utf8');

    const deferredDriverPath = path.join(
      process.cwd(),
      'src',
      'lib',
      'storage',
      'deferred-native-driver.ts',
    );
    const deferredDriverSource = fs.readFileSync(deferredDriverPath, 'utf8');

    const bannerComponentPath = path.join(
      process.cwd(),
      'src',
      'components',
      'storage-error-banner',
      'index.tsx',
    );
    const bannerComponentSource = fs.readFileSync(bannerComponentPath, 'utf8');

    expect(deferredDriverSource).not.toContain('MemorySqliteDriver');

    expect(rootLayoutSource).toContain("if (Platform.OS === 'ios' || Platform.OS === 'android')");
    expect(rootLayoutSource).toContain("new DeferredNativeSqliteDriver('mangux.db')");
    const nativeBranchMatch =
      /if\s*\(Platform\.OS === 'ios' \|\| Platform\.OS === 'android'\)\s*\{([\s\S]*?)\}\s*else\s*\{([\s\S]*?)\}/.exec(
        rootLayoutSource,
      );
    expect(nativeBranchMatch).not.toBeNull();
    if (nativeBranchMatch !== null) {
      const nativeBranch = nativeBranchMatch[1] ?? '';
      const nonNativeBranch = nativeBranchMatch[2] ?? '';
      expect(nativeBranch).toContain('DeferredNativeSqliteDriver');
      expect(nativeBranch).not.toContain('MemorySqliteDriver');
      expect(nonNativeBranch).toContain('new MemorySqliteDriver()');
    }

    expect(rootLayoutSource).toContain("import { StorageErrorBanner } from '@/components/storage-error-banner'");
    expect(rootLayoutSource).toContain('<StorageErrorBanner');
    expect(rootLayoutSource).toContain("visible={storageHealth.status === 'error'}");
    expect(rootLayoutSource).toContain('onRetry={handleRetryStorage}');
    expect(rootLayoutSource).toContain('driver.retryOpen()');

    expect(rootLayoutSource).toContain('startNetworkMonitoring()');
    expect(rootLayoutSource).toContain('stopNetworkMonitoring()');
    expect(rootLayoutSource).toContain('useLibrarySync({');
    expect(rootLayoutSource).toContain('activeScopeId');
    expect(rootLayoutSource).toContain('isAuthenticated');
    expect(rootLayoutSource).toContain('onAuthError: handleSyncAuthError');

    expect(bannerComponentSource).toContain("t('errors:storageInitTitle')");
    expect(bannerComponentSource).toContain("t('errors:storage')");
    expect(bannerComponentSource).toContain("t('common:actions.retry')");
    expect(bannerComponentSource).toContain('testID="storage-error-banner"');
  });
});
