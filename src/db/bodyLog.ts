// Body log: body weight and tape measurements, kept on this device. A wellness log only, never advice.
// Loaded only by the Body chunk and, on demand, by backup import: keep it out of the entry bundle.
import { db, type BodyEntry, type BodyKind } from './schema'
import { LB_PER_KG, type Unit } from '../lib/units'

export type { BodyEntry, BodyKind }
export type BodyUnit = BodyEntry['typedUnit']

export const BODY_KINDS: readonly BodyKind[] = ['weight', 'waist', 'chest', 'hips', 'arm', 'thigh']
export const BODY_LABELS: Record<BodyKind, string> = {
  weight: 'Body weight',
  waist: 'Waist',
  chest: 'Chest',
  hips: 'Hips',
  arm: 'Upper arm',
  thigh: 'Thigh',
}
const CM_PER_IN = 2.54
// Canonical limits: weight in kg, lengths in cm.
const LIMITS = { weight: [20, 500], length: [10, 300] } as const
const limitsOf = (kind: BodyKind) => (kind === 'weight' ? LIMITS.weight : LIMITS.length)

/** The unit a kind is entered in under the app's unit setting: lb goes with inches, kg with centimetres. */
export const unitFor = (kind: BodyKind, system: Unit): BodyUnit =>
  kind === 'weight' ? system : system === 'lb' ? 'in' : 'cm'

/** Canonical value (kg or cm), 4 decimals. */
export function toCanonical(value: number, unit: BodyUnit): number {
  const v = unit === 'lb' ? value / LB_PER_KG : unit === 'in' ? value * CM_PER_IN : value
  return Number(v.toFixed(4))
}

const fromCanonical = (value: number, unit: BodyUnit) => (unit === 'lb' ? value * LB_PER_KG : unit === 'in' ? value / CM_PER_IN : value)
const round1 = (n: number) => Number(n.toFixed(1))

/** The number to show under the unit setting: what was typed when the unit matches, else converted from canonical to 0.1. */
export function bodyValueIn(e: BodyEntry, system: Unit): number {
  const unit = unitFor(e.kind, system)
  return e.typedUnit === unit ? e.typedValue : round1(fromCanonical(e.value, unit))
}

export const formatBodyValue = (e: BodyEntry, system: Unit) => `${bodyValueIn(e, system)} ${unitFor(e.kind, system)}`

/** Parses what was typed into the field. A plain inline message when it is not a usable value. */
export function parseBodyInput(kind: BodyKind, text: string, unit: BodyUnit): { value: number } | { error: string } {
  const s = text.trim().replace(',', '.')
  const [lo, hi] = limitsOf(kind)
  const range = `Enter a value between ${Math.ceil(fromCanonical(lo, unit))} and ${Math.floor(fromCanonical(hi, unit))} ${unit}.`
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: range }
  const value = Number(s)
  const canonical = toCanonical(value, unit)
  return canonical >= lo && canonical <= hi ? { value } : { error: range }
}

/** Local calendar date as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** True for a real YYYY-MM-DD calendar date no later than today plus `slackDays` (local time). */
export function isPastDate(s: unknown, slackDays = 0): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const latest = new Date()
  latest.setDate(latest.getDate() + slackDays)
  return localDate(new Date(y, m - 1, d)) === s && s <= localDate(latest)
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * The first invalid field of a body log row, or null when the row is sound. Used on save (slack 0) and at the
 * backup import boundary (slack 1, so a backup made in a timezone ahead of this phone still restores).
 */
export function badBodyField(input: object, dateSlackDays = 0): string | null {
  const row = input as Record<string, unknown>
  const kind = row.kind as BodyKind
  if (!BODY_KINDS.includes(kind)) return 'kind'
  const [lo, hi] = limitsOf(kind)
  if (!fin(row.value) || row.value < lo || row.value > hi) return 'value'
  if (!fin(row.typedValue) || row.typedValue <= 0) return 'typedValue'
  const units = kind === 'weight' ? ['lb', 'kg'] : ['in', 'cm']
  if (!units.includes(row.typedUnit as string)) return 'typedUnit'
  if (!isPastDate(row.date, dateSlackDays)) return 'date'
  if (typeof row.createdAt !== 'string') return 'createdAt'
  return null
}

