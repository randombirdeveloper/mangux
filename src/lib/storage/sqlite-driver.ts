export const CURRENT_SCHEMA_VERSION = 4;

export type SqlValue = string | number | null;

export interface SqliteRunResult {
  readonly changes: number;
  readonly lastInsertRowId: number;
}

export interface SqliteDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<SqliteRunResult>;
  getFirst(sql: string, params?: readonly SqlValue[]): Promise<unknown | null>;
  getAll(sql: string, params?: readonly SqlValue[]): Promise<readonly unknown[]>;
  withTransaction<T>(task: (tx: SqliteDriver) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
