import { availableEquipment, canDo } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import type { MuscleId } from '../data/muscles'
import type { Exercise, PlanDay, RoutineSlot } from '../db/schema'
import type { ScheduleTuning } from './tuning'

export type FineTuneDaysPerWeek = 2 | 3 | 4 | 5 | 6
export type FineTuneGoalId = 'balanced' | 'upper' | 'lower' | 'strength'
export type ActiveLifterExperience = 'some' | 'experienced'

export type SplitPresetId =
  | 'upper_lower'
  | 'ppl'
  | 'body_part'
  | 'full_body'
  | 'ppl_ul'
  | 'torso_limbs'
  | 'push_pull'
  | 'lower_focus'
  | 'custom'

export type DayFocusId =
  | 'full_body'
  | 'upper'
  | 'lower'
  | 'push'
  | 'pull'
  | 'legs'
  | 'glutes_legs'
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms'
  | 'shoulders_arms'
  | 'chest_back'

export interface ExistingRoutineInput {
  splitId: SplitPresetId
  /** Sorted weekday indices (0 = Mon ... 6 = Sun), length 2..6. Never altered by the fine-tuner. */
  scheduleDays: readonly number[]
  /** Parallel to `scheduleDays`. */
  dayFocuses: readonly DayFocusId[]
  experience: ActiveLifterExperience
  /** True by default: reorder colliding consecutive days across the user's exact weekdays when needed. */
  allowSpacingReorder?: boolean
}

export interface StoredExistingRoutine {
  splitId: SplitPresetId
  scheduleDays: number[]
  dayFocuses: DayFocusId[]
  allowSpacingReorder?: boolean
}

export interface FineTuneSummary {
  splitLabel: string
  keptLine: string
  adjustments: readonly string[]
  reorderedDays: boolean
  hadOverlapConflict: boolean
  conflictDescription: string | null
  spineSwapped: boolean
}

export interface FineTuneSwap {
  dayName: string
  wantedId: string
  gotId: string | null
}

export interface FineTuneMatchedResult {
  templateId: string
  templateName: string
  days: PlanDay[]
  swaps: FineTuneSwap[]
  advice: {
    why: string
    sessionMinutes: string
    notes: readonly string[]
    fineTune: FineTuneSummary
  }
}

export interface SplitPresetSpec {
  id: SplitPresetId
  name: string
  templateName: string
  tagline: string
  validDays: readonly FineTuneDaysPerWeek[]
}

export const DAY_FOCUS_OPTIONS: readonly { id: DayFocusId; label: string }[] = [
  { id: 'full_body', label: 'Full Body' },
  { id: 'upper', label: 'Upper' },
  { id: 'lower', label: 'Lower' },
  { id: 'push', label: 'Push' },
  { id: 'pull', label: 'Pull' },
  { id: 'legs', label: 'Legs' },
  { id: 'glutes_legs', label: 'Glutes & Legs' },
  { id: 'chest', label: 'Chest' },
  { id: 'back', label: 'Back' },
  { id: 'shoulders', label: 'Shoulders' },
  { id: 'arms', label: 'Arms' },
  { id: 'shoulders_arms', label: 'Shoulders & Arms' },
  { id: 'chest_back', label: 'Chest & Back' },
]

export const DAY_FOCUS_LABELS: Record<DayFocusId, string> = Object.fromEntries(
  DAY_FOCUS_OPTIONS.map((o) => [o.id, o.label]),
) as Record<DayFocusId, string>

export const SPLIT_PRESETS: readonly SplitPresetSpec[] = [
  {
    id: 'upper_lower',
    name: 'Upper / Lower',
    templateName: 'Upper/Lower',
    tagline: 'Splits upper body and lower body across the week.',
    validDays: [2, 3, 4, 5, 6],
  },
  {
    id: 'ppl',
    name: 'Push / Pull / Legs',
    templateName: 'Push/Pull/Legs',
    tagline: 'Separates pushing, pulling, and leg work.',
    validDays: [3, 5, 6],
  },
  {
    id: 'body_part',
    name: 'Body Part Split',
    templateName: 'Body Part Split',
    tagline: 'Focuses each workout on one main muscle area.',
    validDays: [4, 5],
  },
  {
    id: 'full_body',
    name: 'Full Body',
    templateName: 'Full Body',
    tagline: 'Works both upper and lower muscles each gym visit.',
    validDays: [2, 3, 4],
  },
  {
    id: 'ppl_ul',
    name: 'Push / Pull / Legs + Upper / Lower',
    templateName: 'Push/Pull/Legs + Upper/Lower',
    tagline: 'Pairs dedicated push pull leg days with upper and lower sessions.',
    validDays: [5],
  },
  {
    id: 'torso_limbs',
    name: 'Chest & Back / Shoulders & Arms / Legs',
    templateName: 'Chest & Back / Shoulders & Arms / Legs',
    tagline: 'Pairs chest with back and keeps arms on their own day.',
    validDays: [3, 4, 6],
  },
  {
    id: 'push_pull',
    name: 'Push / Pull',
    templateName: 'Push/Pull',
    tagline: 'Pairs quads with pressing and hinges with pulling.',
    validDays: [4],
  },
  {
    id: 'lower_focus',
    name: 'Lower & Glute Focus',
    templateName: 'Lower & Glute Focus',
    tagline: 'Spreads squats, hinges, and glutes around steady upper work.',
    validDays: [3, 4, 5],
  },
  {
    id: 'custom',
    name: 'Pick each day myself',
    templateName: 'Custom Split',
    tagline: 'Set what you train on each gym day.',
    validDays: [2, 3, 4, 5, 6],
  },
]

const PRESET_BY_ID: ReadonlyMap<SplitPresetId, SplitPresetSpec> = new Map(SPLIT_PRESETS.map((p) => [p.id, p]))
const WEEKDAY_LONG = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
const DEFAULT_WEEKDAYS_BY_COUNT: Record<FineTuneDaysPerWeek, readonly number[]> = {
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 4, 5],
  6: [0, 1, 2, 3, 4, 5],
}

export function splitPresetById(id: SplitPresetId): SplitPresetSpec {
  return PRESET_BY_ID.get(id) ?? PRESET_BY_ID.get('custom')!
}

export function presetsForDayCount(days: number): SplitPresetSpec[] {
  const clamped = Math.max(2, Math.min(6, Math.round(days))) as FineTuneDaysPerWeek
  return SPLIT_PRESETS.filter((p) => p.validDays.includes(clamped))
}

export function defaultSplitForDayCount(days: number): SplitPresetId {
  if (days <= 3) return 'full_body'
  if (days === 4) return 'upper_lower'
  if (days === 5) return 'ppl_ul'
  return 'ppl'
}

export function defaultWeekdaysForCount(days: number): number[] {
  const clamped = Math.max(2, Math.min(6, Math.round(days))) as FineTuneDaysPerWeek
  return [...DEFAULT_WEEKDAYS_BY_COUNT[clamped]]
}

