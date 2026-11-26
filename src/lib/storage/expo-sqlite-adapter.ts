import type { SQLiteDatabase } from 'expo-sqlite';
import type { SqlValue, SqliteDriver, SqliteRunResult } from './sqlite-driver';

export class ExpoSqliteDriver implements SqliteDriver {
  private readonly database: SQLiteDatabase;

  constructor(database: SQLiteDatabase) {
    this.database = database;
  }

  static async open(databaseName = 'mangux.db'): Promise<ExpoSqliteDriver> {
    const expoSqlite = await import('expo-sqlite');
    const database = await expoSqlite.openDatabaseAsync(databaseName);
    await database.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    return new ExpoSqliteDriver(database);
  }

  async exec(sql: string): Promise<void> {
    await this.database.execAsync(sql);
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<SqliteRunResult> {
    const bindParams = Array.from(params);
    const result = await this.database.runAsync(sql, bindParams);
    return {
      changes: result.changes,
      lastInsertRowId: result.lastInsertRowId,
    };
  }

  async getFirst(sql: string, params: readonly SqlValue[] = []): Promise<unknown | null> {
    const bindParams = Array.from(params);
    return this.database.getFirstAsync<unknown>(sql, bindParams);
  }

  async getAll(sql: string, params: readonly SqlValue[] = []): Promise<readonly unknown[]> {
    const bindParams = Array.from(params);
    return this.database.getAllAsync<unknown>(sql, bindParams);
  }

  async withTransaction<T>(task: () => Promise<T>): Promise<T> {
    const settled: Array<{ readonly value: T }> = [];
    await this.database.withTransactionAsync(async () => {
      const value = await task();
      settled.push({ value });
    });
    const first = settled[0];
    if (first === undefined) {
      throw new Error('Transaction ended without returning a value');
    }
    return first.value;
  }

  async close(): Promise<void> {
    await this.database.closeAsync();
  }
}
