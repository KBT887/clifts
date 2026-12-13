// Minimal framework-free Cloudflare Workers D1 & KV surface types.
// Keeps functions/ free of Node-specific or heavy ambient type packages while matching the runtime D1 API 1:1.

export interface D1ResultMeta {
  changes?: number
  last_row_id?: number
  rows_read?: number
  rows_written?: number
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[]
  success: boolean
  meta: D1ResultMeta
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = Record<string, unknown>>(statements: readonly D1PreparedStatement[]): Promise<D1Result<T>[]>
  exec?(query: string): Promise<{ count: number; duration: number }>
}

export interface KVNamespaceLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}