export function defaultFocusesForSplit(splitId: SplitPresetId, days: number): DayFocusId[] {
  const count = Math.max(2, Math.min(6, Math.round(days)))
  switch (splitId) {
    case 'full_body':
      return Array.from({ length: count }, () => 'full_body')
    case 'upper_lower':
      if (count === 3) return ['upper', 'lower', 'full_body']
      return Array.from({ length: count }, (_, i) => (i % 2 === 0 ? 'upper' : 'lower'))
    case 'ppl':
      if (count === 3) return ['pull', 'push', 'legs']
      if (count === 5) return ['pull', 'push', 'legs', 'pull', 'push']
      return ['pull', 'push', 'legs', 'pull', 'push', 'legs']
    case 'body_part':
      if (count === 4) return ['back', 'chest', 'legs', 'shoulders_arms']
      return ['chest', 'back', 'shoulders', 'legs', 'arms']
    case 'ppl_ul':
      return ['pull', 'push', 'legs', 'upper', 'lower']
    case 'torso_limbs':
      if (count === 3) return ['chest_back', 'shoulders_arms', 'legs']
      if (count === 4) return ['chest_back', 'legs', 'chest_back', 'shoulders_arms']
      return ['legs', 'chest_back', 'shoulders_arms', 'legs', 'chest_back', 'shoulders_arms']
    case 'push_pull':
      return ['push', 'pull', 'push', 'pull']
    case 'lower_focus':
      if (count === 3) return ['glutes_legs', 'upper', 'legs']
      if (count === 4) return ['glutes_legs', 'upper', 'legs', 'glutes_legs']
      return ['glutes_legs', 'upper', 'legs', 'upper', 'glutes_legs']
    case 'custom': {
      const cycle: readonly DayFocusId[] = count <= 3 ? ['upper', 'lower', 'full_body'] : ['chest', 'back', 'legs', 'shoulders', 'arms', 'upper']
      return Array.from({ length: count }, (_, i) => cycle[i % cycle.length])
    }
  }
}

export function describeDayFocus(focus: DayFocusId): string {
  return DAY_FOCUS_LABELS[focus]
}

// ---------------------------------------------------------------------------
// 12-Bucket Fractional Demand Vectors & Cyclic 24h Overlap Optimizer
// ---------------------------------------------------------------------------

type DemandBucket =
  | 'chest'
  | 'back'
  | 'frontDelt'
  | 'sideDelt'
  | 'rearDelt'
  | 'triceps'
  | 'biceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'lowerBack'
  | 'coreCalves'

type DemandVector = Partial<Record<DemandBucket, number>>

const BUCKETS: readonly DemandBucket[] = [
  'chest',
  'back',
  'frontDelt',
  'sideDelt',
  'rearDelt',
  'triceps',
  'biceps',
  'quads',
  'hamstrings',
  'glutes',
  'lowerBack',
  'coreCalves',
]

function demandVector(focus: DayFocusId, splitId?: SplitPresetId): DemandVector {
  switch (focus) {
    case 'chest':
      return { chest: 1, frontDelt: 0.5, triceps: 0.5 }
    case 'back':
      return { back: 1, biceps: 0.5, rearDelt: 0.5, lowerBack: 0.8 }
    case 'shoulders':
      return { sideDelt: 1, frontDelt: 0.5, rearDelt: 0.5, triceps: 0.5 }
    case 'arms':
      return { triceps: 1, biceps: 1 }
    case 'shoulders_arms':
      return { sideDelt: 1, frontDelt: 0.5, rearDelt: 0.5, triceps: 1, biceps: 1 }
    case 'chest_back':
      return { chest: 1, back: 1, frontDelt: 0.5, rearDelt: 0.5, triceps: 0.5, biceps: 0.5, lowerBack: 0.8 }
    case 'push':
      return splitId === 'push_pull'
        ? { chest: 1, frontDelt: 0.5, sideDelt: 1, triceps: 0.5, quads: 1, glutes: 0.5, lowerBack: 0.7 }
        : { chest: 1, frontDelt: 0.5, sideDelt: 1, triceps: 0.5 }
    case 'pull':
      return splitId === 'push_pull'
        ? { back: 1, biceps: 0.5, rearDelt: 0.5, hamstrings: 1, glutes: 0.5, lowerBack: 0.8 }
        : { back: 1, biceps: 0.5, rearDelt: 0.5, lowerBack: 0.8 }
    case 'legs':
      return { quads: 1, hamstrings: 1, glutes: 0.5, lowerBack: 0.8, coreCalves: 1 }
    case 'glutes_legs':
      return { glutes: 1, quads: 1, hamstrings: 1, lowerBack: 0.8, coreCalves: 0.5 }
    case 'upper':
      // Upper defaults to chest-supported rowing so Upper <-> Lower stays clean.
      return { chest: 1, back: 1, frontDelt: 0.5, sideDelt: 1, rearDelt: 0.5, triceps: 0.5, biceps: 0.5, lowerBack: 0.3 }
    case 'lower':
      return { quads: 1, hamstrings: 1, glutes: 0.8, lowerBack: 0.8, coreCalves: 1 }
    case 'full_body':
      return {
        chest: 0.85,
        back: 0.85,
        frontDelt: 0.5,
        sideDelt: 0.5,
        triceps: 0.5,
        biceps: 0.5,
        quads: 0.85,
        hamstrings: 0.85,
        glutes: 0.6,
        lowerBack: 0.8,
      }
  }
}

function transitionConflictCost(a: DayFocusId, b: DayFocusId, gapDays: number, splitId?: SplitPresetId): number {
  if (gapDays >= 3) return 0
  const va = demandVector(a, splitId)
  const vb = demandVector(b, splitId)
  let cost = 0

  if (gapDays === 1) {
    if (a === b) cost += 80
    for (let i = 0; i < BUCKETS.length; i++) {
      const m = BUCKETS[i]
      if (m === 'lowerBack') continue
      const da = va[m] ?? 0
      const db = vb[m] ?? 0
      if (da >= 0.85 && db >= 0.85) cost += 100
      else if (da >= 0.85 && db >= 0.45) cost += 60
      else if (da >= 0.45 && db >= 0.85) cost += 45
      else if (da >= 0.45 && db >= 0.45) cost += 25
    }
    if ((va.lowerBack ?? 0) >= 0.7 && (vb.lowerBack ?? 0) >= 0.7) {
      cost += 50
    }
    return cost
  }

  // 48 h gap: heavy primary/axial repeats still carry meaningful cost.
  for (let i = 0; i < BUCKETS.length; i++) {
    const m = BUCKETS[i]
    if (m === 'lowerBack') continue
    if ((va[m] ?? 0) >= 0.85 && (vb[m] ?? 0) >= 0.85) cost += 25
  }
  if ((va.lowerBack ?? 0) >= 0.75 && (vb.lowerBack ?? 0) >= 0.75) {
    cost += 25
  }
  return cost
}

export interface OverlapPair {
  dayA: number
  dayB: number
  focusA: DayFocusId
  focusB: DayFocusId
  gapDays: number
  severity: 'high' | 'moderate'
  reason: string
}

export interface ConflictReport {
  totalCost: number
  pairs: readonly OverlapPair[]
  primaryDescription: string | null
}

