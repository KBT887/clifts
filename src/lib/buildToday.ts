import { availableEquipment, canDo } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import { muscleName, type MuscleId } from '../data/muscles'
import type { Exercise, GymProfile, LoggedSet, Routine, RoutineSlot } from '../db/schema'
import { estimateMinutes } from '../screens/today/helpers'
import { freshnessGroups, type Freshness } from './freshness'

export const ADHOC_ROUTINE_ID = 'adhoc_today'

export const BUILD_MINUTES = [20, 30, 45, 60] as const
export type BuildMinutes = (typeof BUILD_MINUTES)[number]

export const TRIM_MINUTES = [20, 30, 40] as const
export type TrimMinutes = (typeof TRIM_MINUTES)[number]

export const FOCUS_OPTIONS = [
  { id: 'fresh', label: 'Fresh muscles' },
  { id: 'full', label: 'Full body' },
  { id: 'upper', label: 'Upper' },
  { id: 'lower', label: 'Lower' },
  { id: 'push', label: 'Push' },
  { id: 'pull', label: 'Pull' },
] as const
export type BuildFocus = (typeof FOCUS_OPTIONS)[number]['id']

export interface BuildFreshInput {
  minutes: BuildMinutes
  focus: BuildFocus
  gym: Pick<GymProfile, 'equipmentIds'> | undefined
  lifts?: readonly Exercise[]
  recentSets?: readonly LoggedSet[]
  now?: Date
  /** Optional lift ids the user hid; skipped whenever non-hidden doable lifts are available. */
  hiddenIds?: ReadonlySet<string>
}

export interface BuiltWorkout {
  routine: Routine
  minutes: number
  summary: string
  freshnessHint: string
}

export interface TrimRoutineInput {
  routine: Routine
  minutes: TrimMinutes
  lifts?: readonly Exercise[]
}

export interface TrimmedWorkout {
  routine: Routine
  minutes: number
  originalMinutes: number
  trimmed: boolean
  droppedCount: number
  setsRemoved: number
  summary: string
}

// Major-first order so fresh-muscle workouts open with main movement patterns rather than small accessories.
const FRESH_MUSCLE_ORDER: readonly MuscleId[] = [
  'quads',
  'chest',
  'lats',
  'hamstrings',
  'upper_back',
  'shoulders',
  'glutes',
  'biceps',
  'triceps',
  'abs',
  'calves',
  'lower_back',
  'adductors',
  'forearms',
]

const MAJOR_MUSCLES: ReadonlySet<MuscleId> = new Set([
  'quads',
  'chest',
  'lats',
  'hamstrings',
  'upper_back',
  'shoulders',
  'glutes',
])

const CORE_ACCESSORIES: ReadonlySet<MuscleId> = new Set(['biceps', 'triceps', 'calves', 'abs'])

const FOCUS_MUSCLES: Record<Exclude<BuildFocus, 'fresh'>, readonly MuscleId[]> = {
  full: [
    'quads',
    'chest',
    'lats',
    'hamstrings',
    'shoulders',
    'upper_back',
    'glutes',
    'triceps',
    'biceps',
    'abs',
    'calves',
    'lower_back',
    'adductors',
    'forearms',
  ],
  upper: ['chest', 'lats', 'shoulders', 'upper_back', 'triceps', 'biceps', 'forearms'],
  lower: ['quads', 'hamstrings', 'glutes', 'calves', 'abs', 'lower_back', 'adductors'],
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['lats', 'upper_back', 'biceps', 'forearms', 'lower_back'],
}

const FOCUS_ROUTINE_NAME: Record<BuildFocus, string> = {
  fresh: 'Fresh muscles',
  full: 'Full body',
  upper: 'Upper body',
  lower: 'Lower body',
  push: 'Push',
  pull: 'Pull',
}

const FOCUS_SUMMARY_TAG: Record<Exclude<BuildFocus, 'fresh'>, string> = {
  full: 'full body',
  upper: 'upper body',
  lower: 'lower body',
  push: 'push',
  pull: 'pull',
}

