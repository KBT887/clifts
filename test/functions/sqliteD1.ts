/// <reference types="node" />
// Real SQLite-backed D1Database adapter using Node 24's built-in `node:sqlite` (DatabaseSync).
// Enforces PRAGMA foreign_keys = ON and runs db.batch() inside a serialized BEGIN IMMEDIATE transaction.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { D1Database, D1PreparedStatement, D1Result } from '../../functions/lib/d1Types.ts'

const MIGRATION_PATH = fileURLToPath(new URL('../../migrations/0001_m6_init.sql', import.meta.url))
let cachedMigrationSql: string | null = null

export function readM6MigrationSql(): string {
  if (cachedMigrationSql === null) cachedMigrationSql = readFileSync(MIGRATION_PATH, 'utf8')
  return cachedMigrationSql
}

function toSqlParam(v: unknown): SQLInputValue {
  if (v === null || v === undefined) return null
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v
  if (v instanceof Uint8Array) return v
  if (typeof v === 'boolean') return v ? 1 : 0
  throw new TypeError(`Unsupported SQL parameter type: ${typeof v}`)
}

class SqlitePreparedStatement implements D1PreparedStatement {
  readonly sql: string
  readonly params: SQLInputValue[]
  private readonly rawDb: DatabaseSync

  constructor(rawDb: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.rawDb = rawDb
    this.sql = sql
    this.params = params
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new SqlitePreparedStatement(this.rawDb, this.sql, values.map(toSqlParam))
  }

  executeSync<T = Record<string, unknown>>(): D1Result<T> {
    const stmt = this.rawDb.prepare(this.sql)
    const trimmed = this.sql.trimStart().toUpperCase()
    const isSelect = trimmed.startsWith('SELECT') || trimmed.startsWith('WITH') || trimmed.startsWith('PRAGMA')
    if (isSelect) {
      const rows = stmt.all(...this.params) as T[]
      return { results: rows, success: true, meta: { changes: 0, rows_read: rows.length } }
    }
    const res = stmt.run(...this.params)
    return {
      results: [],
      success: true,
      meta: {
        changes: Number(res.changes ?? 0),
        last_row_id: Number(res.lastInsertRowid ?? 0),
      },
    }
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const res = this.executeSync<Record<string, unknown>>()
    const row = res.results[0]
    if (!row) return null
    if (colName !== undefined) return (row[colName] as T) ?? null
    return row as T
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.executeSync<T>()
  }

  async run(): Promise<D1Result> {
    return this.executeSync()
  }
}

export interface SqliteD1Handle {
  d1: D1Database
  raw: DatabaseSync
  close: () => void
}

/** Creates an isolated in-memory SQLite database with PRAGMA foreign_keys = ON and 0001_m6_init.sql applied. */
export function createSqliteD1(): SqliteD1Handle {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = ON;')
  raw.exec(readM6MigrationSql())

  const d1: D1Database = {
    prepare(query: string): D1PreparedStatement {
      return new SqlitePreparedStatement(raw, query)
    },
    async batch<T = Record<string, unknown>>(statements: readonly D1PreparedStatement[]): Promise<D1Result<T>[]> {
      raw.exec('BEGIN IMMEDIATE;')
      try {
        const out: D1Result<T>[] = []
        for (const stmt of statements) {
          if (!(stmt instanceof SqlitePreparedStatement)) {
            throw new TypeError('Foreign statement passed to SqliteD1 batch.')
          }
          out.push(stmt.executeSync<T>())
        }
        raw.exec('COMMIT;')
        return out
      } catch (err) {
        try {
          raw.exec('ROLLBACK;')
        } catch {
          // Already rolled back by SQLite constraint abort.
        }
        throw err
      }
    },
    async exec(query: string) {
      raw.exec(query)
      return { count: 1, duration: 0 }
    },
  }

  return {
    d1,
    raw,
    close: () => raw.close(),
  }
}
