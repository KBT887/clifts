import type { EquipmentKind, GymProfile, LoadMode, ProgressionCategory } from '../db/schema'
import { roundToGymWeight } from './progressionCore'
import type { Unit } from './units'
import { weekStart } from './week'

export type BlockLength = 4 | 5 | 6

export interface TrainingBlock {
  lengthWeeks: BlockLength
  startWeekIso: string
  easyWeekOverride?: 'now' | 'skip' | null
  overrideWeekIso?: string | null
}

export interface BlockStatus {
  active: true
  cycle: number
  weekNumber: number
  lengthWeeks: BlockLength
  isEasyWeek: boolean
  isPlannedEasyWeek: boolean
  override: 'now' | 'skip' | null
  currentWeekIso: string
  weeksUntilEasy: number
}

export const EASY_WEEK_REASON = 'Planned easy week — lighter load, targets stay saved.'

const pad2 = (n: number) => (n < 10 ? '0' + n : '' + n)
const utcDay = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)

function parseIso(s: unknown): Date | null {
  if (typeof s !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const y = +m[1]
  const mo = +m[2]
  const d = +m[3]
  const dt = new Date(y, mo - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : null
}

/** Local Monday YYYY-MM-DD for the week containing `now`. */
export function localMondayIso(now: Date = new Date()): string {
  const m = weekStart(now)
  return `${m.getFullYear()}-${pad2(m.getMonth() + 1)}-${pad2(m.getDate())}`
}

/** Validate and normalize a persisted or imported TrainingBlock; returns null when off or invalid. */
export function cleanTrainingBlock(raw: unknown): TrainingBlock | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.lengthWeeks !== 4 && r.lengthWeeks !== 5 && r.lengthWeeks !== 6) return null
  const startDt = parseIso(r.startWeekIso)
  if (!startDt) return null
  const out: TrainingBlock = { lengthWeeks: r.lengthWeeks, startWeekIso: localMondayIso(startDt) }
  const ovDt = (r.easyWeekOverride === 'now' || r.easyWeekOverride === 'skip') ? parseIso(r.overrideWeekIso) : null
  if (ovDt) {
    out.easyWeekOverride = r.easyWeekOverride as 'now' | 'skip'
    out.overrideWeekIso = localMondayIso(ovDt)
  }
  return out
}

/** Start a fresh multi-week training block anchored to the local Monday of `now`. */
export function createTrainingBlock(lengthWeeks: BlockLength, now: Date = new Date()): TrainingBlock {
  return { lengthWeeks, startWeekIso: localMondayIso(now) }
}

/** Current cycle, week number, and easy-week state for an active training block. */
export function getBlockStatus(block: TrainingBlock | null | undefined, now: Date = new Date()): BlockStatus | null {
  const b = cleanTrainingBlock(block)
  if (!b) return null
  const curMon = weekStart(now)
  const currentWeekIso = localMondayIso(now)
  const elapsed = Math.max(0, Math.floor((utcDay(curMon) - utcDay(parseIso(b.startWeekIso)!)) / 7))
  const weekNumber = (elapsed % b.lengthWeeks) + 1
  const isPlannedEasyWeek = weekNumber === b.lengthWeeks
  const override = b.overrideWeekIso === currentWeekIso ? (b.easyWeekOverride ?? null) : null
  const isEasyWeek = override === 'now' ? true : override === 'skip' ? false : isPlannedEasyWeek
  return {
    active: true,
    cycle: Math.floor(elapsed / b.lengthWeeks) + 1,
    weekNumber,
    lengthWeeks: b.lengthWeeks,
    isEasyWeek,
    isPlannedEasyWeek,
    override,
    currentWeekIso,
    weeksUntilEasy: isEasyWeek ? 0 : b.lengthWeeks - weekNumber,
  }
}

/** Trim working sets by 1 during an easy week, keeping a safe floor (1->1, 2->2, 3->2, 4->3). */
export const easyWeekSets = (targetSets: number): number => (targetSets <= 1 ? 1 : Math.max(2, targetSets - 1))

/** Easy-week load (~85% for external lifts, gym-rounded without dropping below empty bar or lightest dumbbell). */
export function easyWeekWeight(
  weight: number,
  loadMode: LoadMode,
  gym: GymProfile,
  unit: Unit,
  equipment: EquipmentKind,
  progressionCategory: ProgressionCategory = 'upper_compound',
): number {
  if (!Number.isFinite(weight) || weight <= 0 || loadMode === 'bodyweight_plus_extra') return 0
  const ex = { equipment, loadMode, progressionCategory }
  if (loadMode === 'assisted') return roundToGymWeight(weight, ex, gym, unit, 'nearest')
  const reduced = roundToGymWeight(weight * 0.85, ex, gym, unit, 'nearest')
  return reduced > 0 ? reduced : roundToGymWeight(weight, ex, gym, unit, 'nearest')
}

/** Easy-week timed hold (~80% rounded to nearest 5 s, minimum 15 s, or unchanged when already <= 15 s). */
export function easyWeekHoldSeconds(targetSeconds: number): number {
  if (!Number.isFinite(targetSeconds) || targetSeconds <= 0) return 0
  return targetSeconds <= 15 ? Math.round(targetSeconds) : Math.max(15, Math.round((targetSeconds * 0.8) / 5) * 5)
}