function describeTransitionConflict(a: DayFocusId, b: DayFocusId, splitId?: SplitPresetId): { severity: 'high' | 'moderate'; reason: string } | null {
  if (a === b && a === 'full_body') {
    return { severity: 'moderate', reason: 'Full body days touch back to back' }
  }
  if (a === b) {
    return { severity: 'high', reason: `${DAY_FOCUS_LABELS[a]} repeats on back to back days` }
  }
  const hasPush = (f: DayFocusId) => f === 'chest' || f === 'push' || f === 'shoulders' || f === 'chest_back' || f === 'upper'
  const hasPull = (f: DayFocusId) => f === 'back' || f === 'pull' || f === 'chest_back' || f === 'upper'
  const hasLower = (f: DayFocusId) => f === 'legs' || f === 'lower' || f === 'glutes_legs' || (splitId === 'push_pull' && (f === 'push' || f === 'pull'))

  if ((a === 'chest' && b === 'shoulders') || (a === 'shoulders' && b === 'chest')) {
    return { severity: 'high', reason: 'Chest and shoulders overlap on back to back days' }
  }
  if ((a === 'arms' || a === 'shoulders_arms') && (b === 'chest' || b === 'push' || b === 'chest_back')) {
    return { severity: 'high', reason: 'Arms right before pressing can tire elbows and shoulders' }
  }
  if ((a === 'chest' || a === 'push') && (b === 'arms' || b === 'shoulders_arms')) {
    return { severity: 'high', reason: 'Pressing right before arms leaves triceps already tired' }
  }
  if ((a === 'arms' || a === 'shoulders_arms') && (b === 'back' || b === 'pull')) {
    return { severity: 'high', reason: 'Arms right before back leaves biceps and grip already tired' }
  }
  if ((a === 'back' || a === 'pull') && (b === 'arms' || b === 'shoulders_arms')) {
    return { severity: 'high', reason: 'Back right before arms tires biceps before curls' }
  }
  if (a === 'shoulders' && b === 'arms') {
    return { severity: 'moderate', reason: 'Shoulders right before arms touches triceps twice in 24 hours' }
  }
  if (
    ((a === 'pull' || a === 'back') && (b === 'legs' || b === 'lower' || b === 'glutes_legs')) ||
    ((b === 'pull' || b === 'back') && (a === 'legs' || a === 'lower' || a === 'glutes_legs'))
  ) {
    return { severity: 'high', reason: 'Heavy back pulling and legs meet on back to back days' }
  }
  if (hasPush(a) && hasPush(b)) {
    return { severity: 'high', reason: 'Upper pressing muscles repeat on back to back days' }
  }
  if (hasPull(a) && hasPull(b)) {
    return { severity: 'high', reason: 'Pulling and biceps repeat on back to back days' }
  }
  if (hasLower(a) && hasLower(b)) {
    return { severity: 'high', reason: 'Lower body work repeats on back to back days' }
  }
  if (a === 'full_body' || b === 'full_body') {
    return { severity: 'high', reason: 'Full body sits next to heavy focused work' }
  }
  return null
}

/**
 * Evaluates consecutive 24 h (including Sun -> Mon wrap-around) and close 48 h overlap
 * across a weekday schedule while NEVER altering the chosen weekdays.
 */
export function detectAdjacentConflicts(
  scheduleDays: readonly number[],
  dayFocuses: readonly DayFocusId[],
  splitId?: SplitPresetId,
): ConflictReport {
  const n = Math.min(scheduleDays.length, dayFocuses.length)
  if (n < 2) return { totalCost: 0, pairs: [], primaryDescription: null }
  const pairs: OverlapPair[] = []
  let totalCost = 0

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const dayA = scheduleDays[i]
    const dayB = scheduleDays[j]
    const gap = (dayB - dayA + 7) % 7 || 7
    const cost = transitionConflictCost(dayFocuses[i], dayFocuses[j], gap, splitId)
    totalCost += cost
    if (gap === 1) {
      const desc = describeTransitionConflict(dayFocuses[i], dayFocuses[j], splitId)
      if (desc && cost >= 45) {
        pairs.push({
          dayA,
          dayB,
          focusA: dayFocuses[i],
          focusB: dayFocuses[j],
          gapDays: gap,
          severity: desc.severity,
          reason: desc.reason,
        })
      }
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (dayFocuses[i] !== dayFocuses[j]) continue
      const diff = (scheduleDays[j] - scheduleDays[i] + 7) % 7
      const minGap = Math.min(diff, 7 - diff)
      if (minGap === 1) totalCost += 80
      else if (minGap === 2) totalCost += 20
    }
  }

  const primaryDescription = pairs[0]?.reason ?? null
  return { totalCost, pairs, primaryDescription }
}

function uniquePermutations(items: readonly DayFocusId[]): DayFocusId[][] {
  const counts = new Map<DayFocusId, number>()
  for (const x of items) counts.set(x, (counts.get(x) ?? 0) + 1)
  const keys = [...counts.keys()]
  const res: DayFocusId[][] = []
  const current: DayFocusId[] = []

  const dfs = () => {
    if (current.length === items.length) {
      res.push([...current])
      return
    }
    for (const k of keys) {
      const c = counts.get(k) ?? 0
      if (c === 0) continue
      counts.set(k, c - 1)
      current.push(k)
      dfs()
      current.pop()
      counts.set(k, c)
    }
  }
  dfs()
  return res
}

function scheduleConflictObjective(
  scheduleDays: readonly number[],
  focuses: readonly DayFocusId[],
  splitId?: SplitPresetId,
): number {
  const report = detectAdjacentConflicts(scheduleDays, focuses, splitId)
  return report.totalCost
}

export interface OptimizedScheduleResult {
  orderedFocuses: DayFocusId[]
  reordered: boolean
  originalReport: ConflictReport
  finalReport: ConflictReport
}

/**
 * Exhaustive global multiset-permutation search on Z_7 (Mon=0..Sun=6).
 * Preserves `scheduleDays` strictly and ONLY reorders focuses when doing so
 * strictly lowers physiological recovery conflict cost (>= 20 points).
 */
export function optimizeDayFocusOrder(
  scheduleDays: readonly number[],
  dayFocuses: readonly DayFocusId[],
  splitId?: SplitPresetId,
): OptimizedScheduleResult {
  const original = [...dayFocuses]
  const originalReport = detectAdjacentConflicts(scheduleDays, original, splitId)
  if (scheduleDays.length < 2 || dayFocuses.length < 2) {
    return { orderedFocuses: original, reordered: false, originalReport, finalReport: originalReport }
  }

  const perms = uniquePermutations(original)
  let best = original
  let bestConflict = originalReport.totalCost
  let bestScore = bestConflict

  for (const perm of perms) {
    const conflict = scheduleConflictObjective(scheduleDays, perm, splitId)
    let swaps = 0
    for (let i = 0; i < perm.length; i++) {
      if (perm[i] !== original[i]) swaps += 1
    }
    const isBetterConflict = conflict + 1e-6 < bestConflict
    const sameConflictFewerSwaps = Math.abs(conflict - bestConflict) < 1e-6 && swaps * 0.01 < bestScore - bestConflict
    if (isBetterConflict) {
      best = perm
      bestConflict = conflict
      bestScore = conflict + swaps * 0.01
    } else if (sameConflictFewerSwaps) {
      best = perm
      bestScore = conflict + swaps * 0.01
    }
  }

  // Only disturb the user's chosen day order when it removes real recovery overlap.
  if (originalReport.totalCost - bestConflict < 20) {
    return { orderedFocuses: original, reordered: false, originalReport, finalReport: originalReport }
  }

  const reordered = best.some((f, idx) => f !== original[idx])
  const finalReport = detectAdjacentConflicts(scheduleDays, best, splitId)
  return { orderedFocuses: best, reordered, originalReport, finalReport }
}

// ---------------------------------------------------------------------------
// Spine-Sparing Adjacency Helpers & Research Blueprints
// ---------------------------------------------------------------------------

function isPullOrBackDay(f: DayFocusId): boolean {
  return f === 'pull' || f === 'back' || f === 'chest_back'
}

function isHeavyLowerOrFullDay(f: DayFocusId): boolean {
  return f === 'legs' || f === 'lower' || f === 'glutes_legs' || f === 'full_body'
}

function hasConsecutivePullAndLegs(scheduleDays: readonly number[], focuses: readonly DayFocusId[], index: number): boolean {
  const n = scheduleDays.length
  if (n < 2) return false
  const prevIdx = (index - 1 + n) % n
  const nextIdx = (index + 1) % n
  const gapPrev = (scheduleDays[index] - scheduleDays[prevIdx] + 7) % 7 || 7
  const gapNext = (scheduleDays[nextIdx] - scheduleDays[index] + 7) % 7 || 7
  const cur = focuses[index]
  if (!isPullOrBackDay(cur)) return false
  return (gapPrev === 1 && isHeavyLowerOrFullDay(focuses[prevIdx])) || (gapNext === 1 && isHeavyLowerOrFullDay(focuses[nextIdx]))
}