const STATUS_RANK: Record<Freshness, number> = { fresh: 0, recovering: 1, just: 2 }
const CANONICAL_LIFT_ORDER = new Map<string, number>(LIFTS.map((l, idx) => [l.id, idx]))

const canonicalOrder = (a: Exercise, b: Exercise): number => {
  const ia = CANONICAL_LIFT_ORDER.get(a.id) ?? Number.MAX_SAFE_INTEGER
  const ib = CANONICAL_LIFT_ORDER.get(b.id) ?? Number.MAX_SAFE_INTEGER
  return ia - ib || a.name.localeCompare(b.name)
}

const isCompound = (lift: Exercise | undefined): boolean =>
  lift !== undefined && lift.progressionCategory !== 'isolation'

function buildStatusMap(groups: Record<Freshness, MuscleId[]>): Map<MuscleId, Freshness> {
  const map = new Map<MuscleId, Freshness>()
  for (const m of groups.just) map.set(m, 'just')
  for (const m of groups.recovering) map.set(m, 'recovering')
  for (const m of groups.fresh) map.set(m, 'fresh')
  return map
}

function primaryStatus(lift: Exercise, statusOf: ReadonlyMap<MuscleId, Freshness>): Freshness {
  let worst: Freshness = 'fresh'
  for (const m of lift.primaryMuscles) {
    const st = statusOf.get(m) ?? 'fresh'
    if (STATUS_RANK[st] > STATUS_RANK[worst]) worst = st
  }
  return worst
}

function touchesJustWorked(lift: Exercise, statusOf: ReadonlyMap<MuscleId, Freshness>): boolean {
  for (const m of lift.primaryMuscles) if (statusOf.get(m) === 'just') return true
  for (const m of lift.secondaryMuscles) if (statusOf.get(m) === 'just') return true
  return false
}

/** Quiet, text-only 1-line freshness summary from logged sets in the last 3 days. */
export function formatFreshnessHint(
  recentSets: readonly LoggedSet[],
  lifts: readonly Exercise[] = LIFTS,
  now: Date = new Date(),
): string {
  const groups = freshnessGroups(recentSets, lifts, now)
  if (groups.just.length === 0 && groups.recovering.length === 0) {
    return 'Fresh: all muscles'
  }
  if (groups.fresh.length === 0) {
    return groups.recovering.length > 0
      ? 'Most muscles worked recently'
      : 'All muscles worked in the last 24 hours'
  }
  const freshSet = new Set(groups.fresh)
  const ordered = FRESH_MUSCLE_ORDER.filter((m) => freshSet.has(m))
  const shown = ordered.slice(0, 4).map(muscleName)
  return `Fresh: ${shown.join(', ')}`
}

function targetLiftCount(minutes: BuildMinutes): number {
  if (minutes <= 20) return 3
  if (minutes <= 30) return 4
  if (minutes <= 45) return 5
  return 6
}

function restForBudget(lift: Exercise, minutes: BuildMinutes): number {
  if (minutes > 30) return lift.defaultRestSeconds
  if (lift.progressionCategory === 'isolation') return Math.min(lift.defaultRestSeconds, 90)
  if (lift.progressionCategory === 'lower_compound') return Math.min(lift.defaultRestSeconds, 150)
  return Math.min(lift.defaultRestSeconds, 120)
}

