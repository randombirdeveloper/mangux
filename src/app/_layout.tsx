import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { StorageErrorBanner } from '@/components/storage-error-banner';
import {
  AuthRepositoryProvider,
  BirthDateGateModal,
  GuestMergeModal,
  getDefaultAuthRepository,
  useAgePolicyStore,
  useAuth,
  useAuthLifecycle,
  useAuthRepository,
  useAuthStore,
} from '@/features/auth';
import {
  CatalogRepositoryProvider,
  getDefaultCatalogRepository,
} from '@/features/catalog';
import {
  GUEST_SCOPE_ID,
  LibraryRepositoryProvider,
  SqliteLibraryRepository,
  notifyLibraryScopeChanged,
  setDefaultLibraryRepository,
  useLibrarySync,
  type LibraryRepository,
} from '@/features/library';
import {
  ProfileRepositoryProvider,
  getDefaultProfileRepository,
} from '@/features/profile';
import { cleanupStaleExportTempFiles } from '@/features/settings/export-delivery';
import {
  SqliteTierListRepository,
  TierListsRepositoryProvider,
  setDefaultTierListsRepository,
  useTierSync,
  type TierListsRepository,
} from '@/features/tier-lists/core';
import { ensureI18nInitialized, initI18n } from '@/i18n';
import { appConfig } from '@/lib/config';
import { startNetworkMonitoring, stopNetworkMonitoring } from '@/lib/network';
import {
  createDefaultObservabilitySink,
  getObservabilitySink,
  hydrateBetaTelemetryOptIn,
  reportTechnicalHealthEvent,
  setObservabilitySink,
} from '@/lib/observability';
import { appQueryClient } from '@/lib/query';
import {
  DeferredNativeSqliteDriver,
  MemorySqliteDriver,
  type SqliteDriver,
  type StorageHealthState,
} from '@/lib/storage';
import { ThemeProvider, useTheme } from '@/theme';
import type { AppError } from '@/types';

import { resolveSafeReturnHref } from './route-params';

ensureI18nInitialized();

const appBootStartedAtMs = Date.now();

let platformSqliteDriver: SqliteDriver | null = null;
let platformLibraryRepository: LibraryRepository | null = null;
let platformTierListsRepository: TierListsRepository | null = null;
let platformNativeDriver: DeferredNativeSqliteDriver | null = null;

function getPlatformSqliteDriver(): SqliteDriver {
  if (platformSqliteDriver === null) {
    if (Platform.OS === 'ios' || Platform.OS === 'android') {
      platformNativeDriver = new DeferredNativeSqliteDriver('mangux.db');
      platformSqliteDriver = platformNativeDriver;
    } else {
      platformSqliteDriver = new MemorySqliteDriver();
    }
  }
  return platformSqliteDriver;
}

function getPlatformLibraryRepository(): LibraryRepository {
  if (platformLibraryRepository === null) {
    platformLibraryRepository = new SqliteLibraryRepository(getPlatformSqliteDriver());
    setDefaultLibraryRepository(platformLibraryRepository);
  }
  return platformLibraryRepository;
}

function getPlatformTierListsRepository(): TierListsRepository {
  if (platformTierListsRepository === null) {
    platformTierListsRepository = new SqliteTierListRepository(getPlatformSqliteDriver());
    setDefaultTierListsRepository(platformTierListsRepository);
  }
  return platformTierListsRepository;
}