function hasConsecutiveLowerBefore(scheduleDays: readonly number[], focuses: readonly DayFocusId[], index: number): boolean {
  const n = scheduleDays.length
  if (n < 2) return false
  const prevIdx = (index - 1 + n) % n
  const gapPrev = (scheduleDays[index] - scheduleDays[prevIdx] + 7) % 7 || 7
  return gapPrev === 1 && isHeavyLowerOrFullDay(focuses[index]) && isHeavyLowerOrFullDay(focuses[prevIdx])
}

interface SlotBlueprint {
  readonly lifts: readonly string[]
  readonly targetSets: number
  readonly repMin: number
  readonly repMax: number
  readonly restSeconds: number
  readonly role: 'opener' | 'compound' | 'isolation' | 'calf_core'
}

const s = (
  lifts: readonly string[],
  targetSets: number,
  [repMin, repMax]: readonly [number, number],
  restSeconds: number,
  role: SlotBlueprint['role'],
): SlotBlueprint => ({ lifts, targetSets, repMin, repMax, restSeconds, role })

// Common multi-equipment chains sharing primaryMuscles[0] (strictly verified against src/data/lifts.ts).
const SQUAT_LIFT = ['barbell_back_squat', 'smith_machine_squat', 'barbell_front_squat', 'leg_press', 'dumbbell_goblet_squat', 'bodyweight_split_squat']
const LOW_AXIAL_QUAD_LIFT = ['leg_press', 'dumbbell_bulgarian_split_squat', 'smith_machine_squat', 'dumbbell_goblet_squat', 'bodyweight_split_squat']
const HINGE_LIFT = ['barbell_romanian_deadlift', 'dumbbell_romanian_deadlift', 'barbell_deadlift', 'seated_leg_curl']
const DEADLIFT_LIFT = ['barbell_deadlift', 'barbell_romanian_deadlift', 'dumbbell_romanian_deadlift', 'seated_leg_curl']
const LEG_CURL_LIFT = ['seated_leg_curl', 'dumbbell_romanian_deadlift', 'barbell_romanian_deadlift']
const LEG_EXT_LIFT = ['leg_extension', 'dumbbell_goblet_squat', 'bodyweight_split_squat']
const THRUST_LIFT = ['barbell_hip_thrust', 'dumbbell_hip_thrust', 'glute_bridge', 'single_leg_glute_bridge']
const GLUTE_ASSIST_LIFT = ['cable_glute_kickback', 'single_leg_glute_bridge', 'glute_bridge']
const CALF_LIFT = ['standing_calf_raise', 'dumbbell_calf_raise', 'barbell_calf_raise', 'bodyweight_calf_raise']
const FLAT_PRESS_LIFT = ['barbell_bench_press', 'dumbbell_bench_press', 'machine_chest_press', 'push_up']
const INCLINE_PRESS_LIFT = ['dumbbell_incline_bench_press', 'barbell_incline_bench_press', 'machine_chest_press', 'push_up']
const CHEST_FLY_LIFT = ['cable_chest_fly', 'pec_deck_fly', 'dumbbell_bench_press', 'push_up']
const PEC_DECK_LIFT = ['pec_deck_fly', 'cable_chest_fly', 'dumbbell_bench_press', 'push_up']
const OHP_LIFT = ['barbell_overhead_press', 'dumbbell_shoulder_press', 'machine_shoulder_press', 'pike_push_up']
const DB_OHP_LIFT = ['dumbbell_shoulder_press', 'machine_shoulder_press', 'barbell_overhead_press', 'pike_push_up']
const LAT_RAISE_LIFT = ['dumbbell_lateral_raise', 'cable_lateral_raise', 'pike_push_up']
const CABLE_LAT_LIFT = ['cable_lateral_raise', 'dumbbell_lateral_raise', 'pike_push_up']
const AXIAL_ROW_LIFT = ['barbell_bent_over_row', 'dumbbell_chest_supported_row', 'cable_seated_row', 'prone_y_raise']
const SUPPORTED_ROW_LIFT = ['dumbbell_chest_supported_row', 'cable_seated_row', 'barbell_bent_over_row', 'prone_y_raise']
const CABLE_ROW_LIFT = ['cable_seated_row', 'dumbbell_chest_supported_row', 'barbell_bent_over_row', 'prone_y_raise']
const PULLDOWN_LIFT = ['lat_pulldown', 'pull_up', 'assisted_pull_up', 'dumbbell_one_arm_row']
const PULLUP_LIFT = ['pull_up', 'lat_pulldown', 'assisted_pull_up', 'dumbbell_one_arm_row']
const CHINUP_LIFT = ['chin_up', 'lat_pulldown', 'pull_up', 'dumbbell_one_arm_row']
const ONE_ARM_ROW_LIFT = ['dumbbell_one_arm_row', 'lat_pulldown', 'pull_up', 'barbell_underhand_row']
const REAR_DELT_LIFT = ['reverse_pec_deck_fly', 'cable_face_pull', 'dumbbell_reverse_fly', 'prone_y_raise']
const FACE_PULL_LIFT = ['cable_face_pull', 'dumbbell_reverse_fly', 'reverse_pec_deck_fly', 'prone_y_raise']
const TRI_OH_LIFT = ['dumbbell_overhead_triceps_extension', 'barbell_skullcrusher', 'cable_triceps_pushdown', 'barbell_close_grip_bench_press']
const TRI_PUSH_LIFT = ['cable_triceps_pushdown', 'dumbbell_overhead_triceps_extension', 'barbell_skullcrusher', 'barbell_close_grip_bench_press']
const CLOSE_GRIP_LIFT = ['barbell_close_grip_bench_press', 'barbell_skullcrusher', 'dumbbell_overhead_triceps_extension', 'cable_triceps_pushdown']
const BI_MAIN_LIFT = ['ez_bar_curl', 'barbell_curl', 'dumbbell_curl', 'cable_curl']
const BI_DB_LIFT = ['dumbbell_curl', 'ez_bar_curl', 'barbell_curl', 'cable_curl']
const BI_HAMMER_LIFT = ['dumbbell_hammer_curl', 'dumbbell_curl', 'cable_curl', 'barbell_curl']
const CORE_CRUNCH_LIFT = ['cable_crunch', 'crunch', 'lying_leg_raise', 'hanging_leg_raise']
const CORE_RAISE_LIFT = ['hanging_leg_raise', 'lying_leg_raise', 'crunch']
const LOWER_BACK_ISO_LIFT = ['back_extension', 'floor_back_extension', 'barbell_good_morning']