/** Selects up to `limit` lifts from `pool` using a 4-pass pattern: major compounds, core accessories, extra compounds, then isolations. */
function pickFromPool(
  pool: readonly Exercise[],
  muscleOrder: readonly MuscleId[],
  statusOf: ReadonlyMap<MuscleId, Freshness>,
  picked: Exercise[],
  pickedIds: Set<string>,
  coveredPrimary: Set<MuscleId>,
  limit: number,
  prioritizeFreshMuscles: boolean,
): void {
  if (picked.length >= limit || pool.length === 0) return

  const orderedMuscles = prioritizeFreshMuscles
    ? [...muscleOrder].sort((a, b) => {
        const ra = STATUS_RANK[statusOf.get(a) ?? 'fresh']
        const rb = STATUS_RANK[statusOf.get(b) ?? 'fresh']
        return ra - rb || muscleOrder.indexOf(a) - muscleOrder.indexOf(b)
      })
    : [...muscleOrder]

  const bestFor = (muscle: MuscleId, predicate: (l: Exercise) => boolean): Exercise | undefined => {
    const matches = pool.filter((l) => !pickedIds.has(l.id) && l.primaryMuscles[0] === muscle && predicate(l))
    if (matches.length === 0) return undefined
    // Prefer lifts whose secondary muscles were not just worked, keeping LIFTS canonical order as tie-breaker.
    const clean = matches.find((l) => !touchesJustWorked(l, statusOf))
    return clean ?? matches[0]
  }

  const add = (lift: Exercise | undefined) => {
    if (!lift || picked.length >= limit || pickedIds.has(lift.id)) return
    picked.push(lift)
    pickedIds.add(lift.id)
    if (lift.primaryMuscles[0]) coveredPrimary.add(lift.primaryMuscles[0])
  }

  // Pass 1: one compound per uncovered major muscle in priority order.
  for (const m of orderedMuscles) {
    if (picked.length >= limit) return
    if (!MAJOR_MUSCLES.has(m) || coveredPrimary.has(m)) continue
    add(bestFor(m, isCompound))
  }

  // Pass 2: one lift per uncovered core accessory muscle (isolations preferred so bench doesn't pair with close-grip bench).
  for (const m of orderedMuscles) {
    if (picked.length >= limit) return
    if (!CORE_ACCESSORIES.has(m) || coveredPrimary.has(m)) continue
    add(bestFor(m, (l) => !isCompound(l)) ?? bestFor(m, () => true))
  }

  // Pass 3: second compound on major muscles (for focused sessions like Push, Pull, Lower at 30-60 min).
  for (const m of orderedMuscles) {
    if (picked.length >= limit) return
    if (!MAJOR_MUSCLES.has(m)) continue
    add(bestFor(m, isCompound))
  }

  // Pass 4: remaining uncovered muscles (any lift) then complementary isolations across focus muscles.
  for (const m of orderedMuscles) {
    if (picked.length >= limit) return
    if (coveredPrimary.has(m)) continue
    add(bestFor(m, () => true))
  }

  // Pass 5: additional lifts cycling through ordered muscles (isolations first for variety, then any remaining).
  let progressed = true
  while (picked.length < limit && progressed) {
    progressed = false
    for (const m of orderedMuscles) {
      if (picked.length >= limit) return
      const next = bestFor(m, (l) => !isCompound(l)) ?? bestFor(m, () => true)
      if (next) {
        add(next)
        progressed = true
      }
    }
  }
}

