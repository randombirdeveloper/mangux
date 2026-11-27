import { reportError } from '@/lib/observability';
import { createAppError, type AppError } from '@/types';
import { ExpoSqliteDriver } from './expo-sqlite-adapter';
import type { SqlValue, SqliteDriver, SqliteRunResult } from './sqlite-driver';

export type StorageHealthStatus = 'idle' | 'ready' | 'error';

export interface StorageHealthState {
  readonly status: StorageHealthStatus;
  readonly error: AppError | null;
}

export class StorageInitializationError extends Error {
  readonly appError: AppError;

  constructor(cause?: unknown) {
    super('Failed to initialize SQLite storage', cause !== undefined ? { cause } : undefined);
    this.name = 'StorageInitializationError';
    this.appError = createAppError({
      kind: 'storage',
      messageKey: 'errors:storage',
      retryable: false,
    });
  }
}

export class DeferredNativeSqliteDriver implements SqliteDriver {
  private readonly databaseName: string;
  private readonly opener: (databaseName: string) => Promise<SqliteDriver>;
  private readonly healthListeners = new Set<(state: StorageHealthState) => void>();
  private driverPromise: Promise<SqliteDriver> | null = null;
  private healthState: StorageHealthState = { status: 'idle', error: null };

  constructor(
    databaseName: string,
    opener: (databaseName: string) => Promise<SqliteDriver> = (name) =>
      ExpoSqliteDriver.open(name),
  ) {
    this.databaseName = databaseName;
    this.opener = opener;
  }

  getHealthState(): StorageHealthState {
    return this.healthState;
  }

  subscribeHealth(listener: (state: StorageHealthState) => void): () => void {
    this.healthListeners.add(listener);
    return () => {
      this.healthListeners.delete(listener);
    };
  }

  async retryOpen(): Promise<void> {
    await this.resolveDriver();
  }

  private setHealthState(nextState: StorageHealthState): void {
    this.healthState = nextState;
    for (const listener of Array.from(this.healthListeners)) {
      listener(nextState);
    }
  }

  private resolveDriver(): Promise<SqliteDriver> {
    if (this.driverPromise === null) {
      const pendingOpen = this.opener(this.databaseName).then(
        (driver) => {
          this.setHealthState({ status: 'ready', error: null });
          return driver;
        },
        (error: unknown) => {
          this.driverPromise = null;
          const initError = new StorageInitializationError(error);
          this.setHealthState({ status: 'error', error: initError.appError });
          reportError('storage.open', error, { databaseName: this.databaseName });
          throw initError;
        },
      );
      this.driverPromise = pendingOpen;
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

  async withTransaction<T>(task: (tx: SqliteDriver) => Promise<T>): Promise<T> {
    const driver = await this.resolveDriver();
    return driver.withTransaction(task);
  }

  async close(): Promise<void> {
    if (this.driverPromise === null) {
      return;
    }
    const pending = this.driverPromise;
    this.driverPromise = null;
    try {
      const driver = await pending;
      await driver.close();
    } finally {
      this.setHealthState({ status: 'idle', error: null });
    }
  }
}