function dayBlueprintsFor(
  focus: DayFocusId,
  occurrence: number,
  splitId: SplitPresetId,
  spineSparePull: boolean,
  lowAxialDay: boolean,
): readonly SlotBlueprint[] {
  const rowLift = spineSparePull ? SUPPORTED_ROW_LIFT : AXIAL_ROW_LIFT
  const alt = occurrence % 2 === 1

  switch (focus) {
    case 'full_body': {
      const mod = occurrence % 4
      if (mod === 0) {
        return [
          s(lowAxialDay ? LOW_AXIAL_QUAD_LIFT : SQUAT_LIFT, 3, [6, 10], 180, 'opener'),
          s(FLAT_PRESS_LIFT, 3, [6, 10], 150, 'compound'),
          s(SUPPORTED_ROW_LIFT, 3, [8, 12], 120, 'compound'),
          s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
          s(LAT_RAISE_LIFT, 3, [10, 15], 75, 'isolation'),
          s(CALF_LIFT, 3, [10, 15], 75, 'calf_core'),
        ]
      }
      if (mod === 1) {
        return [
          s(lowAxialDay ? LEG_CURL_LIFT : HINGE_LIFT, 3, [6, 10], 150, 'opener'),
          s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
          s(PULLDOWN_LIFT, 3, [8, 12], 120, 'compound'),
          s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'compound'),
          s(TRI_OH_LIFT, 2, [10, 15], 90, 'isolation'),
          s(CORE_CRUNCH_LIFT, 3, [12, 20], 75, 'calf_core'),
        ]
      }
      if (mod === 2) {
        return [
          s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'opener'),
          s(OHP_LIFT, 3, [6, 10], 150, 'compound'),
          s(CABLE_ROW_LIFT, 3, [8, 12], 120, 'compound'),
          s(THRUST_LIFT, 3, [8, 12], 120, 'compound'),
          s(BI_DB_LIFT, 2, [8, 12], 90, 'isolation'),
          s(PEC_DECK_LIFT, 2, [10, 15], 90, 'isolation'),
        ]
      }
      return [
        s(LEG_EXT_LIFT, 3, [10, 15], 90, 'opener'),
        s(FLAT_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
        s(CHINUP_LIFT, 3, [6, 10], 150, 'compound'),
        s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
        s(FACE_PULL_LIFT, 3, [10, 15], 75, 'isolation'),
        s(CORE_RAISE_LIFT, 3, [8, 12], 90, 'calf_core'),
      ]
    }
    case 'upper':
      if (!alt) {
        return [
          s(FLAT_PRESS_LIFT, 3, [6, 10], 180, 'opener'),
          s(SUPPORTED_ROW_LIFT, 3, [8, 12], 120, 'compound'),
          s(DB_OHP_LIFT, 3, [8, 12], 120, 'compound'),
          s(PULLDOWN_LIFT, 3, [8, 12], 120, 'compound'),
          s(TRI_PUSH_LIFT, 2, [10, 15], 90, 'isolation'),
          s(BI_DB_LIFT, 2, [8, 12], 90, 'isolation'),
        ]
      }
      return [
        s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'opener'),
        s(PULLUP_LIFT, 3, [6, 10], 150, 'compound'),
        s(CABLE_ROW_LIFT, 3, [8, 12], 120, 'compound'),
        s(LAT_RAISE_LIFT, 3, [10, 15], 75, 'isolation'),
        s(FACE_PULL_LIFT, 3, [10, 15], 75, 'isolation'),
        s(TRI_OH_LIFT, 2, [10, 15], 90, 'isolation'),
      ]
    case 'lower':
      if (!alt) {
        return [
          s(lowAxialDay ? LOW_AXIAL_QUAD_LIFT : SQUAT_LIFT, 3, [6, 10], 180, 'opener'),
          s(THRUST_LIFT, 3, [8, 12], 120, 'compound'),
          s(LEG_EXT_LIFT, 3, [10, 15], 90, 'isolation'),
          s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
          s(CALF_LIFT, 3, [10, 15], 90, 'calf_core'),
          s(CORE_CRUNCH_LIFT, 3, [10, 15], 90, 'calf_core'),
        ]
      }
      return [
        s(lowAxialDay ? THRUST_LIFT : HINGE_LIFT, 3, [6, 10], 150, 'opener'),
        s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'compound'),
        s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
        s(LEG_EXT_LIFT, 2, [10, 15], 90, 'isolation'),
        s(CALF_LIFT, 3, [10, 15], 75, 'calf_core'),
        s(CORE_RAISE_LIFT, 3, [8, 12], 90, 'calf_core'),
      ]
    case 'glutes_legs':
      if (!alt) {
        return [
          s(lowAxialDay ? LOW_AXIAL_QUAD_LIFT : SQUAT_LIFT, 3, [6, 10], 180, 'opener'),
          s(THRUST_LIFT, 3, [8, 12], 120, 'compound'),
          s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
          s(LEG_EXT_LIFT, 2, [10, 15], 90, 'isolation'),
          s(GLUTE_ASSIST_LIFT, 3, [10, 15], 90, 'isolation'),
          s(CALF_LIFT, 3, [10, 15], 90, 'calf_core'),
        ]
      }
      return [
        s(THRUST_LIFT, 3, [8, 12], 150, 'opener'),
        s(lowAxialDay ? LOW_AXIAL_QUAD_LIFT : HINGE_LIFT, 3, [6, 10], 150, 'compound'),
        s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'compound'),
        s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
        s(GLUTE_ASSIST_LIFT, 2, [10, 15], 90, 'isolation'),
        s(CORE_RAISE_LIFT, 3, [8, 12], 90, 'calf_core'),
      ]
    case 'push':
      if (splitId === 'push_pull') {
        if (!alt) {
          return [
            s(lowAxialDay ? LOW_AXIAL_QUAD_LIFT : SQUAT_LIFT, 3, [6, 10], 180, 'opener'),
            s(FLAT_PRESS_LIFT, 3, [6, 10], 150, 'compound'),
            s(DB_OHP_LIFT, 3, [8, 12], 120, 'compound'),
            s(LEG_EXT_LIFT, 3, [10, 15], 90, 'isolation'),
            s(TRI_PUSH_LIFT, 3, [10, 15], 90, 'isolation'),
            s(CALF_LIFT, 3, [10, 15], 90, 'calf_core'),
          ]
        }
        return [
          s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'opener'),
          s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'compound'),
          s(OHP_LIFT, 3, [6, 10], 150, 'compound'),
          s(PEC_DECK_LIFT, 3, [10, 15], 90, 'isolation'),
          s(CABLE_LAT_LIFT, 3, [10, 15], 75, 'isolation'),
          s(TRI_OH_LIFT, 3, [10, 15], 90, 'isolation'),
        ]
      }
      if (!alt) {
        return [
          s(FLAT_PRESS_LIFT, 3, [6, 10], 180, 'opener'),
          s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
          s(CHEST_FLY_LIFT, 3, [10, 15], 90, 'isolation'),
          s(LAT_RAISE_LIFT, 3, [10, 15], 75, 'isolation'),
          s(TRI_OH_LIFT, 3, [10, 15], 90, 'isolation'),
          s(CORE_CRUNCH_LIFT, 2, [12, 20], 75, 'calf_core'),
        ]
      }
      return [
        s(OHP_LIFT, 3, [6, 10], 150, 'opener'),
        s(FLAT_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
        s(PEC_DECK_LIFT, 3, [10, 15], 90, 'isolation'),
        s(CABLE_LAT_LIFT, 3, [10, 15], 75, 'isolation'),
        s(TRI_PUSH_LIFT, 3, [10, 15], 90, 'isolation'),
      ]
    case 'pull':
      if (splitId === 'push_pull') {
        if (!alt) {
          return [
            s(PULLDOWN_LIFT, 3, [8, 12], 120, 'opener'),
            s(SUPPORTED_ROW_LIFT, 3, [8, 12], 120, 'compound'),
            s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
            s(THRUST_LIFT, 3, [8, 12], 120, 'compound'),
            s(BI_MAIN_LIFT, 3, [8, 12], 90, 'isolation'),
            s(CORE_CRUNCH_LIFT, 3, [10, 15], 90, 'calf_core'),
          ]
        }
        return [
          s(lowAxialDay ? LEG_CURL_LIFT : HINGE_LIFT, 3, [6, 10], 150, 'opener'),
          s(rowLift, 3, [8, 12], 120, 'compound'),
          s(PULLUP_LIFT, 3, [6, 10], 150, 'compound'),
          s(REAR_DELT_LIFT, 3, [10, 15], 75, 'isolation'),
          s(BI_HAMMER_LIFT, 3, [8, 12], 90, 'isolation'),
          s(CORE_RAISE_LIFT, 3, [8, 12], 90, 'calf_core'),
        ]
      }
      if (!alt) {
        return [
          s(PULLUP_LIFT, 3, [6, 10], 150, 'opener'),
          s(rowLift, 3, [8, 12], 120, 'compound'),
          s(ONE_ARM_ROW_LIFT, 3, [8, 12], 120, 'compound'),
          s(REAR_DELT_LIFT, 3, [10, 15], 75, 'isolation'),
          s(BI_MAIN_LIFT, 3, [8, 12], 90, 'isolation'),
        ]
      }
      return [
        s(rowLift, 3, [6, 10], 150, 'opener'),
        s(PULLDOWN_LIFT, 3, [8, 12], 120, 'compound'),
        s(CABLE_ROW_LIFT, 3, [8, 12], 120, 'compound'),
        s(FACE_PULL_LIFT, 3, [10, 15], 75, 'isolation'),
        s(BI_HAMMER_LIFT, 3, [8, 12], 90, 'isolation'),
        s(CORE_RAISE_LIFT, 2, [8, 12], 90, 'calf_core'),
      ]
    case 'legs':
      if (!alt) {
        return [
          s(lowAxialDay ? LOW_AXIAL_QUAD_LIFT : SQUAT_LIFT, 3, [6, 10], 180, 'opener'),
          s(lowAxialDay ? LEG_CURL_LIFT : HINGE_LIFT, 3, [8, 12], 150, 'compound'),
          s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'compound'),
          s(LEG_EXT_LIFT, 3, [10, 15], 90, 'isolation'),
          s(CALF_LIFT, 3, [10, 15], 90, 'calf_core'),
          s(CORE_CRUNCH_LIFT, 2, [10, 15], 90, 'calf_core'),
        ]
      }
      return [
        s(lowAxialDay ? THRUST_LIFT : DEADLIFT_LIFT, 3, [5, 8], 180, 'opener'),
        s(LOW_AXIAL_QUAD_LIFT, 3, [8, 12], 120, 'compound'),
        s(LEG_CURL_LIFT, 3, [10, 15], 90, 'isolation'),
        s(lowAxialDay ? GLUTE_ASSIST_LIFT : THRUST_LIFT, 3, [8, 12], 120, 'compound'),
        s(CALF_LIFT, 3, [10, 15], 90, 'calf_core'),
        s(CORE_RAISE_LIFT, 2, [8, 12], 90, 'calf_core'),
      ]
    case 'chest':
      return [
        s(FLAT_PRESS_LIFT, 3, [6, 10], 180, 'opener'),
        s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
        s(CHEST_FLY_LIFT, 3, [10, 15], 90, 'isolation'),
        s(PEC_DECK_LIFT, 2, [10, 15], 90, 'isolation'),
        s(CORE_CRUNCH_LIFT, 2, [12, 20], 75, 'calf_core'),
      ]
    case 'back':
      return [
        s(PULLDOWN_LIFT, 3, [8, 12], 120, 'opener'),
        s(rowLift, 3, [6, 10], 150, 'compound'),
        s(CABLE_ROW_LIFT, 3, [8, 12], 120, 'compound'),
        s(FACE_PULL_LIFT, 3, [10, 15], 75, 'isolation'),
        s(LOWER_BACK_ISO_LIFT, 2, [10, 15], 90, 'calf_core'),
      ]
    case 'shoulders':
      // Front delts get plenty from Chest pressing; skip front raises and focus on side and rear delts.
      return [
        s(DB_OHP_LIFT, 3, [8, 12], 120, 'opener'),
        s(LAT_RAISE_LIFT, 3, [10, 15], 75, 'isolation'),
        s(CABLE_LAT_LIFT, 3, [10, 15], 75, 'isolation'),
        s(REAR_DELT_LIFT, 3, [10, 15], 75, 'isolation'),
      ]
    case 'arms':
      // Includes bridge compounds (close grip bench & chin up) for a light second weekly upper touch.
      return [
        s(CLOSE_GRIP_LIFT, 3, [6, 10], 150, 'opener'),
        s(CHINUP_LIFT, 3, [6, 10], 120, 'compound'),
        s(TRI_OH_LIFT, 3, [10, 15], 90, 'isolation'),
        s(BI_MAIN_LIFT, 3, [8, 12], 90, 'isolation'),
        s(TRI_PUSH_LIFT, 2, [10, 15], 90, 'isolation'),
        s(BI_HAMMER_LIFT, 2, [8, 12], 90, 'isolation'),
      ]
    case 'shoulders_arms':
      return [
        s(DB_OHP_LIFT, 3, [8, 12], 120, 'opener'),
        s(LAT_RAISE_LIFT, 3, [10, 15], 75, 'isolation'),
        s(TRI_OH_LIFT, 3, [10, 15], 90, 'isolation'),
        s(BI_MAIN_LIFT, 3, [8, 12], 90, 'isolation'),
        s(TRI_PUSH_LIFT, 2, [10, 15], 90, 'isolation'),
        s(BI_HAMMER_LIFT, 2, [8, 12], 90, 'isolation'),
      ]
    case 'chest_back':
      if (!alt) {
        return [
          s(FLAT_PRESS_LIFT, 3, [6, 10], 180, 'opener'),
          s(rowLift, 3, [6, 10], 150, 'compound'),
          s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
          s(PULLDOWN_LIFT, 3, [8, 12], 120, 'compound'),
          s(CHEST_FLY_LIFT, 2, [10, 15], 90, 'isolation'),
          s(REAR_DELT_LIFT, 2, [10, 15], 75, 'isolation'),
        ]
      }
      return [
        s(INCLINE_PRESS_LIFT, 3, [8, 12], 120, 'opener'),
        s(PULLUP_LIFT, 3, [6, 10], 150, 'compound'),
        s(FLAT_PRESS_LIFT, 3, [8, 12], 120, 'compound'),
        s(CABLE_ROW_LIFT, 3, [8, 12], 120, 'compound'),
        s(PEC_DECK_LIFT, 2, [10, 15], 90, 'isolation'),
        s(FACE_PULL_LIFT, 2, [10, 15], 75, 'isolation'),
      ]
  }
}

