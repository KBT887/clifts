import type { Exercise, LoggedSet, Session } from '../db/schema'
import { epley, type SetRow } from './analytics'
import { isTimedLift } from './timed'
import { displayWeightIn, makeStoredWeight, type Unit } from './units'

export type RecordKind = 'weight' | 'e1rm' | 'volume' | 'reps' | 'seconds'

/** The tag text, and the accessible name is "Record: " plus it in lower case. */
export const RECORD_LABEL: Record<RecordKind, string> = {
  weight: 'Best weight',
  e1rm: 'Best estimate',
  volume: 'Best volume',
  reps: 'Most reps',
  seconds: 'Longest hold',
}

/** A set from an earlier workout; `isOffDayFrozen` rows are not history. */
export type PriorSet = SetRow & { isOffDayFrozen?: boolean }

/** Minimal session timing needed to place historical workouts in strict chronological order. */
export type HistoricalSession = Pick<Session, 'id' | 'startedAt' | 'completedAt'>

/** The fields of a draft set this needs. */
export interface RecordSet {
  id: string
  setType: SetRow['setType']
  weight: number | null
  unit: Unit
  reps: number
  completed: boolean
}

interface Point {
  w: number
  reps: number
  e1: number | null
  vol: number
}

const round1 = (n: number) => Math.round(n * 10) / 10
const measures = (s: { setType: SetRow['setType']; reps: number }) => (s.setType === 'working' || s.setType === 'failure') && s.reps >= 1

/**
 * Which logged set hit a record, judged against `prior` (earlier finished workouts) and the earlier sets of
 * this workout. At most one mark per set: best weight, then best estimate (same e1RM as the finish screen),
 * then best set volume (weight x reps), then most reps at that weight or heavier. Lifts with no external load
 * only get most reps; assisted lifts count less assistance as heavier. Warm-ups and drop sets never count, a
 * tie is not a record, and a lift with no history has no marks (its first workout would be one long record).
 * Sets are read in list order.
 */
export function setRecords(
  prior: readonly PriorSet[],
  sets: readonly RecordSet[],
  lift: Pick<Exercise, 'loadMode' | 'trackingMode'>,
  unit: Unit,
): Map<string, RecordKind> {
  const timed = isTimedLift(lift)
  const external = lift.loadMode === 'external'
  const assisted = lift.loadMode === 'assisted'
  const point = (w: number, reps: number): Point | null =>
    external && !(w > 0)
      ? null
      : { w, reps, e1: external && !timed ? epley(w, reps) : null, vol: external && !timed ? w * reps : 0 }
  const pool = prior
    .filter((s) => measures(s) && !s.isOffDayFrozen)
    .map((s) => point(displayWeightIn(s, unit), s.reps))
    .filter((p): p is Point => p !== null)
  const marks = new Map<string, RecordKind>()
  if (pool.length === 0) return marks
  // Same load or harder: heavier, or for assisted lifts less assistance.
  const sameOrHarder = (a: Point, b: Point) => (assisted ? a.w <= b.w : a.w >= b.w)
  for (const s of sets) {
    if (!s.completed || !measures(s)) continue
    const p = point(displayWeightIn(makeStoredWeight(s.weight ?? 0, s.unit), unit), s.reps)
    if (!p) continue
    if (external && p.w > Math.max(...pool.map((q) => q.w))) marks.set(s.id, 'weight')
    else if (p.e1 !== null && round1(p.e1) > Math.max(...pool.map((q) => round1(q.e1 ?? 0)))) marks.set(s.id, 'e1rm')
    else if (external && !timed && round1(p.vol) > Math.max(...pool.map((q) => round1(q.vol)))) marks.set(s.id, 'volume')
    else {
      const best = Math.max(0, ...pool.filter((q) => sameOrHarder(q, p)).map((q) => q.reps))
      if (best > 0 && p.reps > best) marks.set(s.id, timed ? 'seconds' : 'reps')
    }
    pool.push(p)
  }
  return marks
}

function sessionTimeMs(iso: string): number {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : 0
}

/**
 * Computes record marks for every set in a historical completed workout (`target`), comparing each lift strictly
 * against all earlier completed sessions before `target` (never against later sessions or incomplete sessions).
 */
export function sessionSetRecords(
  target: HistoricalSession,
  sessionSets: readonly LoggedSet[],
  allLiftSets: ReadonlyMap<string, readonly PriorSet[]>,
  sessions: readonly HistoricalSession[],
  lifts: ReadonlyMap<string, Pick<Exercise, 'loadMode' | 'trackingMode'>>,
  unit: Unit,
): Map<string, RecordKind> {
  const marks = new Map<string, RecordKind>()
  if (sessionSets.length === 0) return marks

  const targetEnd = sessionTimeMs(target.completedAt ?? target.startedAt)
  const targetStart = sessionTimeMs(target.startedAt)
  const earlierSessionIds = new Set<string>()
  for (const s of sessions) {
    if (s.id === target.id || !s.completedAt) continue
    const end = sessionTimeMs(s.completedAt)
    const start = sessionTimeMs(s.startedAt)
    if (end < targetEnd || (end === targetEnd && start < targetStart)) {
      earlierSessionIds.add(s.id)
    }
  }
  if (earlierSessionIds.size === 0) return marks

  const byLift = new Map<string, LoggedSet[]>()
  for (const s of sessionSets) {
    const list = byLift.get(s.exerciseId)
    if (list) list.push(s)
    else byLift.set(s.exerciseId, [s])
  }

  for (const [exerciseId, own] of byLift) {
    const lift = lifts.get(exerciseId)
    if (!lift) continue
    const prior = (allLiftSets.get(exerciseId) ?? []).filter((s) => earlierSessionIds.has(s.sessionId))
    if (prior.length === 0) continue
    const ordered = [...own].sort((a, b) => a.setOrder - b.setOrder || a.completedAt.localeCompare(b.completedAt))
    const recordSets: RecordSet[] = ordered.map((s) => ({
      id: s.id,
      setType: s.setType,
      weight: displayWeightIn(s, unit),
      unit,
      reps: s.reps,
      completed: true,
    }))
    for (const [setId, kind] of setRecords(prior, recordSets, lift, unit)) {
      marks.set(setId, kind)
    }
  }

  return marks
}
