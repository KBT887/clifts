import type { SetType } from '../../db/schema'
import { rpeToRepsLeft, type RepsLeft } from '../effort'
import { csvRows, detectDelimiter, parseNumber } from './csv'

export type ImportFormat = 'strong' | 'hevy'
export type ImportUnit = 'lb' | 'kg' | 'unknown'

export interface ImportSet {
  exerciseName: string
  setType: SetType
  weight: number
  unit: ImportUnit
  reps: number
  repsLeft?: RepsLeft
  note?: string
  supersetId?: string
}

export interface ImportWorkout {
  startedAt: string // ISO
  completedAt: string // ISO
  name: string
  notes: string
  sets: ImportSet[]
}

export interface SkippedRows {
  cardio: number // distance or time, no reps
  noReps: number
  restTimer: number // Strong "Rest Timer" rows
  unreadable: number // bad date, weight or set type
}

export type ParseResult =
  | { ok: true; format: ImportFormat; unitUnknown: boolean; rows: number; workouts: ImportWorkout[]; skipped: SkippedRows }
  | { ok: false; error: string }

// Maps, not object literals: a cell such as "constructor" or "__proto__" must never match through the prototype chain.
const MONTHS = new Map<string, number>(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].map((m, i) => [m, i]))
const YIELD_EVERY = 1000
const MAX_WEIGHT = 10_000
const MAX_REPS = 10_000
const MAX_DURATION_S = 24 * 3600

function localIso(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): string | null {
  const t = new Date(y, mo, d, h, mi, s)
  if (Number.isNaN(t.getTime()) || t.getMonth() !== mo || t.getDate() !== d || y < 1990 || y > 2100) return null
  return t.toISOString()
}

/** Exports carry local wall-clock times with no zone, so they are read as local time. */
export function parseExportDate(raw: string): string | null {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (m) return localIso(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,? (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/) // older Strong: MM/DD/YYYY
  if (m) return localIso(+m[3], +m[1] - 1, +m[2], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))
  m = s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}):(\d{2})$/) // Hevy: 26 Nov 2024, 18:30
  const month = m ? MONTHS.get(m[2].toLowerCase()) : undefined
  if (m && month !== undefined) return localIso(+m[3], month, +m[1], +m[4], +m[5])
  return null
}

/** Strong durations: "1h 5m", "45m", "30s", or "HH:MM". Seconds, capped at one day; 0 when unreadable. */
function durationSeconds(raw: string): number {
  const s = raw.trim()
  const hm = s.match(/^(\d+):(\d{2})$/)
  let total = 0
  if (hm) total = +hm[1] * 3600 + +hm[2] * 60
  else for (const [, n, u] of s.matchAll(/(\d+)\s*([hms])/g)) total += +n * (u === 'h' ? 3600 : u === 'm' ? 60 : 1)
  return Number.isNaN(total) ? 0 : Math.min(total, MAX_DURATION_S)
}

function unitOf(raw: string): ImportUnit {
  const u = raw.trim().toLowerCase()
  return u === 'kg' || u === 'kgs' ? 'kg' : u === 'lb' || u === 'lbs' ? 'lb' : 'unknown'
}

const HEVY_TYPES = new Map<string, SetType>([['normal', 'working'], ['warmup', 'warmup'], ['drop_set', 'drop'], ['dropset', 'drop'], ['failure', 'failure']])
const STRONG_TYPES = new Map<string, SetType>([['w', 'warmup'], ['d', 'drop'], ['f', 'failure']])

const NOT_EXPORT = 'This file is not a Strong or Hevy export. In Strong or Hevy, export your data as CSV and pick that file.'

/**
 * Parses a Strong or Hevy CSV export into workouts. Never throws: every failure is an `{ ok: false }` result.
 * Yields to the event loop every 1,000 rows so a long file never freezes the screen.
 */
export async function parseImportCsv(text: string): Promise<ParseResult> {
  try {
    return await parse(text)
  } catch {
    return { ok: false, error: 'This file could not be read. Export it again from Strong or Hevy and try once more.' }
  }
}