// ---------------------------------------------------------------------------
// Goal, Experience, Equipment Fitting & Session Cap Enforcement
// ---------------------------------------------------------------------------

const LIFT_BY_ID: ReadonlyMap<string, Exercise> = new Map(LIFTS.map((l) => [l.id, l]))
const NON_TIMED_LIFTS: readonly Exercise[] = LIFTS.filter((l) => l.trackingMode !== 'seconds')
const LIFTS_BY_PRIMARY: ReadonlyMap<MuscleId, readonly Exercise[]> = (() => {
  const byPrimary = new Map<MuscleId, Exercise[]>()
  for (const lift of NON_TIMED_LIFTS) {
    const primary = lift.primaryMuscles[0]
    let list = byPrimary.get(primary)
    if (!list) {
      list = []
      byPrimary.set(primary, list)
    }
    list.push(lift)
  }
  return byPrimary
})()

const UPPER_MUSCLES = new Set<MuscleId>(['chest', 'upper_back', 'lats', 'shoulders', 'biceps', 'triceps'])
const LOWER_MUSCLES = new Set<MuscleId>(['quads', 'hamstrings', 'glutes'])
const MIN_LIFTS_PER_DAY = 3
const MAX_LIFTS_PER_DAY = 6
const SESSION_FRACTIONAL_CAP = 10

