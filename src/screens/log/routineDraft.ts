import type { Exercise, LoggedSet, RoutineSlot } from '../../db'
import { cleanSupersets } from '../../lib/supersets'
import { isTimedLift } from '../../lib/timed'

// Same limits as src/db/routines.ts, which still validates on save.
const MAX_NAME = 40
const MAX_SLOTS = 20
const MAX_SETS = 10
// Rep lifts cap at 50 reps; timed holds are whole seconds up to 600.
const MAX_REPS = 50
const MAX_HOLD_SECONDS = 600

export interface RoutineDraft {
  name: string
  slots: RoutineSlot[]
  /** Lifts in the workout that could not go in: deleted lifts, or past the 20-lift limit. */
  leftOut: number
}

function parseRange(key: string, ceiling: number): { min: number; max: number } | null {
  const m = /^(\d+)-(\d+)$/.exec(key)
  if (!m) return null
  const min = Number(m[1])
  const max = Number(m[2])
  return min >= 1 && min <= max && max <= ceiling ? { min, max } : null
}

/** A routine draft from a finished workout's sets (in logged order) and the current lift list. */
export function buildRoutineDraft(
  session: { routineSnapshotName?: string; startedAt: string },
  sets: readonly LoggedSet[],
  lifts: readonly Exercise[],
  locale?: string,
): RoutineDraft {
  const byLift = new Map<string, LoggedSet[]>()
  for (const s of sets) byLift.set(s.exerciseId, [...(byLift.get(s.exerciseId) ?? []), s])

  const known = new Map(lifts.map((l) => [l.id, l]))
  const slots: RoutineSlot[] = []
  let leftOut = 0
  for (const [id, own] of byLift) {
    const lift = known.get(id)
    if (!lift || slots.length >= MAX_SLOTS) {
      leftOut++
      continue
    }
    const working = own.filter((s) => s.setType !== 'warmup')
    const ceiling = isTimedLift(lift) ? MAX_HOLD_SECONDS : MAX_REPS
    const range = (working.length > 0 ? working : own).map((s) => parseRange(s.repRangeKey, ceiling)).find(Boolean) ?? lift.defaultRepRange
    const supersetGroup = own.map((s) => s.supersetGroup?.trim()).find(Boolean)
    slots.push({
      exerciseId: id,
      order: slots.length,
      targetSets: Math.min(MAX_SETS, Math.max(1, working.length)),
      repMin: range.min,
      repMax: range.max,
      restSeconds: lift.defaultRestSeconds,
      ...(supersetGroup ? { supersetGroup } : {}),
    })
  }

  const d = new Date(session.startedAt)
  const dated = `Workout on ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(d)}`
  return { name: (session.routineSnapshotName?.trim() || dated).slice(0, MAX_NAME), slots: cleanSupersets(slots), leftOut }
}