/** Sizes working sets (and trims lowest-priority slots if needed) so `estimateMinutes(slots) <= minutes`. */
function sizeSlotsToMinutes(selected: readonly Exercise[], minutes: BuildMinutes): RoutineSlot[] {
  const slots: RoutineSlot[] = selected.map((lift, order) => ({
    exerciseId: lift.id,
    order,
    targetSets: minutes <= 20 ? 2 : 3,
    repMin: lift.defaultRepRange.min,
    repMax: lift.defaultRepRange.max,
    restSeconds: restForBudget(lift, minutes),
  }))

  // 1. Trim down if over budget (last slot -> first slot, never below 2 sets per kept lift).
  while (estimateMinutes(slots) > minutes) {
    let reduced = false
    for (let i = slots.length - 1; i >= 0; i--) {
      if (slots[i].targetSets > 2) {
        slots[i] = { ...slots[i], targetSets: slots[i].targetSets - 1 }
        reduced = true
        break
      }
    }
    if (reduced) continue
    if (slots.length > 2) {
      slots.pop()
      continue
    }
    // Extreme fallback: if 2 lifts at 2 sets still exceed minutes (e.g. custom 300s rest), cap rest down toward 60s.
    let shortenedRest = false
    for (let i = slots.length - 1; i >= 0; i--) {
      if (slots[i].restSeconds > 60) {
        slots[i] = { ...slots[i], restSeconds: Math.max(60, slots[i].restSeconds - 15) }
        shortenedRest = true
      }
    }
    if (!shortenedRest) break
  }

  // 2. Scale up if room remains under budget (compounds first: slot 0 forward, capped at 4 sets, or 5 for tiny sparse-gym sessions).
  const maxSets = minutes >= 45 && slots.length <= 3 ? 5 : 4
  let added = true
  while (added && estimateMinutes(slots) < minutes) {
    added = false
    for (let i = 0; i < slots.length; i++) {
      if (slots[i].targetSets >= maxSets) continue
      const candidate = slots.map((s, idx) => (idx === i ? { ...s, targetSets: s.targetSets + 1 } : s))
      if (estimateMinutes(candidate) <= minutes) {
        slots[i] = candidate[i]
        added = true
      }
    }
  }

  return slots.map((s, order) => ({ ...s, order }))
}

/**
 * Deterministic, 100% offline workout builder.
 * Respects `canDo` for the active gym, puts compounds before isolations, sizes sets to `minutes`,
 * and returns a transient Routine (`id: 'adhoc_today'`, `isTemplate: false`, `scheduleDays: []`).
 */