function tuneBlueprintSlot(
  spec: SlotBlueprint,
  chosen: Exercise,
  goal: FineTuneGoalId,
  experience: ActiveLifterExperience,
  tuning: ScheduleTuning | undefined,
): { targetSets: number; repMin: number; repMax: number; restSeconds: number } {
  let targetSets = spec.targetSets
  let { repMin, repMax, restSeconds } = spec
  const primary = chosen.primaryMuscles[0]

  if (experience === 'experienced' && spec.role === 'opener') {
    targetSets = Math.min(4, targetSets + 1)
  }

  if (goal === 'upper') {
    if (UPPER_MUSCLES.has(primary) && spec.role !== 'calf_core') targetSets = Math.min(5, targetSets + 1)
    else if (LOWER_MUSCLES.has(primary)) targetSets = Math.max(2, targetSets - 1)
  } else if (goal === 'lower') {
    if (LOWER_MUSCLES.has(primary)) targetSets = Math.min(5, targetSets + 1)
    else if (UPPER_MUSCLES.has(primary)) targetSets = Math.max(2, targetSets - 1)
  } else if (goal === 'strength') {
    if (spec.role === 'opener') {
      targetSets = Math.min(5, Math.max(4, targetSets))
      repMin = 5
      repMax = 8
      restSeconds = 180
    } else if (spec.role === 'compound') {
      repMin = 6
      repMax = 10
      restSeconds = Math.max(restSeconds, 150)
    }
  }

  if (tuning?.busyStretch) {
    targetSets = Math.max(2, Math.round(targetSets * 0.7))
  }
  if (tuning?.shortSessions) {
    const cap = spec.role === 'opener' && !tuning.busyStretch ? 3 : 2
    targetSets = Math.min(cap, targetSets)
    if (chosen.progressionCategory === 'isolation') restSeconds = Math.min(restSeconds, 90)
    else if (chosen.progressionCategory === 'lower_compound' || (spec.role === 'opener' && goal === 'strength')) {
      restSeconds = Math.min(restSeconds, 150)
    } else {
      restSeconds = Math.min(restSeconds, 120)
    }
  }

  // Respect Exercise rep range bounds (`1 <= repMin <= repMax <= 30`) cleanly.
  repMax = Math.min(30, repMax)
  repMin = Math.min(repMin, repMax)
  return { targetSets, repMin, repMax, restSeconds }
}

/** Trim excess sets whenever a single workout exceeds ~10 fractional sets per muscle (anti-junk-volume cap). */
function enforceSessionFractionalCap(slots: RoutineSlot[]): void {
  const counts = new Map<MuscleId, number>()
  const recompute = () => {
    counts.clear()
    for (const s of slots) {
      const lift = LIFT_BY_ID.get(s.exerciseId)
      if (!lift) continue
      for (const m of lift.primaryMuscles) counts.set(m, (counts.get(m) ?? 0) + s.targetSets)
      for (const m of lift.secondaryMuscles) {
        // Squats provide minimal hamstring hypertrophy stimulation; do not credit 0.5 toward hamstrings.
        if (m === 'hamstrings' && lift.primaryMuscles.includes('quads')) continue
        counts.set(m, (counts.get(m) ?? 0) + s.targetSets * 0.5)
      }
    }
  }

  recompute()
  let guard = 0
  while (guard++ < 12) {
    let overMuscle: MuscleId | null = null
    for (const [m, total] of counts.entries()) {
      if (total > SESSION_FRACTIONAL_CAP) {
        overMuscle = m
        break
      }
    }
    if (!overMuscle) break
    let trimmed = false
    for (let i = slots.length - 1; i >= 0; i--) {
      if (slots[i].targetSets <= 2) continue
      const lift = LIFT_BY_ID.get(slots[i].exerciseId)
      if (!lift) continue
      if (lift.primaryMuscles.includes(overMuscle)) {
        slots[i].targetSets -= 1
        trimmed = true
        break
      }
    }
    if (!trimmed) break
    recompute()
  }
}

function formatDayList(scheduleDays: readonly number[]): string {
  const names = scheduleDays.map((d) => WEEKDAY_LONG[d] ?? '').filter(Boolean)
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

function estimateMinutesText(days: readonly PlanDay[]): string {
  let minMins = Infinity
  let maxMins = 0
  for (let d = 0; d < days.length; d++) {
    const slots = days[d].slots
    let secs = 420
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]
      secs += slot.targetSets * (40 + slot.restSeconds)
    }
    const mins = secs / 60
    if (mins < minMins) minMins = mins
    if (mins > maxMins) maxMins = mins
  }
  const low = Math.max(20, Math.floor(minMins / 5) * 5)
  const high = Math.max(low + 5, Math.ceil(maxMins / 5) * 5)
  return `${low}\u2013${high} min`
}

function hasSlotLift(slots: readonly RoutineSlot[], id: string): boolean {
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].exerciseId === id) return true
  }
  return false
}

function buildDayNames(focuses: readonly DayFocusId[]): string[] {
  const totalByFocus = new Map<DayFocusId, number>()
  for (const f of focuses) totalByFocus.set(f, (totalByFocus.get(f) ?? 0) + 1)
  const seenByFocus = new Map<DayFocusId, number>()
  const letters = ['A', 'B', 'C', 'D', 'E', 'F']
  return focuses.map((f) => {
    const count = totalByFocus.get(f) ?? 1
    const idx = seenByFocus.get(f) ?? 0
    seenByFocus.set(f, idx + 1)
    const base = DAY_FOCUS_LABELS[f]
    return count > 1 ? `${base} ${letters[idx] ?? idx + 1}` : base
  })
}

function buildFineTuneSummary(
  splitLabel: string,
  scheduleDays: readonly number[],
  existing: ExistingRoutineInput,
  opt: OptimizedScheduleResult,
  spineSwapped: boolean,
  goal: FineTuneGoalId,
  tuning: ScheduleTuning | undefined,
): FineTuneSummary {
  const dayText = formatDayList(scheduleDays)
  const splitPhrase = existing.splitId === 'custom' ? 'your day by day setup' : `your ${splitLabel} routine`
  const keptLine = `Kept your ${dayText} gym days and ${splitPhrase}.`

  const adjustments: string[] = []
  const overlapReason = opt.originalReport.primaryDescription

  if (opt.reordered) {
    adjustments.push(
      overlapReason
        ? `${overlapReason}, so we spaced those sessions across your same gym days.`
        : 'Spaced overlapping muscle groups across your same gym days so tired muscles get a full break.',
    )
  } else if (overlapReason && existing.allowSpacingReorder === false) {
    adjustments.push('Left your exact day order untouched as requested while balancing heavy sets inside each workout.')
  }

  if (spineSwapped) {
    adjustments.push('Used chest supported rows beside leg work so your lower back stays fresh for squats and hinges.')
  }

  adjustments.push('Placed heavy main lifts first while your energy is highest and tucked smaller isolation lifts at the end.')

  if (existing.splitId === 'body_part') {
    adjustments.push(
      'Kept each muscle around 8 to 10 hard sets per workout so late sets stay sharp, with compound bridge lifts adding a light second touch each week.',
    )
  } else {
    adjustments.push('Kept each workout under 10 fractional sets per muscle so every set stays strong without extra fatigue.')
  }

  if (goal === 'strength') {
    adjustments.push('Set opening barbell lifts to 5 to 8 heavy reps with 3 minutes of rest so force stays high.')
  } else if (tuning?.busyStretch) {
    adjustments.push('Trimmed extra sets while keeping working weights steady so strength holds during fat loss or busy weeks.')
  } else if (goal === 'upper') {
    adjustments.push('Gave chest, back, shoulders, and arms extra working sets while holding legs at steady volume.')
  } else if (goal === 'lower') {
    adjustments.push('Added quad, hamstring, and glute volume while holding upper body sets steady.')
  } else {
    adjustments.push('Set working sets in the 6 to 15 rep growth range with 2 to 3 minutes of rest on heavy lifts and 60 to 90 seconds on smaller ones.')
  }

  return {
    splitLabel,
    keptLine,
    adjustments: adjustments.slice(0, 4),
    reorderedDays: opt.reordered,
    hadOverlapConflict: opt.originalReport.totalCost >= 45 || opt.originalReport.pairs.length > 0,
    conflictDescription: overlapReason,
    spineSwapped,
  }
}

