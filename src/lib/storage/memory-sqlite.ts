import { z } from 'zod';
import type { SqlValue, SqliteDriver, SqliteRunResult } from './sqlite-driver';

const sqlValueSchema: z.ZodType<SqlValue> = z.union([z.string(), z.number(), z.null()]);

const columnDefSchema = z.object({
  name: z.string().min(1),
  notNull: z.boolean(),
  primaryKey: z.boolean(),
  autoIncrement: z.boolean(),
  unique: z.boolean(),
});

type ColumnDef = z.infer<typeof columnDefSchema>;

const tableSchema = z.object({
  name: z.string().min(1),
  columns: z.array(columnDefSchema),
  uniqueConstraints: z.array(z.array(z.string().min(1))),
  nextRowId: z.number().int().positive(),
  rows: z.array(z.record(z.string(), sqlValueSchema)),
});

type MemoryTable = z.infer<typeof tableSchema>;
type MemoryRow = Record<string, SqlValue>;

const databaseSnapshotSchema = z.object({
  tables: z.record(z.string(), tableSchema),
});

function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === undefined) {
      continue;
    }
    if (ch === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }
    if (ch === ';' && !inSingleQuote && !inDoubleQuote) {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }
    current += ch;
  }

  const remainder = current.trim();
  if (remainder.length > 0) {
    statements.push(remainder);
  }
  return statements;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingleQuote = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === undefined) {
      continue;
    }
    if (ch === "'") {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (!inSingleQuote) {
      if (ch === '(') {
        depth += 1;
      } else if (ch === ')') {
        depth -= 1;
      } else if (ch === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail.length > 0) {
    parts.push(tail);
  }
  return parts;
}

function stripIdentifierQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseLiteral(token: string): { readonly ok: true; readonly value: SqlValue } | { readonly ok: false } {
  const trimmed = token.trim();
  if (trimmed.toUpperCase() === 'NULL') {
    return { ok: true, value: null };
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return { ok: true, value: trimmed.slice(1, -1).replace(/''/g, "'") };
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: true, value: Number(trimmed) };
  }
  return { ok: false };
}

interface ParamCursor {
  index: number;
  readonly params: readonly SqlValue[];
}

function nextParam(cursor: ParamCursor): SqlValue {
  if (cursor.index >= cursor.params.length) {
    throw new Error('SQLITE_RANGE: Missing SQL bind parameter');
  }
  const value = cursor.params[cursor.index];
  cursor.index += 1;
  return value === undefined ? null : value;
}