/** Every entry, oldest first (by date, then by when it was saved), using the v5 `date` index. */
export async function listBodyEntries(): Promise<BodyEntry[]> {
  const rows = await db.bodyLog.orderBy('date').toArray()
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
}

/** The newest entry for a single `kind`, using the v5 `[kind+date]` compound index. */
export async function latestBodyEntry(kind: BodyKind): Promise<BodyEntry | undefined> {
  const last = await db.bodyLog.where('[kind+date]').between([kind, ''], [kind, '\uffff']).last()
  if (!last) return undefined
  // Tie-break multiple entries logged on the same day by createdAt.
  const sameDay = await db.bodyLog.where('[kind+date]').equals([kind, last.date]).toArray()
  return sameDay.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
}

/** Group a sorted list by kind, keeping the order. */
export function byKind(entries: readonly BodyEntry[]): Record<BodyKind, BodyEntry[]> {
  const out = Object.fromEntries(BODY_KINDS.map((k) => [k, [] as BodyEntry[]])) as Record<BodyKind, BodyEntry[]>
  for (const e of entries) out[e.kind]?.push(e)
  return out
}

export interface BodyEntryInput {
  id?: string
  kind: BodyKind
  date: string
  typedValue: number
  typedUnit: BodyUnit
}

/** Adds an entry, or replaces the one with `id` (keeping when it was first saved). Rejects an invalid entry. */
export async function saveBodyEntry(input: BodyEntryInput): Promise<BodyEntry> {
  const old = input.id ? await db.bodyLog.get(input.id) : undefined
  const row: BodyEntry = {
    id: input.id ?? crypto.randomUUID(),
    kind: input.kind,
    date: input.date,
    value: toCanonical(input.typedValue, input.typedUnit),
    typedValue: input.typedValue,
    typedUnit: input.typedUnit,
    createdAt: old?.createdAt ?? new Date().toISOString(),
  }
  const bad = badBodyField(row)
  if (bad) throw new Error(`This entry has no valid ${bad}.`)
  await db.bodyLog.put(row)
  return row
}

export const deleteBodyEntry = (id: string) => db.bodyLog.delete(id)

const dayStart = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** Chart points in the current unit, one per day (the last saved that day). */
export function bodySeries(entries: readonly BodyEntry[], system: Unit): { t: number; value: number }[] {
  const perDay = new Map<string, BodyEntry>()
  for (const e of entries) {
    const prev = perDay.get(e.date)
    if (!prev || e.createdAt >= prev.createdAt) perDay.set(e.date, e)
  }
  return [...perDay.values()].map((e) => ({ t: dayStart(e.date), value: bodyValueIn(e, system) })).sort((a, b) => a.t - b.t)
}

/** Locale-formatted short date (e.g. "Dec 1" or "1 Dec"), adding year outside `year`. Takes a YYYY-MM-DD date or a time. */
export function shortDate(date: string | number, year = new Date().getFullYear(), locale?: string): string {
  const t = typeof date === 'number' ? date : dayStart(date)
  const opts: Intl.DateTimeFormatOptions =
    new Date(t).getFullYear() === year ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }
  return new Intl.DateTimeFormat(locale, opts).format(t)
}

/** Plain change from the first to the last point, no judgement: "+0.4 kg since ...". Null with fewer than two. */
export function changeSince(
  points: readonly { t: number; value: number }[],
  unit: BodyUnit,
  year = new Date().getFullYear(),
  locale?: string,
): string | null {
  if (points.length < 2) return null
  const first = points[0]
  const diff = round1(points[points.length - 1].value - first.value)
  const since = `since ${shortDate(first.t, year, locale)}`
  return diff === 0 ? `No change ${since}` : `${diff > 0 ? '+' : ''}${diff} ${unit} ${since}`
}