export interface FineTuneInput {
  days: FineTuneDaysPerWeek
  goal: FineTuneGoalId
  equipment: readonly string[]
  tuning?: ScheduleTuning
  hiddenIds?: ReadonlySet<string>
  existingRoutine: ExistingRoutineInput
}

/** Pure, deterministic fine-tuning engine for lifters who already follow their own gym routine. */
export function buildFineTunedRoutine(input: FineTuneInput): FineTuneMatchedResult {
  const existing = input.existingRoutine
  const pairs = existing.scheduleDays
    .map((day, idx) => ({ day, focus: existing.dayFocuses[idx] ?? 'full_body' }))
    .filter((p) => Number.isInteger(p.day) && p.day >= 0 && p.day <= 6)
    .sort((a, b) => a.day - b.day)

  if (pairs.length !== existing.scheduleDays.length || pairs.length < 2 || pairs.length > 6) {
    throw new Error('Existing schedule requires 2 to 6 unique weekdays.')
  }

  const scheduleDays = pairs.map((p) => p.day)
  const rawFocuses = pairs.map((p) => p.focus)
  const allowReorder = existing.allowSpacingReorder !== false
  const opt = allowReorder
    ? optimizeDayFocusOrder(scheduleDays, rawFocuses, existing.splitId)
    : (() => {
        const rep = detectAdjacentConflicts(scheduleDays, rawFocuses, existing.splitId)
        return { orderedFocuses: rawFocuses, reordered: false, originalReport: rep, finalReport: rep }
      })()

  const focuses = opt.orderedFocuses
  const dayNames = buildDayNames(focuses)
  const seenOccurrence = new Map<DayFocusId, number>()
  const available = availableEquipment(input.equipment)
  const hidden = input.hiddenIds && input.hiddenIds.size > 0 ? input.hiddenIds : null
  const maxSlots = input.tuning?.shortSessions ? 5 : MAX_LIFTS_PER_DAY
  const days: PlanDay[] = []
  const swaps: FineTuneSwap[] = []
  let spineSwapped = false

  for (let d = 0; d < focuses.length; d++) {
    const focus = focuses[d]
    const occ = seenOccurrence.get(focus) ?? 0
    seenOccurrence.set(focus, occ + 1)

    const spineSparePull = hasConsecutivePullAndLegs(scheduleDays, focuses, d)
    const lowAxialDay = hasConsecutiveLowerBefore(scheduleDays, focuses, d)
    if (spineSparePull) spineSwapped = true

    const blueprints = dayBlueprintsFor(focus, occ, existing.splitId, spineSparePull, lowAxialDay)
    const slots: RoutineSlot[] = []
    const limit = Math.min(blueprints.length, maxSlots)

    for (let sIdx = 0; sIdx < limit; sIdx++) {
      const bp = blueprints[sIdx]
      const wanted = LIFT_BY_ID.get(bp.lifts[0])
      if (!wanted) continue
      const candidates = bp.lifts.map((id) => LIFT_BY_ID.get(id)).filter((l): l is Exercise => Boolean(l))
      const primary = wanted.primaryMuscles[0]
      const catalog = LIFTS_BY_PRIMARY.get(primary) ?? []

      let chosen: Exercise | null = null
      for (const cand of candidates) {
        if (canDo(cand, available) && !hasSlotLift(slots, cand.id) && !(hidden && hidden.has(cand.id))) {
          chosen = cand
          break
        }
      }
      if (!chosen) {
        for (const cand of catalog) {
          if (canDo(cand, available) && !hasSlotLift(slots, cand.id) && !(hidden && hidden.has(cand.id))) {
            chosen = cand
            break
          }
        }
      }
      if (!chosen && hidden) {
        for (const cand of candidates) {
          if (canDo(cand, available) && !hasSlotLift(slots, cand.id)) {
            chosen = cand
            break
          }
        }
      }
      if (!chosen && hidden) {
        for (const cand of catalog) {
          if (canDo(cand, available) && !hasSlotLift(slots, cand.id)) {
            chosen = cand
            break
          }
        }
      }

      if (chosen) {
        const tuned = tuneBlueprintSlot(bp, chosen, input.goal, existing.experience, input.tuning)
        slots.push({
          exerciseId: chosen.id,
          order: slots.length,
          ...tuned,
        })
        if (chosen.id !== wanted.id) {
          swaps.push({ dayName: dayNames[d], wantedId: wanted.id, gotId: chosen.id })
        }
      } else {
        swaps.push({ dayName: dayNames[d], wantedId: wanted.id, gotId: null })
      }
    }

    if (slots.length < MIN_LIFTS_PER_DAY) {
      for (const cand of NON_TIMED_LIFTS) {
        if (slots.length >= MIN_LIFTS_PER_DAY) break
        if (canDo(cand, available) && !hasSlotLift(slots, cand.id) && !(hidden && hidden.has(cand.id))) {
          slots.push({
            exerciseId: cand.id,
            order: slots.length,
            targetSets: 3,
            repMin: cand.defaultRepRange.min,
            repMax: Math.min(30, cand.defaultRepRange.max),
            restSeconds: input.tuning?.shortSessions ? Math.min(cand.defaultRestSeconds, 90) : cand.defaultRestSeconds,
          })
        }
      }
      if (hidden && slots.length < MIN_LIFTS_PER_DAY) {
        for (const cand of NON_TIMED_LIFTS) {
          if (slots.length >= MIN_LIFTS_PER_DAY) break
          if (canDo(cand, available) && !hasSlotLift(slots, cand.id)) {
            slots.push({
              exerciseId: cand.id,
              order: slots.length,
              targetSets: 3,
              repMin: cand.defaultRepRange.min,
              repMax: Math.min(30, cand.defaultRepRange.max),
              restSeconds: input.tuning?.shortSessions ? Math.min(cand.defaultRestSeconds, 90) : cand.defaultRestSeconds,
            })
          }
        }
      }
    }

    enforceSessionFractionalCap(slots)
    days.push({ name: dayNames[d], scheduleDay: scheduleDays[d], slots })
  }

  const preset = splitPresetById(existing.splitId)
  const fineTune = buildFineTuneSummary(preset.templateName, scheduleDays, existing, opt, spineSwapped, input.goal, input.tuning)

  const notes: string[] = [
    ...fineTune.adjustments,
    'Finish each set 1 to 3 reps short of form breakdown, and add a small weight jump once all working sets hit the top of the rep target.',
    'If you miss a workout, skip it or adjust weekdays in the Planner instead of stacking two days together.',
  ]

  return {
    templateId: `finetuned_${existing.splitId}_${scheduleDays.length}`,
    templateName: preset.templateName,
    days,
    swaps,
    advice: {
      why: fineTune.keptLine,
      sessionMinutes: estimateMinutesText(days),
      notes,
      fineTune,
    },
  }
}
