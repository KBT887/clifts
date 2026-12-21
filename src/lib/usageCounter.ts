import { COUNT_URL } from '../config/links'
import { getNativePlatform, isNativeApp } from './native/bridge'

export const USAGE_COUNTER_KEY = 'clifts.usageCounter.v1'

const ALLOWED_WEB_HOSTS = new Set(['clifts.ghostaistudio.dev', 'staging.clifts.pages.dev'])

export type AppCounterPlatform = 'pwa' | 'browser' | 'ios' | 'android'

export interface UsageCounterState {
  installed?: boolean
  day?: string
  week?: string
  month?: string
}

export interface UtcCounterKeys {
  day: string
  week: string
  month: string
}

export interface ReportUsageOptions {
  now?: Date
  forceHost?: boolean
  endpoint?: string
  fetchImpl?: typeof fetch
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
  online?: boolean
  hostname?: string
  platform?: AppCounterPlatform
}

/** Pure UTC period keys matching `functions/api/count.ts` (ISO 8601 week, Monday start). */
export function utcCounterKeys(now: Date = new Date()): UtcCounterKeys {
  const day = now.toISOString().slice(0, 10)
  const month = day.slice(0, 7)
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const dow = target.getUTCDay() || 7
  target.setUTCDate(target.getUTCDate() + 4 - dow)
  const isoYear = target.getUTCFullYear()
  const yearStart = Date.UTC(isoYear, 0, 1)
  const weekNum = Math.ceil(((target.getTime() - yearStart) / 86_400_000 + 1) / 7)
  const week = `${isoYear}-W${String(weekNum).padStart(2, '0')}`
  return { day, week, month }
}

/** Classifies how the app is running without reading any device identifier. */
export function detectAppPlatform(): AppCounterPlatform {
  if (isNativeApp()) {
    const p = getNativePlatform()
    if (p === 'ios') return 'ios'
    if (p === 'android') return 'android'
  }
  if (typeof window !== 'undefined') {
    const nav = window.navigator as Navigator & { standalone?: boolean }
    const standalone =
      nav.standalone === true ||
      Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
      Boolean(window.matchMedia?.('(display-mode: fullscreen)')?.matches)
    if (standalone) return 'pwa'
  }
  return 'browser'
}

function readState(storage: Pick<Storage, 'getItem'> | null): UsageCounterState {
  if (!storage) return {}
  try {
    const raw = storage.getItem(USAGE_COUNTER_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const rec = parsed as Record<string, unknown>
    return {
      installed: rec.installed === true,
      day: typeof rec.day === 'string' ? rec.day : undefined,
      week: typeof rec.week === 'string' ? rec.week : undefined,
      month: typeof rec.month === 'string' ? rec.month : undefined,
    }
  } catch {
    return {}
  }
}

function writeState(storage: Pick<Storage, 'setItem'> | null, state: UsageCounterState): void {
  if (!storage) return
  try {
    storage.setItem(USAGE_COUNTER_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota or private-mode errors silently.
  }
}

/** Clears the current period counters for a data wipe while keeping the one-time installed flag. */
export function clearUsageCounterProgress(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): void {
  let target = storage
  if (target === undefined) {
    try {
      target = typeof localStorage !== 'undefined' ? localStorage : null
    } catch {
      target = null
    }
  }
  if (!target) return
  const prev = readState(target)
  try {
    target.removeItem(USAGE_COUNTER_KEY)
  } catch {
    // Ignore storage quota or private-mode errors silently.
  }
  if (prev.installed) writeState(target, { installed: true })
}

let inFlight: Promise<boolean> | null = null

/** Clears the in-flight guard (for deterministic unit tests). */
export function resetUsageCounterForTests(): void {
  inFlight = null
}

/**
 * Sends at most one anonymous aggregate count per UTC day/week/month (plus a one-time install flag).
 * No user ID, no device ID, no cookies, no IP stored, no workout data. Fails silently when offline or unreachable.
 */
export function maybeReportUsage(options: ReportUsageOptions = {}): Promise<boolean> {
  if (inFlight) return inFlight
  const task = runReport(options).finally(() => {
    if (inFlight === task) inFlight = null
  })
  inFlight = task
  return task
}

async function runReport(options: ReportUsageOptions): Promise<boolean> {
  const isOnline = options.online !== undefined ? options.online : typeof navigator !== 'undefined' ? navigator.onLine : true
  if (!isOnline) return false

  const native = isNativeApp()
  const hostname = options.hostname !== undefined ? options.hostname : typeof location !== 'undefined' ? location.hostname : ''
  if (!native && !options.forceHost && !ALLOWED_WEB_HOSTS.has(hostname)) return false

  let storage: Pick<Storage, 'getItem' | 'setItem'> | null = null
  if (options.storage !== undefined) {
    storage = options.storage
  } else {
    try {
      storage = typeof localStorage !== 'undefined' ? localStorage : null
    } catch {
      storage = null
    }
  }

  const keys = utcCounterKeys(options.now)
  const prev = readState(storage)
  const newInstall = !prev.installed
  const day = prev.day !== keys.day
  const week = prev.week !== keys.week
  const month = prev.month !== keys.month
  if (!newInstall && !day && !week && !month) return false

  const fetchImpl = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : null)
  if (!fetchImpl) return false

  const endpoint = options.endpoint ?? (native ? COUNT_URL : '/api/count')
  const platform = options.platform ?? detectAppPlatform()
  const payload = {
    surface: 'app' as const,
    platform,
    newInstall,
    day,
    week,
    month,
  }

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
    if (!res.ok) return false
    writeState(storage, {
      installed: true,
      day: keys.day,
      week: keys.week,
      month: keys.month,
    })
    return true
  } catch {
    return false
  }
}
