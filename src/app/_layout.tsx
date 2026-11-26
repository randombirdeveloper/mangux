import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactElement } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  AuthRepositoryProvider,
  GuestMergeModal,
  getDefaultAuthRepository,
  useAuth,
  useAuthLifecycle,
} from '@/features/auth';
import {
  CatalogRepositoryProvider,
  getDefaultCatalogRepository,
} from '@/features/catalog';
import {
  LibraryRepositoryProvider,
  SqliteLibraryRepository,
  setDefaultLibraryRepository,
  type LibraryRepository,
} from '@/features/library';
import {
  ProfileRepositoryProvider,
  getDefaultProfileRepository,
} from '@/features/profile';
import { ensureI18nInitialized, initI18n } from '@/i18n';
import { appQueryClient } from '@/lib/query';
import {
  ExpoSqliteDriver,
  MemorySqliteDriver,
  type SqlValue,
  type SqliteDriver,
  type SqliteRunResult,
} from '@/lib/storage';
import { ThemeProvider, useTheme } from '@/theme';

import { resolveSafeReturnHref } from './route-params';

ensureI18nInitialized();

class DeferredNativeSqliteDriver implements SqliteDriver {
  private readonly databaseName: string;
  private driverPromise: Promise<SqliteDriver> | null = null;

  constructor(databaseName: string) {
    this.databaseName = databaseName;
  }

  private resolveDriver(): Promise<SqliteDriver> {
    if (this.driverPromise === null) {
      this.driverPromise = ExpoSqliteDriver.open(this.databaseName).catch(
        () => new MemorySqliteDriver(),
      );
    }
    return this.driverPromise;
  }

  async exec(sql: string): Promise<void> {
    const driver = await this.resolveDriver();
    await driver.exec(sql);
  }

  async run(sql: string, params?: readonly SqlValue[]): Promise<SqliteRunResult> {
    const driver = await this.resolveDriver();
    return driver.run(sql, params);
  }

  async getFirst(sql: string, params?: readonly SqlValue[]): Promise<unknown | null> {
    const driver = await this.resolveDriver();
    return driver.getFirst(sql, params);
  }

  async getAll(sql: string, params?: readonly SqlValue[]): Promise<readonly unknown[]> {
    const driver = await this.resolveDriver();
    return driver.getAll(sql, params);
  }

  async withTransaction<T>(task: () => Promise<T>): Promise<T> {
    const driver = await this.resolveDriver();
    return driver.withTransaction(task);
  }

  async close(): Promise<void> {
    if (this.driverPromise === null) {
      return;
    }
    const driver = await this.driverPromise;
    await driver.close();
  }
}

let platformLibraryRepository: LibraryRepository | null = null;

function getPlatformLibraryRepository(): LibraryRepository {
  if (platformLibraryRepository === null) {
    const driver: SqliteDriver =
      Platform.OS === 'ios' || Platform.OS === 'android'
        ? new DeferredNativeSqliteDriver('mangux.db')
        : new MemorySqliteDriver();
    platformLibraryRepository = new SqliteLibraryRepository(driver);
    setDefaultLibraryRepository(platformLibraryRepository);
  }
  return platformLibraryRepository;
}

function RootNavigatorShell(): ReactElement {
  const { colors, resolvedMode } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const {
    isAuthenticated,
    email,
    activeScopeId,
    pendingGuestMerge,
    bootstrap,
    consumePendingReturnRoute,
    dismissGuestMerge,
  } = useAuth();

  useAuthLifecycle();

  useEffect(() => {
    void initI18n();
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const showGlobalGuestMerge =
    pendingGuestMerge && isAuthenticated && pathname !== '/auth/sign-in';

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
        <Stack.Screen name="auth/sign-in" />
        <Stack.Screen name="auth/sign-up" />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="auth/reset-password" />
        <Stack.Screen name="profile/settings" />
        <Stack.Screen name="profile/statistics" />
        <Stack.Screen name="u/[handle]" />
      </Stack>
      <GuestMergeModal
        visible={showGlobalGuestMerge}
        accountScopeId={activeScopeId}
        accountLabel={email ?? activeScopeId}
        onCompleted={handleGlobalMergeFinished}
        onSkipped={handleGlobalMergeFinished}
        onClose={dismissGuestMerge}
      />
    </>
  );
}

export default function RootLayout(): ReactElement {
  const catalogRepository = getDefaultCatalogRepository();
  const libraryRepository = getPlatformLibraryRepository();
  const authRepository = getDefaultAuthRepository();
  const profileRepository = getDefaultProfileRepository();

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={appQueryClient}>
          <ThemeProvider>
            <CatalogRepositoryProvider repository={catalogRepository}>
              <LibraryRepositoryProvider repository={libraryRepository}>
                <AuthRepositoryProvider repository={authRepository}>
                  <ProfileRepositoryProvider repository={profileRepository}>
                    <RootNavigatorShell />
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
