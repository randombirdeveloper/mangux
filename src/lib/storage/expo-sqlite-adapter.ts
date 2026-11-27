import type { SQLiteDatabase } from 'expo-sqlite';
import type { SqlValue, SqliteDriver, SqliteRunResult } from './sqlite-driver';

export type ExpoSqliteDatabaseLike = Pick<
  SQLiteDatabase,
  | 'execAsync'
  | 'runAsync'
  | 'getFirstAsync'
  | 'getAllAsync'
  | 'withTransactionAsync'
  | 'closeAsync'
>;

export class ExpoSqliteDriver implements SqliteDriver {
  private readonly database: ExpoSqliteDatabaseLike;
  private locked = false;
  private readonly pendingQueue: Array<() => void> = [];
  private legacyReentrantDepth = 0;

  constructor(database: ExpoSqliteDatabaseLike) {
    this.database = database;
  }

  static async open(databaseName = 'mangux.db'): Promise<ExpoSqliteDriver> {
    const expoSqlite = await import('expo-sqlite');
    const database = await expoSqlite.openDatabaseAsync(databaseName);
    await database.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    return new ExpoSqliteDriver(database);
  }

  private async acquireTurn(): Promise<() => void> {
    if (this.locked || this.pendingQueue.length > 0) {
      await new Promise<void>((resolve) => {
        this.pendingQueue.push(resolve);
      });
    }
    this.locked = true;
    return () => {
      const next = this.pendingQueue.shift();
      if (next !== undefined) {
        next();
      } else {
        this.locked = false;
      }
    };
  }

  private createTransactionExecutor(): SqliteDriver {
    const tx: SqliteDriver = {
      exec: async (sql: string): Promise<void> => {
        await this.database.execAsync(sql);
      },
      run: async (sql: string, params: readonly SqlValue[] = []): Promise<SqliteRunResult> => {
        const bindParams = Array.from(params);
        const result = await this.database.runAsync(sql, bindParams);
        return {
          changes: result.changes,
          lastInsertRowId: result.lastInsertRowId,
        };
      },
      getFirst: async (sql: string, params: readonly SqlValue[] = []): Promise<unknown | null> => {
        const bindParams = Array.from(params);
        return this.database.getFirstAsync<unknown>(sql, bindParams);
      },
      getAll: async (
        sql: string,
        params: readonly SqlValue[] = [],
      ): Promise<readonly unknown[]> => {
        const bindParams = Array.from(params);
        return this.database.getAllAsync<unknown>(sql, bindParams);
      },
      withTransaction: async <T>(subTask: (innerTx: SqliteDriver) => Promise<T>): Promise<T> => {
        return subTask(tx);
      },
      close: async (): Promise<void> => {
        throw new Error('SQLITE_MISUSE: Cannot close database inside an active transaction');
      },
    };
    return tx;
  }

  async exec(sql: string): Promise<void> {
    if (this.legacyReentrantDepth > 0) {
      await this.database.execAsync(sql);
      return;
    }
    const release = await this.acquireTurn();
    try {
      await this.database.execAsync(sql);
    } finally {
      release();
    }
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<SqliteRunResult> {
    const bindParams = Array.from(params);
    if (this.legacyReentrantDepth > 0) {
      const result = await this.database.runAsync(sql, bindParams);
      return {
        changes: result.changes,
        lastInsertRowId: result.lastInsertRowId,
      };
    }
    const release = await this.acquireTurn();
    try {
      const result = await this.database.runAsync(sql, bindParams);
      return {
        changes: result.changes,
        lastInsertRowId: result.lastInsertRowId,
      };
    } finally {
      release();
    }
  }

  async getFirst(sql: string, params: readonly SqlValue[] = []): Promise<unknown | null> {
    const bindParams = Array.from(params);
    if (this.legacyReentrantDepth > 0) {
      return this.database.getFirstAsync<unknown>(sql, bindParams);
    }
    const release = await this.acquireTurn();
    try {
      return await this.database.getFirstAsync<unknown>(sql, bindParams);
    } finally {
      release();
    }
  }

  async getAll(sql: string, params: readonly SqlValue[] = []): Promise<readonly unknown[]> {
    const bindParams = Array.from(params);
    if (this.legacyReentrantDepth > 0) {
      return this.database.getAllAsync<unknown>(sql, bindParams);
    }
    const release = await this.acquireTurn();
    try {
      return await this.database.getAllAsync<unknown>(sql, bindParams);
    } finally {
      release();
    }
  }

  async withTransaction<T>(task: (tx: SqliteDriver) => Promise<T>): Promise<T> {
    const isLegacyReentrant = task.length === 0;
    const release = await this.acquireTurn();
    try {
      const tx = this.createTransactionExecutor();
      const settled: Array<{ readonly value: T }> = [];
      if (isLegacyReentrant) {
        this.legacyReentrantDepth += 1;
      }
      try {
        await this.database.withTransactionAsync(async () => {
          const value = await task(tx);
          settled.push({ value });
        });
      } finally {
        if (isLegacyReentrant) {
          this.legacyReentrantDepth -= 1;
        }
      }
      const first = settled[0];
      if (first === undefined) {
        throw new Error('Transaction ended without returning a value');
      }
      return first.value;
    } finally {
      release();
    }
  }

  async close(): Promise<void> {
    const release = await this.acquireTurn();
    try {
      await this.database.closeAsync();
    } finally {
      release();
    }
  }
}