async function parse(text: string): Promise<ParseResult> {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, error: 'This file is empty.' }
  const rows = csvRows(text, detectDelimiter(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text))
  const first = rows.next()
  if (first.done) return { ok: false, error: 'This file is empty.' }
  const header = first.value.map((h) => h.trim().toLowerCase())
  const col = (name: string) => header.indexOf(name)

  let format: ImportFormat
  let c: Record<
    'date' | 'end' | 'name' | 'notes' | 'exercise' | 'order' | 'weight' | 'unit' | 'reps' | 'rpe' | 'distance' | 'seconds' | 'duration' | 'setNotes' | 'superset',
    number
  >
  let fileUnit: ImportUnit = 'unknown'
  if (col('exercise_title') >= 0 && col('start_time') >= 0 && (col('weight_lbs') >= 0 || col('weight_kg') >= 0)) {
    format = 'hevy'
    fileUnit = col('weight_kg') >= 0 ? 'kg' : 'lb'
    c = {
      date: col('start_time'), end: col('end_time'), name: col('title'), notes: col('description'),
      exercise: col('exercise_title'), order: col('set_type'), weight: col(fileUnit === 'kg' ? 'weight_kg' : 'weight_lbs'),
      unit: -1, reps: col('reps'), rpe: col('rpe'), distance: Math.max(col('distance_km'), col('distance_miles')), seconds: col('duration_seconds'), duration: -1,
      setNotes: col('exercise_notes'), superset: col('superset_id'),
    }
  } else if (col('exercise name') >= 0 && col('date') >= 0 && col('set order') >= 0 && col('weight') >= 0 && col('reps') >= 0) {
    format = 'strong'
    c = {
      date: col('date'), end: -1, name: col('workout name'), notes: col('workout notes'),
      exercise: col('exercise name'), order: col('set order'), weight: col('weight'), unit: col('weight unit'),
      reps: col('reps'), rpe: col('rpe'), distance: col('distance'), seconds: col('seconds'), duration: Math.max(col('duration'), col('workout duration')),
      setNotes: col('notes'), superset: -1,
    }
  } else return { ok: false, error: NOT_EXPORT }

  const skipped: SkippedRows = { cardio: 0, noReps: 0, restTimer: 0, unreadable: 0 }
  const byKey = new Map<string, ImportWorkout>()
  let unitUnknown = false
  let count = 0
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '')

  for (const r of rows) {
    if (r.length === 1 && r[0].trim() === '') continue // blank line
    count++
    if (count % YIELD_EVERY === 0) await new Promise((res) => setTimeout(res, 0))

    const order = get(r, c.order).trim().toLowerCase()
    if (format === 'strong' && order.startsWith('rest')) {
      skipped.restTimer++
      continue
    }
    const exerciseName = get(r, c.exercise).trim()
    const startedAt = parseExportDate(get(r, c.date))
    const setType: SetType | undefined =
      format === 'hevy' ? (order === '' ? 'working' : HEVY_TYPES.get(order)) : /^\d+$/.test(order) ? 'working' : STRONG_TYPES.get(order)
    const weight = parseNumber(get(r, c.weight))
    const reps = parseNumber(get(r, c.reps))
    // Unreadable, infinite or absurd rep counts are skipped, never stored. Zero or negative reps go to the no-reps check below.
    const badReps = Number.isNaN(reps) || reps > MAX_REPS
    if (!exerciseName || !startedAt || !setType || !Number.isFinite(weight) || weight < 0 || weight > MAX_WEIGHT || badReps) {
      skipped.unreadable++
      continue
    }
    if (!(reps >= 1)) {
      const timed = parseNumber(get(r, c.distance)) > 0 || parseNumber(get(r, c.seconds)) > 0
      if (timed) skipped.cardio++
      else skipped.noReps++
      continue
    }

    const unit = c.unit >= 0 ? unitOf(get(r, c.unit)) : fileUnit
    if (unit === 'unknown' && weight > 0) unitUnknown = true
    const name = get(r, c.name).trim() || 'Workout'
    const key = `${startedAt}|${name}`
    let w = byKey.get(key)
    if (!w) {
      const endIso = c.end >= 0 ? parseExportDate(get(r, c.end)) : null
      const secs = c.duration >= 0 ? durationSeconds(get(r, c.duration)) : 0
      const endMs = Date.parse(startedAt) + Math.min(secs, MAX_DURATION_S) * 1000
      const completedAt = endIso && endIso >= startedAt ? endIso : Number.isFinite(endMs) ? new Date(endMs).toISOString() : startedAt
      w = { startedAt, completedAt, name, notes: get(r, c.notes).trim(), sets: [] }
      byKey.set(key, w)
    }
    const note = c.setNotes >= 0 ? get(r, c.setNotes).trim() : ''
    const supersetId = c.superset >= 0 ? get(r, c.superset).trim() : ''
    const repsLeft = setType !== 'warmup' && c.rpe >= 0 ? rpeToRepsLeft(get(r, c.rpe)) : null
    w.sets.push({
      exerciseName,
      setType,
      weight: Math.round(weight * 100) / 100,
      unit,
      reps: Math.round(reps),
      ...(repsLeft !== null ? { repsLeft } : {}),
      ...(note ? { note } : {}),
      ...(supersetId ? { supersetId } : {}),
    })
  }

  if (byKey.size === 0) {
    return count === 0
      ? { ok: false, error: 'This file has no sets in it.' }
      : { ok: false, error: 'No lifting sets were found in this file. Only sets with reps can be imported.' }
  }
  const workouts = [...byKey.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  return { ok: true, format, unitUnknown, rows: count, workouts, skipped }
}