function splitWhereByKeyword(clause: string, keyword: 'AND' | 'OR'): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingleQuote = false;
  const upper = clause.toUpperCase();
  const keyLen = keyword.length;

  for (let i = 0; i < clause.length; i += 1) {
    const ch = clause[i];
    if (ch === undefined) {
      continue;
    }
    if (ch === "'") {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (!inSingleQuote) {
      if (ch === '(') {
        depth += 1;
      } else if (ch === ')') {
        depth -= 1;
      } else if (depth === 0 && upper.slice(i, i + keyLen) === keyword) {
        const before = i === 0 ? ' ' : clause[i - 1] ?? ' ';
        const after = i + keyLen >= clause.length ? ' ' : clause[i + keyLen] ?? ' ';
        if (/\s|\)/.test(before) && /\s|\(/.test(after)) {
          parts.push(current.trim());
          current = '';
          i += keyLen - 1;
          continue;
        }
      }
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail.length > 0) {
    parts.push(tail);
  }
  return parts;
}

function unwrapOuterParens(expr: string): string {
  let current = expr.trim();
  while (current.startsWith('(') && current.endsWith(')')) {
    let depth = 0;
    let wrapsEntire = true;
    for (let i = 0; i < current.length; i += 1) {
      const ch = current[i];
      if (ch === '(') {
        depth += 1;
      } else if (ch === ')') {
        depth -= 1;
        if (depth === 0 && i < current.length - 1) {
          wrapsEntire = false;
          break;
        }
      }
    }
    if (!wrapsEntire) {
      break;
    }
    current = current.slice(1, -1).trim();
  }
  return current;
}

type WherePredicate = (row: MemoryRow) => boolean;

function resolveWhereLhs(rawLhs: string): ((row: MemoryRow) => SqlValue) | null {
  const trimmed = rawLhs.trim();
  const lowerMatch = /^LOWER\s*\(\s*([a-zA-Z_][a-zA-Z0-9_"]*)\s*\)$/i.exec(trimmed);
  if (lowerMatch !== null && lowerMatch[1] !== undefined) {
    const col = stripIdentifierQuotes(lowerMatch[1]);
    return (row: MemoryRow): SqlValue => {
      const value = row[col] ?? null;
      return typeof value === 'string' ? value.toLowerCase() : value;
    };
  }
  const colMatch = /^([a-zA-Z_][a-zA-Z0-9_"]*)$/.exec(trimmed);
  if (colMatch !== null && colMatch[1] !== undefined) {
    const col = stripIdentifierQuotes(colMatch[1]);
    return (row: MemoryRow): SqlValue => row[col] ?? null;
  }
  return null;
}

function resolveWhereOperand(rawRhs: string, cursor: ParamCursor): SqlValue {
  const trimmed = rawRhs.trim();
  if (trimmed === '?') {
    return nextParam(cursor);
  }
  const lowerMatch = /^LOWER\s*\(\s*(\?|'(?:''|[^'])*')\s*\)$/i.exec(trimmed);
  if (lowerMatch !== null && lowerMatch[1] !== undefined) {
    const inner = lowerMatch[1].trim();
    const resolved = inner === '?' ? nextParam(cursor) : parseLiteralOrThrow(inner);
    return typeof resolved === 'string' ? resolved.toLowerCase() : resolved;
  }
  return parseLiteralOrThrow(trimmed);
}

function parseLiteralOrThrow(token: string): SqlValue {
  const literal = parseLiteral(token);
  if (!literal.ok) {
    throw new Error(`Unsupported WHERE operand: ${token}`);
  }
  return literal.value;
}

function likePatternToRegExp(pattern: string, escapeChar?: string): RegExp {
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === undefined) {
      continue;
    }
    if (escapeChar !== undefined && ch === escapeChar && i + 1 < pattern.length) {
      const nextCh = pattern[i + 1];
      if (nextCh !== undefined) {
        regexStr += nextCh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        i += 1;
        continue;
      }
    }
    if (ch === '%') {
      regexStr += '.*';
    } else if (ch === '_') {
      regexStr += '.';
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, 'is');
}

function compileWhereClause(whereClause: string | undefined, cursor: ParamCursor): WherePredicate {
  if (whereClause === undefined || whereClause.trim().length === 0) {
    return () => true;
  }
  return compileWhereExpr(whereClause.trim(), cursor);
}

function compileWhereExpr(rawExpr: string, cursor: ParamCursor): WherePredicate {
  const expr = unwrapOuterParens(rawExpr);

  const orParts = splitWhereByKeyword(expr, 'OR');
  if (orParts.length > 1) {
    const compiled = orParts.map((part) => compileWhereExpr(part, cursor));
    return (row) => compiled.some((fn) => fn(row));
  }

  const andParts = splitWhereByKeyword(expr, 'AND');
  if (andParts.length > 1) {
    const compiled = andParts.map((part) => compileWhereExpr(part, cursor));
    return (row) => compiled.every((fn) => fn(row));
  }

  const isNullMatch = /^([a-zA-Z_][a-zA-Z0-9_"]*)\s+IS\s+NULL$/i.exec(expr);
  if (isNullMatch !== null) {
    const rawCol = isNullMatch[1];
    if (rawCol !== undefined) {
      const col = stripIdentifierQuotes(rawCol);
      return (row) => (row[col] ?? null) === null;
    }
  }

  const isNotNullMatch = /^([a-zA-Z_][a-zA-Z0-9_"]*)\s+IS\s+NOT\s+NULL$/i.exec(expr);
  if (isNotNullMatch !== null) {
    const rawCol = isNotNullMatch[1];
    if (rawCol !== undefined) {
      const col = stripIdentifierQuotes(rawCol);
      return (row) => (row[col] ?? null) !== null;
    }
  }

  const inMatch = /^([a-zA-Z_][a-zA-Z0-9_"]*)\s+(NOT\s+)?IN\s*\(([\s\S]*)\)$/i.exec(expr);
  if (inMatch !== null) {
    const rawCol = inMatch[1];
    const isNegated = inMatch[2] !== undefined;
    const listStr = inMatch[3];
    if (rawCol !== undefined && listStr !== undefined) {
      const col = stripIdentifierQuotes(rawCol);
      const trimmedList = listStr.trim();
      const items =
        trimmedList.length === 0
          ? []
          : splitTopLevelCommas(trimmedList).map((item) => {
              if (item === '?') {
                return nextParam(cursor);
              }
              const literal = parseLiteral(item);
              if (!literal.ok) {
                throw new Error(`Unsupported IN value: ${item}`);
              }
              return literal.value;
            });
      return (row) => {
        const value = row[col] ?? null;
        if (value === null) {
          return false;
        }
        if (isNegated) {
          if (items.some((candidate) => candidate === null)) {
            return false;
          }
          return !items.some((candidate) => candidate === value);
        }
        return items.some((candidate) => candidate === value);
      };
    }
  }

  const likeMatch =
    /^([a-zA-Z_][a-zA-Z0-9_"]*|LOWER\s*\(\s*[a-zA-Z_][a-zA-Z0-9_"]*\s*\))\s+(NOT\s+)?LIKE\s+(\?|'(?:''|[^'])*'|LOWER\s*\(\s*(?:\?|'(?:''|[^'])*')\s*\))(?:\s+ESCAPE\s+(\?|'(?:''|[^'])*'))?$/i.exec(
      expr,
    );
  if (likeMatch !== null) {
    const lhsRaw = likeMatch[1];
    const isNegated = likeMatch[2] !== undefined;
    const rhsRaw = likeMatch[3];
    const escapeRaw = likeMatch[4];
    if (lhsRaw !== undefined && rhsRaw !== undefined) {
      const lhsEval = resolveWhereLhs(lhsRaw);
      if (lhsEval !== null) {
        const target = resolveWhereOperand(rhsRaw, cursor);
        const escapeValue =
          escapeRaw !== undefined ? resolveWhereOperand(escapeRaw, cursor) : null;
        const escapeChar =
          typeof escapeValue === 'string' && escapeValue.length > 0
            ? escapeValue[0]
            : undefined;
        const regex =
          typeof target === 'string' ? likePatternToRegExp(target, escapeChar) : null;
        return (row) => {
          const lhs = lhsEval(row);
          if (lhs === null || regex === null) {
            return false;
          }
          const matched = regex.test(String(lhs));
          return isNegated ? !matched : matched;
        };
      }
    }
  }

  const compMatch =
    /^([a-zA-Z_][a-zA-Z0-9_"]*|LOWER\s*\(\s*[a-zA-Z_][a-zA-Z0-9_"]*\s*\))\s*(=|!=|<>|<=|>=|<|>)\s*(.+)$/i.exec(
      expr,
    );
  if (compMatch !== null) {
    const lhsRaw = compMatch[1];
    const op = compMatch[2];
    const rhsRaw = compMatch[3];
    if (lhsRaw !== undefined && op !== undefined && rhsRaw !== undefined) {
      const lhsEval = resolveWhereLhs(lhsRaw);
      if (lhsEval !== null) {
        const target = resolveWhereOperand(rhsRaw, cursor);

        return (row) => {
          const lhs = lhsEval(row);
          if (lhs === null || target === null) {
            return false;
          }
          switch (op) {
            case '=':
              return lhs === target;
            case '!=':
            case '<>':
              return lhs !== target;
            case '<':
              return lhs < target;
            case '<=':
              return lhs <= target;
            case '>':
              return lhs > target;
            case '>=':
              return lhs >= target;
            default:
              return false;
          }
        };
      }
    }
  }

  throw new Error(`Unsupported WHERE expression: ${expr}`);
}

interface OrderSpec {
  readonly evaluate: (row: MemoryRow) => SqlValue;
  readonly collateNocase: boolean;
  readonly dir: 1 | -1;
}

function parseOrderSpec(spec: string): OrderSpec {
  let rest = spec.trim();
  let dir: 1 | -1 = 1;
  const dirMatch = /\s+(ASC|DESC)$/i.exec(rest);
  if (dirMatch !== null && dirMatch[1] !== undefined) {
    dir = dirMatch[1].toUpperCase() === 'DESC' ? -1 : 1;
    rest = rest.slice(0, dirMatch.index).trim();
  }

  let collateNocase = false;
  const collateMatch = /\s+COLLATE\s+(NOCASE|BINARY)$/i.exec(rest);
  if (collateMatch !== null && collateMatch[1] !== undefined) {
    collateNocase = collateMatch[1].toUpperCase() === 'NOCASE';
    rest = rest.slice(0, collateMatch.index).trim();
  }

  const coalesceMatch = /^COALESCE\s*\(([\s\S]+)\)$/i.exec(rest);
  if (coalesceMatch !== null && coalesceMatch[1] !== undefined) {
    const argTokens = splitTopLevelCommas(coalesceMatch[1]);
    const argEvaluators = argTokens.map((token) => {
      const literal = parseLiteral(token);
      if (literal.ok) {
        return (): SqlValue => literal.value;
      }
      const colName = stripIdentifierQuotes(token);
      return (row: MemoryRow): SqlValue => row[colName] ?? null;
    });
    return {
      collateNocase,
      dir,
      evaluate: (row: MemoryRow): SqlValue => {
        for (const evalArg of argEvaluators) {
          const val = evalArg(row);
          if (val !== null) {
            return val;
          }
        }
        return null;
      },
    };
  }

  const lowerMatch = /^LOWER\s*\(\s*([a-zA-Z_][a-zA-Z0-9_"]*)\s*\)$/i.exec(rest);
  if (lowerMatch !== null && lowerMatch[1] !== undefined) {
    const colName = stripIdentifierQuotes(lowerMatch[1]);
    return {
      collateNocase,
      dir,
      evaluate: (row: MemoryRow): SqlValue => {
        const value = row[colName] ?? null;
        return typeof value === 'string' ? value.toLowerCase() : value;
      },
    };
  }

  const colName = stripIdentifierQuotes(rest);
  return {
    collateNocase,
    dir,
    evaluate: (row: MemoryRow): SqlValue => row[colName] ?? null,
  };
}

function compareSqlValues(left: SqlValue, right: SqlValue): number {
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return -1;
  }
  if (right === null) {
    return 1;
  }
  if (typeof left === 'number' && typeof right === 'number') {
    return left - right;
  }
  return String(left).localeCompare(String(right));
}

function cloneTable(table: MemoryTable): MemoryTable {
  return {
    name: table.name,
    columns: table.columns.map((col) => ({ ...col })),
    uniqueConstraints: table.uniqueConstraints.map((constraint) => [...constraint]),
    nextRowId: table.nextRowId,
    rows: table.rows.map((row) => ({ ...row })),
  };
}

function cloneTablesMap(tables: Map<string, MemoryTable>): Map<string, MemoryTable> {
  const copy = new Map<string, MemoryTable>();
  for (const [key, table] of tables.entries()) {
    copy.set(key, cloneTable(table));
  }
  return copy;
}

export class MemorySqliteDriver implements SqliteDriver {
  private tables: Map<string, MemoryTable>;
  private closed = false;
  private locked = false;
  private readonly pendingQueue: Array<() => void> = [];
  private legacyReentrantDepth = 0;

  constructor(initialTables?: Map<string, MemoryTable>) {
    this.tables = initialTables !== undefined ? cloneTablesMap(initialTables) : new Map();
  }

  static fromSnapshot(snapshotJson: string): MemorySqliteDriver {
    const raw: unknown = JSON.parse(snapshotJson);
    const parsed = databaseSnapshotSchema.parse(raw);
    const map = new Map<string, MemoryTable>();
    for (const [name, table] of Object.entries(parsed.tables)) {
      map.set(name, cloneTable(table));
    }
    return new MemorySqliteDriver(map);
  }

  serializeSnapshot(): string {
    this.assertOpen();
    const record: Record<string, MemoryTable> = {};
    const sortedNames = Array.from(this.tables.keys()).sort();
    for (const name of sortedNames) {
      const table = this.tables.get(name);
      if (table !== undefined) {
        record[name] = cloneTable(table);
      }
    }
    return JSON.stringify({ tables: record });
  }

  private async waitForTurn(): Promise<() => void> {
    await new Promise<void>((resolve) => {
      this.pendingQueue.push(resolve);
    });
    this.locked = true;
    return () => {
      this.releaseLock();
    };
  }

  private releaseLock(): void {
    const next = this.pendingQueue.shift();
    if (next !== undefined) {
      next();
    } else {
      this.locked = false;
    }
  }

  private rawExec(sql: string): void {
    this.assertOpen();
    const statements = splitStatements(sql);
    for (const statement of statements) {
      this.executeStatement(statement, []);
    }
  }

  private rawRun(sql: string, params: readonly SqlValue[] = []): SqliteRunResult {
    this.assertOpen();
    const trimmed = sql.trim().replace(/;$/, '');
    return this.executeStatement(trimmed, params);
  }

  private rawGetFirst(sql: string, params: readonly SqlValue[] = []): unknown | null {
    this.assertOpen();
    const rows = this.executeSelect(sql.trim().replace(/;$/, ''), params);
    const first = rows[0];
    return first === undefined ? null : first;
  }

  private rawGetAll(sql: string, params: readonly SqlValue[] = []): readonly unknown[] {
    this.assertOpen();
    return this.executeSelect(sql.trim().replace(/;$/, ''), params);
  }

  private createTransactionExecutor(): SqliteDriver {
    const tx: SqliteDriver = {
      exec: async (sql: string): Promise<void> => {
        this.rawExec(sql);
      },
      run: async (sql: string, params: readonly SqlValue[] = []): Promise<SqliteRunResult> => {
        return this.rawRun(sql, params);
      },
      getFirst: async (sql: string, params: readonly SqlValue[] = []): Promise<unknown | null> => {
        return this.rawGetFirst(sql, params);
      },
      getAll: async (
        sql: string,
        params: readonly SqlValue[] = [],
      ): Promise<readonly unknown[]> => {
        return this.rawGetAll(sql, params);
      },
      withTransaction: async <T>(subTask: (innerTx: SqliteDriver) => Promise<T>): Promise<T> => {
        this.assertOpen();
        const nestedBackup = cloneTablesMap(this.tables);
        try {
          return await subTask(tx);
        } catch (error) {
          this.tables = nestedBackup;
          throw error;
        }
      },
      close: async (): Promise<void> => {
        throw new Error('SQLITE_MISUSE: Cannot close database inside an active transaction');
      },
    };
    return tx;
  }

  async exec(sql: string): Promise<void> {
    if (this.legacyReentrantDepth > 0 || (!this.locked && this.pendingQueue.length === 0)) {
      this.rawExec(sql);
      return;
    }
    const release = await this.waitForTurn();
    try {
      this.rawExec(sql);
    } finally {
      release();
    }
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<SqliteRunResult> {
    if (this.legacyReentrantDepth > 0 || (!this.locked && this.pendingQueue.length === 0)) {
      return this.rawRun(sql, params);
    }
    const release = await this.waitForTurn();
    try {
      return this.rawRun(sql, params);
    } finally {
      release();
    }
  }

  async getFirst(sql: string, params: readonly SqlValue[] = []): Promise<unknown | null> {
    if (this.legacyReentrantDepth > 0 || (!this.locked && this.pendingQueue.length === 0)) {
      return this.rawGetFirst(sql, params);
    }
    const release = await this.waitForTurn();
    try {
      return this.rawGetFirst(sql, params);
    } finally {
      release();
    }
  }

  async getAll(sql: string, params: readonly SqlValue[] = []): Promise<readonly unknown[]> {
    if (this.legacyReentrantDepth > 0 || (!this.locked && this.pendingQueue.length === 0)) {
      return this.rawGetAll(sql, params);
    }
    const release = await this.waitForTurn();
    try {
      return this.rawGetAll(sql, params);
    } finally {
      release();
    }
  }

  async withTransaction<T>(task: (tx: SqliteDriver) => Promise<T>): Promise<T> {
    const isLegacyReentrant = task.length === 0;
    if (this.locked || this.pendingQueue.length > 0) {
      await this.waitForTurn();
    } else {
      this.locked = true;
    }
    try {
      this.assertOpen();
      const backup = cloneTablesMap(this.tables);
      const tx = this.createTransactionExecutor();
      if (isLegacyReentrant) {
        this.legacyReentrantDepth += 1;
      }
      try {
        return await task(tx);
      } catch (error) {
        this.tables = backup;
        throw error;
      } finally {
        if (isLegacyReentrant) {
          this.legacyReentrantDepth -= 1;
        }
      }
    } finally {
      this.releaseLock();
    }
  }

  async close(): Promise<void> {
    if (this.legacyReentrantDepth > 0 || (!this.locked && this.pendingQueue.length === 0)) {
      this.closed = true;
      return;
    }
    const release = await this.waitForTurn();
    try {
      this.closed = true;
    } finally {
      release();
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('SQLITE_MISUSE: Database connection is closed');
    }
  }

  private getTableOrThrow(tableName: string): MemoryTable {
    const normalized = stripIdentifierQuotes(tableName);
    const table = this.tables.get(normalized);
    if (table === undefined) {
      throw new Error(`SQLITE_ERROR: no such table: ${normalized}`);
    }
    return table;
  }

  private executeStatement(statement: string, params: readonly SqlValue[]): SqliteRunResult {
    const upper = statement.trim().toUpperCase();
    if (upper.startsWith('PRAGMA ')) {
      return { changes: 0, lastInsertRowId: 0 };
    }
    if (upper.startsWith('CREATE TABLE')) {
      this.executeCreateTable(statement);
      return { changes: 0, lastInsertRowId: 0 };
    }
    if (upper.startsWith('ALTER TABLE')) {
      this.executeAlterTable(statement);
      return { changes: 0, lastInsertRowId: 0 };
    }
    if (upper.startsWith('CREATE INDEX') || upper.startsWith('CREATE UNIQUE INDEX')) {
      this.executeCreateIndex(statement);
      return { changes: 0, lastInsertRowId: 0 };
    }
    if (upper.startsWith('INSERT')) {
      return this.executeInsert(statement, params);
    }
    if (upper.startsWith('UPDATE')) {
      return this.executeUpdate(statement, params);
    }
    if (upper.startsWith('DELETE')) {
      return this.executeDelete(statement, params);
    }
    throw new Error(`Unsupported SQL statement: ${statement}`);
  }

  private executeCreateTable(statement: string): void {
    const match = /^CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_"]*)\s*\(([\s\S]+)\)$/i.exec(
      statement.trim(),
    );
    if (match === null) {
      throw new Error(`Invalid CREATE TABLE syntax: ${statement}`);
    }
    const ifNotExists = match[1] !== undefined;
    const rawName = match[2];
    const body = match[3];
    if (rawName === undefined || body === undefined) {
      throw new Error(`Invalid CREATE TABLE syntax: ${statement}`);
    }
    const tableName = stripIdentifierQuotes(rawName);
    if (this.tables.has(tableName)) {
      if (ifNotExists) {
        return;
      }
      throw new Error(`SQLITE_ERROR: table ${tableName} already exists`);
    }

    const parts = splitTopLevelCommas(body);
    const columns: ColumnDef[] = [];
    const uniqueConstraints: string[][] = [];

    for (const part of parts) {
      const uniqueMatch = /^UNIQUE\s*\(([^)]+)\)$/i.exec(part);
      if (uniqueMatch !== null) {
        const colsRaw = uniqueMatch[1];
        if (colsRaw !== undefined) {
          uniqueConstraints.push(
            splitTopLevelCommas(colsRaw).map((col) => stripIdentifierQuotes(col)),
          );
        }
        continue;
      }
      const pkMatch = /^PRIMARY\s+KEY\s*\(([^)]+)\)$/i.exec(part);
      if (pkMatch !== null) {
        const colsRaw = pkMatch[1];
        if (colsRaw !== undefined) {
          uniqueConstraints.push(
            splitTopLevelCommas(colsRaw).map((col) => stripIdentifierQuotes(col)),
          );
        }
        continue;
      }

      const tokens = part.trim().split(/\s+/);
      const colNameRaw = tokens[0];
      if (colNameRaw === undefined) {
        continue;
      }
      const colName = stripIdentifierQuotes(colNameRaw);
      const upperPart = part.toUpperCase();
      const primaryKey = upperPart.includes('PRIMARY KEY');
      const autoIncrement = upperPart.includes('AUTOINCREMENT');
      const notNull = upperPart.includes('NOT NULL') || primaryKey;
      const unique = upperPart.includes('UNIQUE') || primaryKey;

      columns.push({
        name: colName,
        notNull,
        primaryKey,
        autoIncrement,
        unique,
      });

      if (unique) {
        uniqueConstraints.push([colName]);
      }
    }

    this.tables.set(tableName, {
      name: tableName,
      columns,
      uniqueConstraints,
      nextRowId: 1,
      rows: [],
    });
  }

  private executeAlterTable(statement: string): void {
    const match =
      /^ALTER\s+TABLE\s+([a-zA-Z_][a-zA-Z0-9_"]*)\s+ADD\s+(?:COLUMN\s+)?([\s\S]+)$/i.exec(
        statement.trim(),
      );
    if (match === null) {
      throw new Error(`Invalid ALTER TABLE syntax: ${statement}`);
    }
    const rawTable = match[1];
    const colDefRaw = match[2];
    if (rawTable === undefined || colDefRaw === undefined) {
      throw new Error(`Invalid ALTER TABLE syntax: ${statement}`);
    }
    const table = this.getTableOrThrow(rawTable);
    const tokens = colDefRaw.trim().split(/\s+/);
    const colNameRaw = tokens[0];
    if (colNameRaw === undefined) {
      throw new Error(`Invalid ALTER TABLE column definition: ${statement}`);
    }
    const colName = stripIdentifierQuotes(colNameRaw);
    const defaultMatch = /\bDEFAULT\s+('(?:''|[^'])*'|-?\d+(?:\.\d+)?|NULL)\b/i.exec(colDefRaw);
    let defaultValue: SqlValue = null;
    if (defaultMatch !== null && defaultMatch[1] !== undefined) {
      const parsedDefault = parseLiteral(defaultMatch[1]);
      if (parsedDefault.ok) {
        defaultValue = parsedDefault.value;
      }
    }

    const existingCol = table.columns.find((col) => col.name === colName);
    if (existingCol !== undefined) {
      for (const row of table.rows) {
        if (row[colName] === undefined) {
          row[colName] = defaultValue;
        }
      }
      return;
    }

    const upperDef = colDefRaw.toUpperCase();
    const primaryKey = upperDef.includes('PRIMARY KEY');
    const autoIncrement = upperDef.includes('AUTOINCREMENT');
    const notNull = upperDef.includes('NOT NULL') || primaryKey;
    const unique = upperDef.includes('UNIQUE') || primaryKey;

    table.columns.push({
      name: colName,
      notNull,
      primaryKey,
      autoIncrement,
      unique,
    });
    if (unique) {
      table.uniqueConstraints.push([colName]);
    }

    for (const row of table.rows) {
      if (row[colName] === undefined) {
        row[colName] = defaultValue;
      }
    }
  }

  private executeCreateIndex(statement: string): void {
    const match =
      /^CREATE\s+(UNIQUE\s+)?INDEX\s+(IF\s+NOT\s+EXISTS\s+)?([a-zA-Z_][a-zA-Z0-9_"]*)\s+ON\s+([a-zA-Z_][a-zA-Z0-9_"]*)\s*\(([^)]+)\)$/i.exec(
        statement.trim(),
      );
    if (match === null) {
      throw new Error(`Invalid CREATE INDEX syntax: ${statement}`);
    }
    const isUnique = match[1] !== undefined;
    const rawTable = match[4];
    const colsRaw = match[5];
    if (rawTable === undefined || colsRaw === undefined) {
      throw new Error(`Invalid CREATE INDEX syntax: ${statement}`);
    }
    const table = this.getTableOrThrow(rawTable);
    if (isUnique) {
      const cols = splitTopLevelCommas(colsRaw).map((col) => stripIdentifierQuotes(col));
      const key = cols.join(',');
      const alreadyExists = table.uniqueConstraints.some((c) => c.join(',') === key);
      if (!alreadyExists) {
        table.uniqueConstraints.push(cols);
      }
    }
  }

  private findConflictingRowIndexes(
    table: MemoryTable,
    candidate: MemoryRow,
    ignoreIndex: number | null,
    targetConstraintCols?: readonly string[],
  ): { readonly indexes: number[]; readonly constraint: string } {
    const constraintsToCheck =
      targetConstraintCols !== undefined ? [targetConstraintCols] : table.uniqueConstraints;
    const conflictSet = new Set<number>();
    let firstConstraint = '';

    for (const constraint of constraintsToCheck) {
      const hasNull = constraint.some((col) => (candidate[col] ?? null) === null);
      if (hasNull) {
        continue;
      }
      for (let idx = 0; idx < table.rows.length; idx += 1) {
        if (idx === ignoreIndex) {
          continue;
        }
        const existing = table.rows[idx];
        if (existing === undefined) {
          continue;
        }
        const matches = constraint.every((col) => (existing[col] ?? null) === (candidate[col] ?? null));
        if (matches) {
          conflictSet.add(idx);
          if (firstConstraint.length === 0) {
            firstConstraint = constraint.join(', ');
          }
        }
      }
    }

    return {
      indexes: Array.from(conflictSet).sort((a, b) => b - a),
      constraint: firstConstraint,
    };
  }

  private assertNotNull(table: MemoryTable, row: MemoryRow): void {
    for (const column of table.columns) {
      if (column.notNull && (row[column.name] ?? null) === null) {
        throw new Error(`SQLITE_CONSTRAINT: NOT NULL constraint failed: ${table.name}.${column.name}`);
      }
    }
  }

  private executeInsert(statement: string, params: readonly SqlValue[]): SqliteRunResult {
    const match =
      /^INSERT\s+(OR\s+REPLACE\s+|OR\s+IGNORE\s+)?INTO\s+([a-zA-Z_][a-zA-Z0-9_"]*)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)(?:\s+ON\s+CONFLICT\s*\(([^)]+)\)\s+DO\s+(NOTHING|UPDATE\s+SET\s+[\s\S]+))?$/i.exec(
        statement.trim(),
      );
    if (match === null) {
      throw new Error(`Invalid INSERT syntax: ${statement}`);
    }

    const modeRaw = (match[1] ?? '').trim().toUpperCase();
    const rawTable = match[2];
    const colsRaw = match[3];
    const valuesRaw = match[4];
    const conflictColsRaw = match[5];
    const conflictActionRaw = match[6];

    if (rawTable === undefined || colsRaw === undefined || valuesRaw === undefined) {
      throw new Error(`Invalid INSERT syntax: ${statement}`);
    }

    const table = this.getTableOrThrow(rawTable);
    const colNames = splitTopLevelCommas(colsRaw).map((col) => stripIdentifierQuotes(col));
    const valueTokens = splitTopLevelCommas(valuesRaw);

    if (colNames.length !== valueTokens.length) {
      throw new Error('SQLITE_ERROR: INSERT column count does not match value count');
    }

    const cursor: ParamCursor = { index: 0, params };
    const newRow: MemoryRow = {};

    for (const col of table.columns) {
      newRow[col.name] = null;
    }

    for (let i = 0; i < colNames.length; i += 1) {
      const colName = colNames[i];
      const token = valueTokens[i];
      if (colName === undefined || token === undefined) {
        continue;
      }
      if (token === '?') {
        newRow[colName] = nextParam(cursor);
      } else {
        const literal = parseLiteral(token);
        if (!literal.ok) {
          throw new Error(`Unsupported INSERT value: ${token}`);
        }
        newRow[colName] = literal.value;
      }
    }

    let assignedRowId = table.nextRowId;
    const autoIncCol = table.columns.find((col) => col.autoIncrement);
    if (autoIncCol !== undefined && (newRow[autoIncCol.name] ?? null) === null) {
      newRow[autoIncCol.name] = assignedRowId;
      table.nextRowId += 1;
    } else if (autoIncCol !== undefined && typeof newRow[autoIncCol.name] === 'number') {
      const explicitVal = newRow[autoIncCol.name];
      if (typeof explicitVal === 'number') {
        assignedRowId = explicitVal;
        if (explicitVal >= table.nextRowId) {
          table.nextRowId = explicitVal + 1;
        }
      }
    } else {
      table.nextRowId += 1;
    }

    this.assertNotNull(table, newRow);

    const conflictCols =
      conflictColsRaw !== undefined
        ? splitTopLevelCommas(conflictColsRaw).map((col) => stripIdentifierQuotes(col))
        : undefined;

    const conflicts = this.findConflictingRowIndexes(table, newRow, null, conflictCols);

    if (conflicts.indexes.length > 0) {
      if (modeRaw === 'OR IGNORE') {
        return { changes: 0, lastInsertRowId: 0 };
      }
      if (conflictActionRaw !== undefined) {
        const upperAction = conflictActionRaw.trim().toUpperCase();
        if (upperAction === 'NOTHING') {
          return { changes: 0, lastInsertRowId: 0 };
        }
        const setClause = conflictActionRaw.trim().replace(/^UPDATE\s+SET\s+/i, '');
        const targetIndex = conflicts.indexes[0];
        if (targetIndex === undefined) {
          return { changes: 0, lastInsertRowId: 0 };
        }
        const existingRow = table.rows[targetIndex];
        if (existingRow === undefined) {
          return { changes: 0, lastInsertRowId: 0 };
        }
        const updatedRow: MemoryRow = { ...existingRow };
        const assignments = splitTopLevelCommas(setClause);
        for (const assignment of assignments) {
          const eqIdx = assignment.indexOf('=');
          if (eqIdx < 0) {
            throw new Error(`Invalid ON CONFLICT assignment: ${assignment}`);
          }
          const col = stripIdentifierQuotes(assignment.slice(0, eqIdx));
          const rhs = assignment.slice(eqIdx + 1).trim();
          const excludedMatch = /^excluded\.([a-zA-Z_][a-zA-Z0-9_]*)$/i.exec(rhs);
          if (excludedMatch !== null && excludedMatch[1] !== undefined) {
            updatedRow[col] = newRow[excludedMatch[1]] ?? null;
          } else if (rhs === '?') {
            updatedRow[col] = nextParam(cursor);
          } else {
            const literal = parseLiteral(rhs);
            if (!literal.ok) {
              throw new Error(`Unsupported ON CONFLICT expression: ${rhs}`);
            }
            updatedRow[col] = literal.value;
          }
        }
        this.assertNotNull(table, updatedRow);
        const postConflicts = this.findConflictingRowIndexes(table, updatedRow, targetIndex);
        if (postConflicts.indexes.length > 0) {
          throw new Error(
            `SQLITE_CONSTRAINT: UNIQUE constraint failed: ${table.name}(${postConflicts.constraint})`,
          );
        }
        table.rows[targetIndex] = updatedRow;
        return { changes: 1, lastInsertRowId: assignedRowId };
      }
      if (modeRaw === 'OR REPLACE') {
        for (const idx of conflicts.indexes) {
          table.rows.splice(idx, 1);
        }
        table.rows.push(newRow);
        return { changes: 1, lastInsertRowId: assignedRowId };
      }
      throw new Error(
        `SQLITE_CONSTRAINT: UNIQUE constraint failed: ${table.name}(${conflicts.constraint})`,
      );
    }

    const allConflicts = this.findConflictingRowIndexes(table, newRow, null);
    if (allConflicts.indexes.length > 0) {
      if (modeRaw === 'OR REPLACE') {
        for (const idx of allConflicts.indexes) {
          table.rows.splice(idx, 1);
        }
      } else if (modeRaw === 'OR IGNORE') {
        return { changes: 0, lastInsertRowId: 0 };
      } else {
        throw new Error(
          `SQLITE_CONSTRAINT: UNIQUE constraint failed: ${table.name}(${allConflicts.constraint})`,
        );
      }
    }

    table.rows.push(newRow);
    return { changes: 1, lastInsertRowId: assignedRowId };
  }

  private executeUpdate(statement: string, params: readonly SqlValue[]): SqliteRunResult {
    const match = /^UPDATE\s+([a-zA-Z_][a-zA-Z0-9_"]*)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(
      statement.trim(),
    );
    if (match === null) {
      throw new Error(`Invalid UPDATE syntax: ${statement}`);
    }
    const rawTable = match[1];
    const setClause = match[2];
    const whereClause = match[3];
    if (rawTable === undefined || setClause === undefined) {
      throw new Error(`Invalid UPDATE syntax: ${statement}`);
    }

    const table = this.getTableOrThrow(rawTable);
    const cursor: ParamCursor = { index: 0, params };

    const assignments = splitTopLevelCommas(setClause).map((part) => {
      const eqIdx = part.indexOf('=');
      if (eqIdx < 0) {
        throw new Error(`Invalid SET assignment: ${part}`);
      }
      const col = stripIdentifierQuotes(part.slice(0, eqIdx));
      const rhs = part.slice(eqIdx + 1).trim();

      if (rhs === '?') {
        const value = nextParam(cursor);
        return { col, evaluate: () => value };
      }

      const addMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*\+\s*(\?|\d+)$/.exec(rhs);
      if (addMatch !== null && addMatch[1] !== undefined && addMatch[2] !== undefined) {
        const refCol = addMatch[1];
        const deltaRaw = addMatch[2];
        const delta = deltaRaw === '?' ? Number(nextParam(cursor) ?? 0) : Number(deltaRaw);
        return {
          col,
          evaluate: (row: MemoryRow): SqlValue => {
            const current = row[refCol];
            return (typeof current === 'number' ? current : 0) + delta;
          },
        };
      }

      const literal = parseLiteral(rhs);
      if (literal.ok) {
        return { col, evaluate: () => literal.value };
      }

      const colRefMatch = /^([a-zA-Z_][a-zA-Z0-9_"]*)$/.exec(rhs);
      if (colRefMatch !== null && colRefMatch[1] !== undefined) {
        const refCol = stripIdentifierQuotes(colRefMatch[1]);
        if (table.columns.some((tableCol) => tableCol.name === refCol)) {
          return {
            col,
            evaluate: (row: MemoryRow): SqlValue => row[refCol] ?? null,
          };
        }
      }

      throw new Error(`Unsupported SET expression: ${rhs}`);
    });

    const predicate = compileWhereClause(whereClause, cursor);

    let changes = 0;
    for (let idx = 0; idx < table.rows.length; idx += 1) {
      const row = table.rows[idx];
      if (row === undefined || !predicate(row)) {
        continue;
      }
      const nextRow: MemoryRow = { ...row };
      for (const assignment of assignments) {
        nextRow[assignment.col] = assignment.evaluate(row);
      }
      this.assertNotNull(table, nextRow);
      const conflicts = this.findConflictingRowIndexes(table, nextRow, idx);
      if (conflicts.indexes.length > 0) {
        throw new Error(
          `SQLITE_CONSTRAINT: UNIQUE constraint failed: ${table.name}(${conflicts.constraint})`,
        );
      }
      table.rows[idx] = nextRow;
      changes += 1;
    }

    return { changes, lastInsertRowId: 0 };
  }

  private executeDelete(statement: string, params: readonly SqlValue[]): SqliteRunResult {
    const match = /^DELETE\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_"]*)(?:\s+WHERE\s+([\s\S]+))?$/i.exec(
      statement.trim(),
    );
    if (match === null) {
      throw new Error(`Invalid DELETE syntax: ${statement}`);
    }
    const rawTable = match[1];
    const whereClause = match[2];
    if (rawTable === undefined) {
      throw new Error(`Invalid DELETE syntax: ${statement}`);
    }

    const table = this.getTableOrThrow(rawTable);
    const cursor: ParamCursor = { index: 0, params };
    const predicate = compileWhereClause(whereClause, cursor);

    const beforeCount = table.rows.length;
    table.rows = table.rows.filter((row) => !predicate(row));
    return { changes: beforeCount - table.rows.length, lastInsertRowId: 0 };
  }

  private executeSelect(statement: string, params: readonly SqlValue[]): MemoryRow[] {
    const match =
      /^SELECT\s+([\s\S]+?)\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_"]*)(?:\s+WHERE\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([\s\S]+?))?(?:\s+LIMIT\s+(-?\d+|\?)(?:\s+OFFSET\s+(\d+|\?))?)?$/i.exec(
        statement.trim(),
      );
    if (match === null) {
      throw new Error(`Invalid SELECT syntax: ${statement}`);
    }

    const selectColsRaw = match[1];
    const rawTable = match[2];
    const whereClause = match[3];
    const orderByClause = match[4];
    const limitRaw = match[5];
    const offsetRaw = match[6];

    if (selectColsRaw === undefined || rawTable === undefined) {
      throw new Error(`Invalid SELECT syntax: ${statement}`);
    }

    const table = this.getTableOrThrow(rawTable);
    const cursor: ParamCursor = { index: 0, params };
    const predicate = compileWhereClause(whereClause, cursor);

    let matched = table.rows.filter((row) => predicate(row)).map((row) => ({ ...row }));

    if (orderByClause !== undefined && orderByClause.trim().length > 0) {
      const orderSpecs = splitTopLevelCommas(orderByClause).map((spec) => parseOrderSpec(spec));
      matched.sort((left, right) => {
        for (const spec of orderSpecs) {
          const leftRaw = spec.evaluate(left);
          const rightRaw = spec.evaluate(right);
          const leftVal =
            spec.collateNocase && typeof leftRaw === 'string'
              ? leftRaw.toLowerCase()
              : leftRaw;
          const rightVal =
            spec.collateNocase && typeof rightRaw === 'string'
              ? rightRaw.toLowerCase()
              : rightRaw;
          const cmp = compareSqlValues(leftVal, rightVal);
          if (cmp !== 0) {
            return cmp * spec.dir;
          }
        }
        return 0;
      });
    }

    if (limitRaw !== undefined) {
      const limit = limitRaw === '?' ? Number(nextParam(cursor) ?? 0) : Number(limitRaw);
      const offset =
        offsetRaw !== undefined
          ? offsetRaw === '?'
            ? Number(nextParam(cursor) ?? 0)
            : Number(offsetRaw)
          : 0;
      const safeOffset = Math.max(0, offset);
      if (limit < 0) {
        matched = matched.slice(safeOffset);
      } else {
        matched = matched.slice(safeOffset, safeOffset + Math.max(0, limit));
      }
    }

    const trimmedSelect = selectColsRaw.trim();
    const countMatch = /^COUNT\(\*\)(?:\s+AS\s+([a-zA-Z_][a-zA-Z0-9_]*))?$/i.exec(trimmedSelect);
    if (countMatch !== null) {
      const alias = countMatch[1] ?? 'count';
      return [{ [alias]: matched.length }];
    }

    if (trimmedSelect === '*') {
      return matched;
    }

    const projections = splitTopLevelCommas(trimmedSelect).map((expr) => {
      const aliasMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+AS\s+([a-zA-Z_][a-zA-Z0-9_]*))?$/i.exec(
        expr.trim(),
      );
      if (aliasMatch === null || aliasMatch[1] === undefined) {
        throw new Error(`Unsupported SELECT projection: ${expr}`);
      }
      return {
        source: aliasMatch[1],
        alias: aliasMatch[2] ?? aliasMatch[1],
      };
    });

    return matched.map((row) => {
      const projected: MemoryRow = {};
      for (const proj of projections) {
        projected[proj.alias] = row[proj.source] ?? null;
      }
      return projected;
    });
  }
}