export function buildFreshWorkout(input: BuildFreshInput): BuiltWorkout {
  const lifts = input.lifts && input.lifts.length > 0 ? input.lifts : LIFTS
  const recentSets = input.recentSets ?? []
  const now = input.now ?? new Date()
  const groups = freshnessGroups(recentSets, lifts, now)
  const statusOf = buildStatusMap(groups)
  const freshnessHint = formatFreshnessHint(recentSets, lifts, now)

  const allDoable = (
    input.gym
      ? (() => {
          const avail = availableEquipment(input.gym.equipmentIds)
          return lifts.filter((l) => canDo(l, avail))
        })()
      : [...lifts]
  ).sort(canonicalOrder)

  const hidden = input.hiddenIds && input.hiddenIds.size > 0 ? input.hiddenIds : null
  const doable = hidden ? allDoable.filter((l) => !hidden.has(l.id)) : allDoable

  const limit = Math.min(6, Math.max(Math.min(2, allDoable.length), targetLiftCount(input.minutes)))
  const picked: Exercise[] = []
  const pickedIds = new Set<string>()
  const coveredPrimary = new Set<MuscleId>()

  const pickFresh = (pool: readonly Exercise[]) => {
    if (picked.length >= limit || pool.length === 0) return
    const freshClean = pool.filter((l) => primaryStatus(l, statusOf) === 'fresh' && !touchesJustWorked(l, statusOf))
    const freshAny = pool.filter((l) => primaryStatus(l, statusOf) === 'fresh')
    const recovering = pool.filter((l) => primaryStatus(l, statusOf) === 'recovering')

    pickFromPool(freshClean, FRESH_MUSCLE_ORDER, statusOf, picked, pickedIds, coveredPrimary, limit, false)
    pickFromPool(freshAny, FRESH_MUSCLE_ORDER, statusOf, picked, pickedIds, coveredPrimary, limit, false)
    pickFromPool(recovering, FRESH_MUSCLE_ORDER, statusOf, picked, pickedIds, coveredPrimary, limit, false)
    pickFromPool(pool, FRESH_MUSCLE_ORDER, statusOf, picked, pickedIds, coveredPrimary, limit, false)
  }

  if (input.focus === 'fresh') {
    pickFresh(doable)
    if (hidden && picked.length < limit) pickFresh(allDoable)
  } else {
    const focusOrder = FOCUS_MUSCLES[input.focus]
    const focusSet = new Set<MuscleId>(focusOrder)
    const inFocus = doable.filter((l) => l.primaryMuscles[0] !== undefined && focusSet.has(l.primaryMuscles[0]))
    pickFromPool(inFocus, focusOrder, statusOf, picked, pickedIds, coveredPrimary, limit, true)
    // Fall back to hidden lifts within the chosen focus before leaving the focus.
    if (hidden && picked.length < limit) {
      const inFocusAll = allDoable.filter((l) => l.primaryMuscles[0] !== undefined && focusSet.has(l.primaryMuscles[0]))
      pickFromPool(inFocusAll, focusOrder, statusOf, picked, pickedIds, coveredPrimary, limit, true)
    }
    // Only fall back outside the focus if a sparse gym cannot supply at least 2 lifts in that focus.
    const minNeeded = Math.min(2, allDoable.length)
    if (picked.length < minNeeded) {
      pickFromPool(doable, FRESH_MUSCLE_ORDER, statusOf, picked, pickedIds, coveredPrimary, minNeeded, true)
      if (hidden && picked.length < minNeeded) {
        pickFromPool(allDoable, FRESH_MUSCLE_ORDER, statusOf, picked, pickedIds, coveredPrimary, minNeeded, true)
      }
    }
  }

  // Always order compounds before isolations, keeping selection priority within each group.
  const ordered = [
    ...picked.filter((l) => isCompound(l)),
    ...picked.filter((l) => !isCompound(l)),
  ]

  const slots = sizeSlotsToMinutes(ordered, input.minutes)
  const est = estimateMinutes(slots)

  let focusLabel: string
  if (input.focus === 'fresh') {
    const pickedLifts = slots.map((s) => ordered.find((l) => l.id === s.exerciseId)).filter((l): l is Exercise => Boolean(l))
    const freshCount = pickedLifts.filter((l) => primaryStatus(l, statusOf) === 'fresh').length
    if (freshCount === pickedLifts.length && pickedLifts.length > 0) {
      focusLabel = 'focuses on fresh muscles'
    } else if (freshCount > 0 || groups.recovering.length > 0) {
      focusLabel = 'focuses on freshest muscles'
    } else {
      focusLabel = 'balanced mix'
    }
  } else {
    focusLabel = FOCUS_SUMMARY_TAG[input.focus]
  }

  const liftWord = slots.length === 1 ? 'lift' : 'lifts'
  const summary = `${slots.length} ${liftWord} · about ${est} min · ${focusLabel}`

  const routine: Routine = {
    id: ADHOC_ROUTINE_ID,
    name: FOCUS_ROUTINE_NAME[input.focus],
    isTemplate: false,
    scheduleDays: [],
    slots,
  }

  return { routine, minutes: est, summary, freshnessHint }
}

interface WorkingTrimSlot {
  slot: RoutineSlot
  compound: boolean
  origOrder: number
  minSets: number
}

/**
 * Trims today's planned routine down to fit `minutes` without mutating the source routine.
 * Keeps primary compounds first, reduces isolation sets then drops isolations before trimming compound sets,
 * never leaving fewer than 2 sets per kept lift (or original sets if already 1) or fewer than 2 lifts when the routine has >= 2.
 */