function RootNavigatorShell(): ReactElement {
  const { colors, resolvedMode } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const authRepository = useAuthRepository();
  const {
    isAuthenticated,
    email,
    activeScopeId,
    pendingGuestMerge,
    bootstrap,
    consumePendingReturnRoute,
    dismissGuestMerge,
  } = useAuth();

  const [storageHealth, setStorageHealth] = useState<StorageHealthState>(() =>
    platformNativeDriver !== null
      ? platformNativeDriver.getHealthState()
      : { status: 'idle', error: null },
  );

  useEffect(() => {
    const driver = platformNativeDriver;
    if (driver === null) {
      return undefined;
    }
    setStorageHealth(driver.getHealthState());
    return driver.subscribeHealth(setStorageHealth);
  }, []);

  useEffect(() => {
    startNetworkMonitoring();
    return () => {
      stopNetworkMonitoring();
    };
  }, []);

  const handleSyncAuthError = useCallback((error: AppError) => {
    useAuthStore.getState().setReauthRequired(error);
  }, []);

  const handleAccountDeleted = useCallback(async () => {
    await authRepository.signOut().catch(() => undefined);
    await authRepository.clearAuthStorage().catch(() => undefined);
    useAuthStore.getState().setGuest({ rememberMe: false });
    notifyLibraryScopeChanged(GUEST_SCOPE_ID);
  }, [authRepository]);

  useEffect(() => {
    void cleanupStaleExportTempFiles();
  }, []);

  useAuthLifecycle();

  useLibrarySync({
    activeScopeId,
    isAuthenticated,
    onAuthError: handleSyncAuthError,
    onAccountDeleted: handleAccountDeleted,
  });

  useTierSync({
    activeScopeId,
    isAuthenticated,
    onAuthError: handleSyncAuthError,
    onAccountDeleted: handleAccountDeleted,
  });

  useEffect(() => {
    void initI18n();
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleRetryStorage = useCallback(() => {
    const driver = platformNativeDriver;
    if (driver !== null) {
      void driver.retryOpen().catch(() => undefined);
    }
  }, []);

  const requiresBirthDate = useAgePolicyStore((state) => state.requiresBirthDate);

  const showGlobalGuestMerge =
    pendingGuestMerge && isAuthenticated && pathname !== '/auth/sign-in';
  const showBirthDateGate =
    isAuthenticated && requiresBirthDate && !showGlobalGuestMerge;

  const handleGlobalMergeFinished = (): void => {
    dismissGuestMerge();
    const pendingReturn = consumePendingReturnRoute();
    if (pendingReturn !== null) {
      router.replace(resolveSafeReturnHref(pendingReturn));
    }
  };

  return (
    <>
      <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="media/[id]" />
        <Stack.Screen name="people/[provider]/[id]" />
        <Stack.Screen name="auth/sign-in" />
        <Stack.Screen name="auth/sign-up" />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="auth/reset-password" />
        <Stack.Screen name="profile/settings" />
        <Stack.Screen name="profile/statistics" />
        <Stack.Screen name="u/[handle]" />
        <Stack.Screen name="tier-lists/index" />
        <Stack.Screen name="tier-lists/new" />
        <Stack.Screen name="tier-lists/[id]/index" />
        <Stack.Screen name="tier-lists/[id]/edit" />
        <Stack.Screen name="tier-templates/[id]/edit" />
        <Stack.Screen name="t/[shareId]" />
        <Stack.Screen name="templates/[shareId]" />
      </Stack>
      <StorageErrorBanner
        visible={storageHealth.status === 'error'}
        onRetry={handleRetryStorage}
        {...(storageHealth.error !== null
          ? { messageKey: storageHealth.error.messageKey }
          : {})}
      />
      <GuestMergeModal
        visible={showGlobalGuestMerge}
        accountScopeId={activeScopeId}
        accountLabel={email ?? activeScopeId}
        onCompleted={handleGlobalMergeFinished}
        onSkipped={handleGlobalMergeFinished}
        onClose={dismissGuestMerge}
      />
      <BirthDateGateModal visible={showBirthDateGate} />
    </>
  );
}

export default function RootLayout(): ReactElement {
  const catalogRepository = getDefaultCatalogRepository();
  const libraryRepository = getPlatformLibraryRepository();
  const authRepository = getDefaultAuthRepository();
  const profileRepository = getDefaultProfileRepository();
  const tierListsRepository = getPlatformTierListsRepository();

  useEffect(() => {
    const sink = createDefaultObservabilitySink({
      endpointUrl: appConfig.telemetryUrl,
    });
    setObservabilitySink(sink);
    let cancelled = false;
    void hydrateBetaTelemetryOptIn().then(() => {
      if (!cancelled) {
        const durationMs = Math.max(0, Date.now() - appBootStartedAtMs);
        reportTechnicalHealthEvent('storage', 'app_boot_ready', { durationMs });
      }
    });
    return () => {
      cancelled = true;
      void sink.flush().finally(() => {
        sink.dispose();
      });
      if (getObservabilitySink() === sink) {
        setObservabilitySink(null);
      }
    };
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={appQueryClient}>
          <ThemeProvider>
            <CatalogRepositoryProvider repository={catalogRepository}>
              <LibraryRepositoryProvider repository={libraryRepository}>
                <AuthRepositoryProvider repository={authRepository}>
                  <ProfileRepositoryProvider repository={profileRepository}>
                    <TierListsRepositoryProvider repository={tierListsRepository}>
                      <RootNavigatorShell />
                    </TierListsRepositoryProvider>
                  </ProfileRepositoryProvider>
                </AuthRepositoryProvider>
              </LibraryRepositoryProvider>
            </CatalogRepositoryProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