export function trimRoutineForTime(input: TrimRoutineInput): TrimmedWorkout {
  const lifts = input.lifts && input.lifts.length > 0 ? input.lifts : LIFTS
  const liftById = new Map(lifts.map((l) => [l.id, l]))

  const orderedSource = [...input.routine.slots].sort((a, b) => a.order - b.order)
  const originalMinutes = estimateMinutes(orderedSource)
  const originalTotalSets = orderedSource.reduce((sum, s) => sum + s.targetSets, 0)
  const minLifts = Math.min(2, orderedSource.length)

  // Deep-clone every slot so the source routine is never mutated.
  const working: WorkingTrimSlot[] = orderedSource.map((s, idx) => ({
    slot: { ...s },
    compound: isCompound(liftById.get(s.exerciseId)),
    origOrder: idx,
    minSets: Math.min(2, s.targetSets),
  }))

  const currentMinutes = () => estimateMinutes(working.map((w) => w.slot))

  // Phase 1: trim isolation sets (from last isolation to first) down to minSets (2).
  while (currentMinutes() > input.minutes) {
    let changed = false
    for (let i = working.length - 1; i >= 0; i--) {
      if (!working[i].compound && working[i].slot.targetSets > working[i].minSets) {
        working[i].slot.targetSets -= 1
        changed = true
        break
      }
    }
    if (!changed) break
  }

  // Phase 2: drop isolations (from last isolation to first) while keeping >= minLifts.
  while (currentMinutes() > input.minutes && working.length > minLifts) {
    let dropIdx = -1
    for (let i = working.length - 1; i >= 0; i--) {
      if (!working[i].compound) {
        dropIdx = i
        break
      }
    }
    if (dropIdx === -1) break
    working.splice(dropIdx, 1)
  }

  // Phase 3: trim compound sets (first any slot above 3 sets from last to first, then last compound to first down to minSets).
  while (currentMinutes() > input.minutes) {
    let changed = false
    for (let i = working.length - 1; i >= 0; i--) {
      if (working[i].compound && working[i].slot.targetSets > 3) {
        working[i].slot.targetSets -= 1
        changed = true
        break
      }
    }
    if (changed) continue
    for (let i = working.length - 1; i >= 0; i--) {
      if (working[i].compound && working[i].slot.targetSets > working[i].minSets) {
        working[i].slot.targetSets -= 1
        changed = true
        break
      }
    }
    if (!changed) break
  }

  // Phase 4: drop trailing compounds (keeping primary compounds first, never below minLifts).
  while (currentMinutes() > input.minutes && working.length > minLifts) {
    working.pop()
  }

  // Phase 5 (safety net for extreme custom rest times): cap rest down toward 60s if still over budget at minLifts + minSets.
  while (currentMinutes() > input.minutes) {
    let shortened = false
    for (let i = working.length - 1; i >= 0; i--) {
      if (working[i].slot.restSeconds > 60) {
        working[i].slot.restSeconds = Math.max(60, working[i].slot.restSeconds - 15)
        shortened = true
      }
    }
    if (!shortened) break
  }

  // Keep primary compounds before any remaining isolations, preserving relative order inside each group.
  const arranged = [
    ...working.filter((w) => w.compound).sort((a, b) => a.origOrder - b.origOrder),
    ...working.filter((w) => !w.compound).sort((a, b) => a.origOrder - b.origOrder),
  ]

  const slots: RoutineSlot[] = arranged.map((w, order) => ({ ...w.slot, order }))
  const est = estimateMinutes(slots)
  const droppedCount = orderedSource.length - slots.length
  const keptTotalSets = slots.reduce((sum, s) => sum + s.targetSets, 0)
  const setsRemoved = originalTotalSets - keptTotalSets
  const trimmed = droppedCount > 0 || setsRemoved > 0

  const liftWord = slots.length === 1 ? 'lift' : 'lifts'
  const detail = !trimmed
    ? 'fits as planned'
    : droppedCount > 0
      ? `trimmed from ${orderedSource.length} lifts`
      : `${setsRemoved} fewer ${setsRemoved === 1 ? 'set' : 'sets'}`

  const summary = `${slots.length} ${liftWord} · about ${est} min · ${detail}`
  const name = trimmed ? `${input.routine.name} (${input.minutes} min)` : input.routine.name

  const routine: Routine = {
    id: ADHOC_ROUTINE_ID,
    name,
    isTemplate: false,
    scheduleDays: [],
    slots,
  }

  return {
    routine,
    minutes: est,
    originalMinutes,
    trimmed,
    droppedCount,
    setsRemoved,
    summary,
  }
}
