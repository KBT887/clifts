import { availableEquipment, canDo, EQUIPMENT } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import { MUSCLES, muscleName, type MuscleId } from '../data/muscles'
import type { Exercise, GymProfile, LoggedSet, Routine, RoutineSlot } from '../db/schema'
import type { WorkoutTimeRow } from '../db/sessionReads'
import { estimateMinutes } from '../screens/today/helpers'
import type { Unit } from './units'
import type { CoachSex } from './coach'
import type { CoachStyle } from './coachStyle'
import { coachRestDayBriefing, type CoachBriefingBeat } from './coachVoice'

export type Freshness = 'just' | 'recovering' | 'fresh'

export interface MuscleFreshness {
  muscle: MuscleId
  status: Freshness
  /** Hours since the latest working set in the window; null when none. Never negative. */
  hoursSince: number | null
  /** Weighted working sets in the window: 1 per primary muscle, 0.5 per secondary. */
  load: number
  /** Evidence-based recovery window in hours (48 h standard; 72 h after failure, heavy lower compounds, or >= 8 load). */
  recoveryHours: 48 | 72
  /** True when any logged set in the 72 h window was taken to failure (`setType === 'failure'` or `repsLeft === 0`). */
  hadFailure: boolean
  /** True when the muscle took multi-joint lower-body compound loading in the 72 h window. */
  hadLowerCompound: boolean
}

export const FRESHNESS_WINDOW_HOURS = 72
const SPACING_WINDOW_HOURS = 120
const HOUR_MS = 3_600_000
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const weekdayLong = new Intl.DateTimeFormat(undefined, { weekday: 'long' })

const isFailureSet = (s: Pick<LoggedSet, 'setType' | 'repsLeft'>) => s.setType === 'failure' || s.repsLeft === 0

/**
 * Evidence-based local freshness estimate from logged working sets (no warm-ups) over the last 72 h:
 * - Just worked: < 24 h.
 * - Recovering: 24–48 h standard, extended to 72 h when load >= 8, sets went to failure (Moran-Navarro et al., 2017),
 *   or heavy multi-joint lower-body compounds reached >= 4 weighted sets (Korak et al., 2015).
 * - Fresh: past the recovery window.
 */
export function muscleFreshness(sets: readonly LoggedSet[], lifts: readonly Exercise[], now: Date): MuscleFreshness[] {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const nowMs = now.getTime()
  const load = new Map<MuscleId, number>()
  const latest = new Map<MuscleId, number>()
  const failureMap = new Map<MuscleId, boolean>()
  const lowerCompoundMap = new Map<MuscleId, boolean>()

  for (const s of sets) {
    const lift = byId.get(s.exerciseId)
    const at = new Date(s.completedAt).getTime()
    // A stamp after `now` (clock set back) counts as just now; NaN fails the comparison and is skipped.
    if (!lift || s.setType === 'warmup' || !(nowMs - at < FRESHNESS_WINDOW_HOURS * HOUR_MS)) continue
    const age = Math.max(nowMs - at, 0)
    const failed = isFailureSet(s)
    const lowerComp = lift.progressionCategory === 'lower_compound'
    const add = (m: MuscleId, w: number, primary: boolean) => {
      load.set(m, (load.get(m) ?? 0) + w)
      latest.set(m, Math.min(latest.get(m) ?? age, age))
      if (failed && primary) failureMap.set(m, true)
      if (lowerComp && primary) lowerCompoundMap.set(m, true)
    }
    for (const m of lift.primaryMuscles) add(m, 1, true)
    for (const m of lift.secondaryMuscles) add(m, 0.5, false)
  }

  return MUSCLES.map(({ id }) => {
    const age = latest.get(id)
    const l = load.get(id) ?? 0
    const hadFailure = failureMap.get(id) ?? false
    const hadLowerCompound = lowerCompoundMap.get(id) ?? false
    const recoveryHours: 48 | 72 = l >= 8 || hadFailure || (hadLowerCompound && l >= 4) ? 72 : 48
    if (age === undefined) {
      return { muscle: id, status: 'fresh', hoursSince: null, load: 0, recoveryHours: 48, hadFailure: false, hadLowerCompound: false }
    }
    const hours = age / HOUR_MS
    const status: Freshness = hours < 24 ? 'just' : hours < recoveryHours ? 'recovering' : 'fresh'
    return { muscle: id, status, hoursSince: hours, load: l, recoveryHours, hadFailure, hadLowerCompound }
  })
}

/** Muscle ids per group, in body order. */
export function freshnessGroups(sets: readonly LoggedSet[], lifts: readonly Exercise[], now: Date): Record<Freshness, MuscleId[]> {
  const out: Record<Freshness, MuscleId[]> = { just: [], recovering: [], fresh: [] }
  for (const m of muscleFreshness(sets, lifts, now)) out[m.status].push(m.muscle)
  return out
}

const SINGULAR_MUSCLES = new Set<MuscleId>(['chest', 'upper_back', 'lower_back'])
const isPluralMuscles = (ids: readonly MuscleId[]) => ids.length > 1 || (ids.length === 1 && !SINGULAR_MUSCLES.has(ids[0]))

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

function lowerNames(ids: readonly MuscleId[], max = 3): string {
  return joinList(ids.slice(0, max).map((id) => muscleName(id).toLowerCase()))
}

const round5 = (n: number) => Math.max(20, Math.round(n / 5) * 5)

function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Counts consecutive local calendar days with completed workouts leading up to today or yesterday. */
export function consecutiveTrainingDays(workouts: readonly WorkoutTimeRow[], now: Date): number {
  if (workouts.length === 0) return 0
  const days = new Set<string>()
  for (const w of workouts) {
    const dt = new Date(w.completedAt)
    if (!Number.isNaN(dt.getTime())) days.add(localDayKey(dt))
  }
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  // On a rest day, check streaks ending yesterday (or today if an earlier workout was logged today).
  if (!days.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1)
  let streak = 0
  while (days.has(localDayKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export interface WeekSessionSummary {
  id: string
  name: string
  dayLabel: string
  completedAt: string
  setCount: number
  muscles: MuscleId[]
}

/** Completed workouts from this local week (Mon-Sun), chronological, with working set count and main muscles hit. */
export function weekSessionSummaries(
  workouts: readonly WorkoutTimeRow[],
  weekSets: readonly LoggedSet[],
  lifts: readonly Exercise[],
  weekStartIso: string,
): WeekSessionSummary[] {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const setsBySession = new Map<string, LoggedSet[]>()
  for (const s of weekSets) {
    if (s.setType === 'warmup') continue
    const arr = setsBySession.get(s.sessionId)
    if (arr) arr.push(s)
    else setsBySession.set(s.sessionId, [s])
  }
  const out: WeekSessionSummary[] = []
  for (const w of workouts) {
    if (w.completedAt < weekStartIso) continue
    const sets = setsBySession.get(w.id) ?? []
    const counts = new Map<MuscleId, number>()
    for (const s of sets) {
      const lift = byId.get(s.exerciseId)
      if (!lift) continue
      for (const m of lift.primaryMuscles) counts.set(m, (counts.get(m) ?? 0) + 1)
    }
    const muscles = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([m]) => m)
    const dt = new Date(w.completedAt)
    out.push({
      id: w.id,
      name: w.routineSnapshotName || 'Workout',
      dayLabel: Number.isNaN(dt.getTime()) ? '' : weekdayShort.format(dt),
      completedAt: w.completedAt,
      setCount: sets.length,
      muscles,
    })
  }
  return out
}

export interface WorkedMuscleItem {
  muscle: MuscleId
  label: string
  sets: number
  status: Freshness
  recoveryHours: 48 | 72
}

export interface WeekRecoveryMap {
  levels: Partial<Record<MuscleId, number>>
  workedMuscles: WorkedMuscleItem[]
  freshMuscles: MuscleId[]
  totalWeekSets: number
  hadFailureSets: boolean
  hadLowerCompound: boolean
  maxRecoveryHours: 48 | 72
}

/** Anatomical figure shading, muscle recovery windows, and stress signals for the current week + 72 h window. */
export function weekRecoveryMap(
  weekSets: readonly LoggedSet[],
  recentSets: readonly LoggedSet[],
  lifts: readonly Exercise[],
  now: Date,
): WeekRecoveryMap {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const fresh = muscleFreshness(recentSets, lifts, now)
  const infoById = new Map<MuscleId, MuscleFreshness>(fresh.map((f) => [f.muscle, f]))
  const primarySets = new Map<MuscleId, number>()
  const secondarySets = new Map<MuscleId, number>()
  let totalWeekSets = 0
  let hadFailureSets = false
  let hadLowerCompound = false

  for (const s of weekSets) {
    if (s.setType === 'warmup') continue
    const lift = byId.get(s.exerciseId)
    if (!lift) continue
    totalWeekSets += 1
    if (isFailureSet(s)) hadFailureSets = true
    if (lift.progressionCategory === 'lower_compound') hadLowerCompound = true
    for (const m of lift.primaryMuscles) primarySets.set(m, (primarySets.get(m) ?? 0) + 1)
    for (const m of lift.secondaryMuscles) secondarySets.set(m, (secondarySets.get(m) ?? 0) + 0.5)
  }

  const levels: Partial<Record<MuscleId, number>> = {}
  const workedMuscles: WorkedMuscleItem[] = []
  let maxRecoveryHours: 48 | 72 = 48

  for (const { id } of MUSCLES) {
    const p = primarySets.get(id) ?? 0
    const weighted = p + (secondarySets.get(id) ?? 0)
    const info = infoById.get(id)
    const status: Freshness = info?.status ?? 'fresh'
    const recoveryHours: 48 | 72 = info?.recoveryHours ?? 48
    if (info?.hadFailure) hadFailureSets = true
    if (info?.hadLowerCompound) hadLowerCompound = true
    if (status !== 'fresh' && recoveryHours === 72) maxRecoveryHours = 72
    if (weighted > 0) {
      levels[id] = Math.min(1, 0.35 + weighted / 10)
    } else if (status !== 'fresh') {
      levels[id] = status === 'just' ? 0.65 : 0.45
    }
    if (p > 0 || status !== 'fresh') {
      workedMuscles.push({ muscle: id, label: muscleName(id), sets: p, status, recoveryHours })
    }
  }

  const rankStatus = (st: Freshness) => (st === 'just' ? 2 : st === 'recovering' ? 1 : 0)
  workedMuscles.sort((a, b) => rankStatus(b.status) - rankStatus(a.status) || b.sets - a.sets)

  const freshMuscles = fresh.filter((f) => f.status === 'fresh' && (primarySets.get(f.muscle) ?? 0) === 0).map((f) => f.muscle)
  return { levels, workedMuscles, freshMuscles, totalWeekSets, hadFailureSets, hadLowerCompound, maxRecoveryHours }
}

export interface RecoveryCitation {
  topic: string
  summary: string
  reference: string
}

/** Peer-reviewed sports-science studies backing the rest-day and muscle-spacing scripts (plain-English summaries). */
export const RECOVERY_EVIDENCE_SOURCES: readonly RecoveryCitation[] = [
  {
    topic: 'Sleep and muscle rebuilding',
    summary: 'Short sleep slows overnight muscle rebuilding by nearly a fifth and weakens big lifts like squats and deadlifts first.',
    reference: 'Knowles et al. (2018), J Sci Med Sport; Saner et al. (2020), J Physiol; Lamon et al. (2021), Physiol Rep',
  },
  {
    topic: 'Daily and per meal protein',
    summary: 'A 49 study review puts lifting protein around 1.6 to 2.2 g per kg each day (0.7 to 1.0 g per lb), split across 3 or 4 meals, with optional slow protein before bed.',
    reference: 'Morton et al. (2018), Br J Sports Med; Schoenfeld & Aragon (2018), JISSN; Snijders et al. (2019), Front Nutr',
  },
  {
    topic: 'Two to three day spacing and failure sets',
    summary: 'Heavy leg lifts and sets taken to your limit need 2 to 3 days before full strength returns, while stopping a rep or two shy usually clears in 1 to 2 days.',
    reference: 'Korak et al. (2015), Int J Exerc Sci; Moran-Navarro et al. (2017), Eur J Appl Physiol; Damas et al. (2015), Sports Med',
  },
  {
    topic: 'Walking, warmth, stretching, and cold plunges',
    summary: 'A 99 study review shows walking, massage, and warm showers ease stiffness better than static stretching. Cold plunges right after lifting slow muscle growth.',
    reference: 'Dupuy et al. (2018), Front Physiol; Roberts et al. (2015), J Physiol; Pinero et al. (2024), Eur J Sport Sci',
  },
  {
    topic: 'Carbs and rest day hydration',
    summary: 'Everyday carbs refill muscle fuel over 24 hours, and regular water with lightly salted meals restores fluids.',
    reference: 'Kerksick et al. (2018), J Int Soc Sports Nutr; Sawka et al. (2007), ACSM',
  },
]

export interface RestDayRecoveryBrief {
  lead: string
  beats: readonly CoachBriefingBeat[]
  sources: readonly RecoveryCitation[]
}

/**
 * Plain-English, peer-reviewed Theo / Tess rest-day recovery protocol tailored to beginners and intermediates
 * from the user's real local log: worked muscles, failure/lower-compound load, consecutive days, logged body weight, and goal.
 */
export function buildRestDayRecovery(input: {
  map: WeekRecoveryMap
  next: { routine: Routine; dayName: string } | null
  lifts: readonly Exercise[]
  coachSex: CoachSex
  coachStyle: CoachStyle
  bodyWeightKg?: number | null
  unitSystem?: Unit
  goalIntent?: 'muscle' | 'strength' | 'lean'
  isBeginner?: boolean
  consecutiveDays?: number
  firstName?: string
}): RestDayRecoveryBrief {
  const {
    map,
    next,
    lifts,
    coachSex,
    coachStyle,
    bodyWeightKg = null,
    unitSystem = 'lb',
    goalIntent,
    isBeginner = false,
    consecutiveDays = 0,
    firstName,
  } = input
  const recovering = map.workedMuscles.filter((m) => m.status !== 'fresh')
  const focusList = (recovering.length > 0 ? recovering : map.workedMuscles).map((m) => m.muscle)
  const focusSlice = focusList.slice(0, 3)
  const area = lowerNames(focusList, 3)
  const areaPlural = isPluralMuscles(focusSlice)
  const hasWork = focusList.length > 0
  const daysSpan = map.maxRecoveryHours === 72 ? '2 to 3 days' : '1 to 2 days'
  const cleanName = firstName?.trim()
  const nameLead = cleanName ? `${cleanName}, rest day.` : 'Rest day.'

  let lead: string
  if (!hasWork) {
    lead = coachRestDayBriefing(coachSex, coachStyle, next?.routine.name, next?.dayName)
  } else if (consecutiveDays >= 3) {
    lead =
      coachSex === 'male'
        ? `${nameLead} You lifted ${consecutiveDays} days in a row across ${area}. Take today off so tiredness clears and your strength bounces back.`
        : `${nameLead} That is ${consecutiveDays} lifting days in a row across ${area}. Taking today completely off lets your body catch up.`
  } else if (map.hadFailureSets) {
    lead =
      coachSex === 'male'
        ? `${nameLead} You pushed ${area} to your limit this week. Those muscles need ${daysSpan} to bounce back.`
        : `${nameLead} Because you took ${area} all the way to your limit this week, full strength needs ${daysSpan} to come back.`
  } else if (map.hadLowerCompound) {
    const setsWord = map.totalWeekSets === 1 ? '1 working set' : `${map.totalWeekSets} working sets`
    lead =
      coachSex === 'male'
        ? `${nameLead} ${setsWord} across ${area}, including heavy leg work. Give your legs ${daysSpan} so strength comes back full.`
        : `${nameLead} Your ${area} handled heavy leg work this week (${setsWord}), so taking today off gives your body room to recover.`
  } else {
    const setsWord = map.totalWeekSets === 1 ? '1 working set' : `${map.totalWeekSets} working sets`
    if (coachSex === 'male') {
      if (coachStyle === 'straight') lead = `${nameLead} ${setsWord} across ${area} this week. Muscle rebuilds between workouts.`
      else if (coachStyle === 'encouraging') lead = `${nameLead} ${setsWord} across ${area} this week. Good work, now give those muscles room to rebuild.`
      else lead = `${nameLead} ${setsWord} across ${area} this week. Your workouts start the signal, and your muscles rebuild on days off.`
    } else {
      if (coachStyle === 'straight') lead = `${nameLead} You logged ${setsWord} across ${area}. Today is for recovery.`
      else if (coachStyle === 'encouraging') lead = `${nameLead} You put ${setsWord} into ${area} this week. Resting today lets that work turn into new strength.`
      else lead = `${nameLead} You logged ${setsWord} across ${area} this week. Today is when those muscles repair and come back stronger.`
    }
  }

  // 01 · Sleep (Watson 2015; Knowles 2018; Saner 2020; Lamon 2021; Gardiner 2023 caffeine cutoff)
  let sleepText: string
  if (!hasWork) {
    sleepText = 'Get 7 to 9 hours of sleep on a regular schedule. Consistent nights keep big lifts strong and your energy high.'
  } else if (map.hadLowerCompound || consecutiveDays >= 3) {
    sleepText =
      coachStyle === 'straight'
        ? 'Aim for 8 to 9 hours tonight, or at least 7. Short nights under 6 hours hit squat and deadlift strength first, so finish coffee 8 to 9 hours before bed.'
        : 'Aim for 8 to 9 hours tonight (at least 7) in a cool, dark room. Short nights under 6 hours drain big lifts like squats and deadlifts first, so wrap up coffee 8 to 9 hours before bed.'
  } else if (map.hadFailureSets || map.totalWeekSets >= 12) {
    const verb = areaPlural ? 'rebuild' : 'rebuilds'
    sleepText =
      coachStyle === 'straight'
        ? `Get 7 to 9 hours tonight. Missing sleep slows how fast your ${area} ${verb} by nearly a fifth and makes warmups feel heavy.`
        : `Try for 7 to 9 hours tonight and stop caffeine by early afternoon. Even one very short night slows how fast your ${area} ${verb} by nearly a fifth and makes weights feel heavier next session.`
  } else if (isBeginner) {
    sleepText = `Sleep 7 to 9 hours around your usual bedtime tonight. Your body does most of its rebuilding for your ${area} during deep sleep early in the night, so set your phone aside 30 minutes before bed and finish coffee about 8 hours earlier.`
  } else {
    sleepText = `Keep your bedtime regular and get 7 to 9 hours tonight. Most overnight rebuilding for your ${area} happens during deep sleep early in the night, and cutting coffee 8 to 9 hours before bed protects that deep sleep.`
  }

  // 02 · Food and protein (Morton 2018 BJSM; Schoenfeld & Aragon 2018; Snijders 2019; Trommelen 2023; Kerksick 2018)
  let proteinText: string
  const needsCarbRefill = map.hadLowerCompound || map.totalWeekSets >= 12
  const validWeightKg = typeof bodyWeightKg === 'number' && Number.isFinite(bodyWeightKg) && bodyWeightKg >= 35 && bodyWeightKg <= 250
  const staySupplied = areaPlural ? 'stay supplied' : 'stays supplied'
  const stayFed = areaPlural ? 'stay fed' : 'stays fed'

  if (validWeightKg) {
    const lowMult = goalIntent === 'lean' ? 1.8 : 1.6
    const lowG = round5(bodyWeightKg * lowMult)
    const highG = Math.max(lowG + 20, round5(bodyWeightKg * 2.2))
    const mealG = Math.min(50, Math.max(25, round5(bodyWeightKg * 0.4)))
    if (coachStyle === 'straight') {
      proteinText = `Keep protein full today at ${lowG} to ${highG} g total, around ${mealG} g across 3 or 4 meals.${needsCarbRefill ? ' Eat normal carbs like rice, potatoes, oats, or fruit to refill muscle fuel.' : ' Cottage cheese or Greek yogurt 30 to 60 minutes before bed is an easy evening option.'}`
    } else if (isBeginner) {
      const beRebuild = areaPlural ? 'are still rebuilding' : 'is still rebuilding'
      const base = `Keep eating full protein on rest days because your ${area} ${beRebuild}. For your logged weight, aim for roughly ${lowG} to ${highG} g today, or about ${mealG} g at each meal (a serving of chicken, fish, eggs, tofu, lentils, or Greek yogurt about the size of your palm).`
      const extra = needsCarbRefill
        ? ' Include everyday carbs like rice, potatoes, oats, or fruit so your muscles refill their energy for your next workout.'
        : ' If you are short at night, cottage cheese or Greek yogurt about an hour before bed supports overnight rebuilding, unless late food keeps you awake.'
      proteinText = base + extra
    } else {
      const base = `Keep rest day protein the same as lifting days. For your logged weight, aim for ${lowG} to ${highG} g today, around ${mealG} g across 3 or 4 meals, so your ${area} ${staySupplied} while rebuilding. Fewer larger meals on a busy day work fine too.`
      const extra = needsCarbRefill
        ? ' Eat normal carbs like rice, potatoes, oats, or bread to refill muscle fuel over 24 hours.'
        : ' Around 30 to 40 g of slow protein like cottage cheese or Greek yogurt 30 to 60 minutes before bed keeps rebuilding going overnight.'
      proteinText = base + extra
    }
  } else {
    const ratio = unitSystem === 'kg' ? '1.6 to 2.2 g per kg of body weight' : '0.7 to 1.0 g per lb of body weight'
    const beRebuild = areaPlural ? 'are still rebuilding' : 'is still rebuilding'
    if (coachStyle === 'straight') {
      proteinText = isBeginner
        ? `Keep protein up across 3 or 4 meals with a palm size serving of meat, fish, eggs, tofu, lentils, or Greek yogurt.${needsCarbRefill ? ' Keep normal carbs to refill fuel.' : ''}`
        : `Keep protein at ${ratio}, around 25 to 40 g across 3 or 4 meals.${needsCarbRefill ? ' Eat normal carbs to refill fuel.' : ''}`
    } else if (isBeginner) {
      const base = hasWork
        ? `Keep eating full protein on days off because your ${area} ${beRebuild} for 1 to 2 days after lifting. Build 3 or 4 meals around a serving of chicken, fish, eggs, tofu, lentils, or Greek yogurt about the size of your palm, with no pressure to track every gram.`
        : 'Build 3 or 4 meals around a serving of chicken, fish, eggs, tofu, lentils, or Greek yogurt about the size of your palm so your muscles have what they need.'
      const extra = needsCarbRefill
        ? ' Keep everyday carbs like rice, potatoes, oats, or fruit on your plate to refill energy for your next session.'
        : ' A bowl of cottage cheese or Greek yogurt about an hour before bed helps overnight repair if dinner was light.'
      proteinText = base + extra
    } else {
      const base = hasWork
        ? `Keep rest day protein at ${ratio}, spread across 3 or 4 meals of roughly 25 to 40 g, so your ${area} ${stayFed} while rebuilding.`
        : `Aim for ${ratio}, split across 3 or 4 meals of about 25 to 40 g.`
      const extra = needsCarbRefill
        ? ' Pair meals with rice, potatoes, oats, or fruit to refill muscle fuel within 24 hours.'
        : ' If you come up short at night, 30 to 40 g of cottage cheese or Greek yogurt before bed helps overnight rebuilding as long as late eating does not bother your sleep.'
      proteinText = base + extra
    }
  }

  // 03 · Rest day habits (Dupuy 2018; Roberts 2015; Pinero 2024; Afonso 2021; Cleveland Clinic hydration)
  let activeText: string
  if (consecutiveDays >= 3) {
    activeText =
      'Skip bonus workouts or circuits today so tiredness clears. Take an easy 15 to 30 minute walk and drink water with normal lightly salted meals, aiming for pale yellow urine.'
  } else if (needsCarbRefill || map.totalWeekSets >= 14) {
    activeText =
      'An easy 20 to 30 minute walk and regular water with normal salted meals help ease stiffness in tired muscles. Skip ice baths right after lifting because very cold water slows muscle growth; a warm shower is a better fit.'
  } else if (map.hadFailureSets || isBeginner) {
    activeText =
      'A 20 minute walk, a warm shower, or light massage eases stiffness better than static stretching, which barely speeds recovery. You do not need to feel sore for a workout to count; drink enough water for pale yellow urine and protect your sleep.'
  } else if (hasWork) {
    activeText = `Take an easy 20 to 30 minute walk and drink water with lightly salted meals to keep blood moving to your ${area}. Skip cold plunges right after lifting and take a warm shower instead so you do not slow muscle growth.`
  } else {
    activeText = 'A 20 to 30 minute relaxed walk and regular water with normal meals keep you loose for your next session.'
  }

  // 04 · Next workout (Korak 2015; Schoenfeld & Grgic 2019; McLester 2003)
  let nextText: string
  if (next) {
    const byId = new Map(lifts.map((l) => [l.id, l]))
    const nextPrimary = [...new Set(next.routine.slots.flatMap((s) => byId.get(s.exerciseId)?.primaryMuscles ?? []))]
    const recoveringSet = new Set(focusList)
    const freshNext = nextPrimary.filter((m) => !recoveringSet.has(m))
    if (hasWork && freshNext.length > 0) {
      const finishVerb = areaPlural ? 'finish their' : 'finishes its'
      nextText = `${next.routine.name} on ${next.dayName} shifts to fresh ${lowerNames(freshNext, 3)} while your ${area} ${finishVerb} ${daysSpan} recharge, so you can lift strong without stacking tired sets.`
    } else if (hasWork) {
      nextText = `Taking today off gives your ${area} ${daysSpan} of recovery before ${next.routine.name} on ${next.dayName}.`
    } else {
      nextText = `${next.routine.name} is up on ${next.dayName} (${next.routine.slots.length} ${next.routine.slots.length === 1 ? 'lift' : 'lifts'}) with every muscle group fresh.`
    }
  } else {
    nextText = 'When you feel ready, pick your next planned workout or build a fresh muscle session.'
  }

  return {
    lead,
    beats: [
      { num: '01', label: 'Sleep', text: sleepText },
      { num: '02', label: 'Food and protein', text: proteinText },
      { num: '03', label: 'Rest day habits', text: activeText },
      { num: '04', label: 'Next workout', text: nextText },
    ],
    sources: RECOVERY_EVIDENCE_SOURCES,
  }
}

export interface TrainingRecoveryNoteData {
  kind: 'protected' | 'overlap'
  text: string
  workedMuscles: MuscleId[]
  focusMuscles: MuscleId[]
  suggestFreshBuild: boolean
}

function recencyPhrase(latestAt: Date, now: Date): string {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const dayDiff = Math.round((startOfDay(now) - startOfDay(latestAt)) / 86_400_000)
  if (dayDiff <= 0) return 'earlier today'
  if (dayDiff === 1) return 'yesterday'
  return `on ${weekdayLong.format(latestAt)}`
}

const MAJOR_FRESH_ORDER: readonly MuscleId[] = ['quads', 'hamstrings', 'glutes', 'upper_back', 'lats', 'chest', 'shoulders']

interface MuscleWorkStats {
  latestMs: number
  sets: number
  topLiftName: string | null
  topLiftSets: number
  hadFailure: boolean
  hadLowerCompound: boolean
}

function secondaryCarryover(muscle: MuscleId): string | null {
  if (muscle === 'chest') return 'pressing also works front shoulders and triceps'
  if (muscle === 'upper_back' || muscle === 'lats') return 'rows and pulldowns also work biceps hard'
  if (muscle === 'quads' || muscle === 'hamstrings') return 'heavy squats and hinges also tax your lower back'
  return null
}

/**
 * Beginner- & intermediate-friendly training-day recovery-spacing note:
 * - Cites the actual recent lift, set count, and 1.5–3 day physiological recovery window in plain English.
 * - Explains why today skips recently worked muscles (`protected`), OR flags overlap (`overlap`) with a 1-tap jump to Build Fresh.
 */
export function buildTrainingRecoveryNote(input: {
  todayRoutine: Routine | null
  recentSets: readonly LoggedSet[]
  lifts: readonly Exercise[]
  now: Date
  coachSex: CoachSex
  coachStyle: CoachStyle
  isBeginner?: boolean
}): TrainingRecoveryNoteData | null {
  const { todayRoutine, recentSets, lifts, now, coachSex, coachStyle, isBeginner = false } = input
  if (!todayRoutine || todayRoutine.slots.length === 0 || recentSets.length === 0) return null

  const byId = new Map(lifts.map((l) => [l.id, l]))
  const todayPrimary = [...new Set(todayRoutine.slots.flatMap((s) => byId.get(s.exerciseId)?.primaryMuscles ?? []))]
  if (todayPrimary.length === 0) return null
  const todayPrimarySet = new Set(todayPrimary)

  const freshness = muscleFreshness(recentSets, lifts, now)
  const recoveringNow = freshness.filter((f) => f.status === 'just' || f.status === 'recovering')
  const freshNow = freshness.filter((f) => f.status === 'fresh').map((f) => f.muscle)

  // Track latest working-set stats & top lift per primary muscle within last 5 days (120 h)
  const nowMs = now.getTime()
  const stats = new Map<MuscleId, MuscleWorkStats>()
  const liftCountsByMuscle = new Map<MuscleId, Map<string, number>>()

  for (const s of recentSets) {
    if (s.setType === 'warmup') continue
    const lift = byId.get(s.exerciseId)
    const at = new Date(s.completedAt).getTime()
    if (!lift || !(nowMs - at < SPACING_WINDOW_HOURS * HOUR_MS) || nowMs - at < 0) continue
    const failed = isFailureSet(s)
    const lowerComp = lift.progressionCategory === 'lower_compound'
    for (const m of lift.primaryMuscles) {
      const cur = stats.get(m) ?? { latestMs: 0, sets: 0, topLiftName: null, topLiftSets: 0, hadFailure: false, hadLowerCompound: false }
      cur.latestMs = Math.max(cur.latestMs, at)
      cur.sets += 1
      if (failed) cur.hadFailure = true
      if (lowerComp) cur.hadLowerCompound = true
      stats.set(m, cur)

      let lc = liftCountsByMuscle.get(m)
      if (!lc) {
        lc = new Map()
        liftCountsByMuscle.set(m, lc)
      }
      const nextCount = (lc.get(lift.name) ?? 0) + 1
      lc.set(lift.name, nextCount)
      if (nextCount > cur.topLiftSets) {
        cur.topLiftSets = nextCount
        cur.topLiftName = lift.name
      }
    }
  }
  if (stats.size === 0) return null

  // Case 1: Overlap with a muscle still inside its evidence-based 48 h or 72 h recovery window
  const overlapping = recoveringNow
    .filter((f) => todayPrimarySet.has(f.muscle) && (stats.get(f.muscle)?.sets ?? 0) >= 2)
    .map((f) => f.muscle)

  if (overlapping.length > 0) {
    const primaryOverlap = overlapping[0]
    const st = stats.get(primaryOverlap)!
    const newestMs = Math.max(...overlapping.map((m) => stats.get(m)?.latestMs ?? 0))
    const when = newestMs > 0 ? recencyPhrase(new Date(newestMs), now) : 'recently'
    const overlapSlice = overlapping.slice(0, 2)
    const names = lowerNames(overlapping, 2)
    const capNames = `${names[0].toUpperCase()}${names.slice(1)}`
    const isLongWindow = st.hadFailure || st.hadLowerCompound || st.sets >= 8
    const waitDays = isLongWindow ? '2 to 3 days' : 'about 2 days'
    const liftPhrase = st.topLiftName ? `${st.topLiftSets} sets of ${st.topLiftName}` : `${st.sets} working sets`
    const freshSet = new Set(freshNow)
    const majorAlt = MAJOR_FRESH_ORDER.filter((m) => freshSet.has(m) && !todayPrimarySet.has(m))
    const altFresh = majorAlt.length > 0 ? majorAlt : freshNow.filter((m) => !todayPrimarySet.has(m))
    const altPhrase = altFresh.length > 0 ? `fresh ${lowerNames(altFresh, 2)}` : 'fresh muscles'
    const pluralGram = isPluralMuscles(overlapSlice)
    const needVerb = pluralGram ? 'need' : 'needs'
    const objPronoun = pluralGram ? 'them' : 'it'

    let text: string
    if (st.hadFailure) {
      text =
        coachSex === 'male'
          ? `${capNames} went to your limit on ${st.topLiftName ?? 'your last session'} ${when}. Failure sets need 2 to 3 days to bounce back, so switch to ${altPhrase} today.`
          : `You took ${names} all the way to your limit on ${st.topLiftName ?? 'your last session'} ${when}, which usually needs 2 to 3 days to recover. Switching to ${altPhrase} today keeps your sets strong.`
    } else if (isBeginner) {
      text = `Your ${names} worked hard ${when} (${liftPhrase}) and usually ${needVerb} ${waitDays} to rebuild. Training tired muscles two days in a row means lighter weights and fewer good reps, so switch to ${altPhrase} today.`
    } else if (coachSex === 'male') {
      text = `${capNames} took ${liftPhrase} ${when} and still ${needVerb} ${waitDays} to recharge. Hitting ${objPronoun} again early drops your reps, so switch to ${altPhrase} today.`
    } else {
      text = `Your ${names} took ${liftPhrase} ${when} and usually ${needVerb} ${waitDays} before full strength returns. Training ${objPronoun} again too soon lowers set quality, so switch to ${altPhrase} today.`
    }
    return {
      kind: 'overlap',
      text,
      workedMuscles: overlapping,
      focusMuscles: todayPrimary,
      suggestFreshBuild: true,
    }
  }

  // Case 2: Clean recovery spacing — explain in plain English why recently worked muscles are skipped today
  const skipped = [...stats.entries()]
    .filter(([m, st]) => !todayPrimarySet.has(m) && st.sets >= 2)
    .sort((a, b) => b[1].latestMs - a[1].latestMs || b[1].sets - a[1].sets)
    .map(([m]) => m)

  if (skipped.length === 0) return null
  const topSkipped = skipped.slice(0, 2)
  const leadMuscle = topSkipped[0]
  const leadStat = stats.get(leadMuscle)!
  const newestMs = Math.max(...topSkipped.map((m) => stats.get(m)?.latestMs ?? 0))
  const when = recencyPhrase(new Date(newestMs), now)
  const skippedNames = lowerNames(topSkipped, 2)
  const focusNames = lowerNames(todayPrimary, 2)
  const pluralSkipped = isPluralMuscles(topSkipped)
  const subjPronoun = pluralSkipped ? 'they recover' : 'it recovers'
  const subjNeed = pluralSkipped ? 'need' : 'needs'
  const subjRecharge = pluralSkipped ? 'recharge' : 'recharges'
  const objSkip = pluralSkipped ? 'them' : 'it'
  const liftRef = leadStat.topLiftName ? `${leadStat.topLiftSets} sets of ${leadStat.topLiftName}` : `${leadStat.sets} sets`
  const longWindow = leadStat.hadFailure || leadStat.hadLowerCompound || leadStat.sets >= 8
  const waitDays = longWindow ? '2 to 3 days' : 'about 2 days'
  const carryover = coachStyle === 'explain' ? secondaryCarryover(leadMuscle) : null
  const carryoverTail = carryover ? ` (${carryover})` : ''

  let text: string
  if (leadStat.hadFailure) {
    text =
      coachSex === 'male'
        ? `You took ${skippedNames} to your limit (${liftRef} ${when}). Those sets need 2 to 3 days to bounce back, so today works fresh ${focusNames}.`
        : `Because you took ${skippedNames} all the way to your limit on ${leadStat.topLiftName ?? 'your last session'} ${when}, full strength needs 2 to 3 days to return. Today skips those lifts and works fresh ${focusNames}.`
  } else if (leadStat.hadLowerCompound) {
    text =
      coachSex === 'male'
        ? `You logged ${liftRef} ${when}. Heavy leg lifts need 2 to 3 days before full strength comes back, so today trains fresh ${focusNames} while ${skippedNames} ${subjRecharge}.`
        : `Heavy leg lifts like ${leadStat.topLiftName ?? 'squats and hinges'} (${when}) need 2 to 3 days before full strength returns. Today leaves those out and works fresh ${focusNames}.`
  } else if (isBeginner) {
    text =
      coachStyle === 'straight'
        ? `You logged ${liftRef} on ${skippedNames} ${when}. Today gives ${skippedNames} ${waitDays} to rebuild and works fresh ${focusNames}.`
        : `Because you logged ${liftRef} ${when}${carryoverTail}, today leaves ${skippedNames} exercises out for ${waitDays} so ${subjPronoun} cleanly while you train fresh ${focusNames}.`
  } else if (coachSex === 'male') {
    if (coachStyle === 'straight') {
      text = `You did ${liftRef} on ${skippedNames} ${when}, which ${subjNeed} ${waitDays}. Today skips ${objSkip} and hits fresh ${focusNames}.`
    } else if (coachStyle === 'encouraging') {
      text = `You logged ${liftRef} ${when}, so giving ${skippedNames} ${waitDays} to rebuild lets you hit fresh ${focusNames} at full strength.`
    } else {
      text = `Because you logged ${liftRef} ${when}${carryoverTail}, ${skippedNames} ${subjNeed} ${waitDays} before full strength returns. Today leaves those exercises out so ${subjPronoun} cleanly while you train fresh ${focusNames}.`
    }
  } else {
    if (coachStyle === 'straight') {
      text = `You logged ${liftRef} ${when}, so today skips ${skippedNames} for ${waitDays} and works fresh ${focusNames}.`
    } else if (coachStyle === 'encouraging') {
      text = `After ${liftRef} ${when}, giving ${skippedNames} ${waitDays} lets those muscles come back stronger while you put clean work into fresh ${focusNames}.`
    } else {
      text = `Because you worked ${skippedNames} (${liftRef} ${when})${carryoverTail}, today leaves those exercises out for ${waitDays} so ${subjPronoun} fully while you train fresh ${focusNames}.`
    }
  }

  return {
    kind: 'protected',
    text,
    workedMuscles: topSkipped,
    focusMuscles: todayPrimary,
    suggestFreshBuild: false,
  }
}

export interface RestDayCardioOption {
  id: string
  title: string
  duration: string
  detail: string
}

export interface RestDayAlternativeSession {
  routine: Routine
  summary: string
  minutes: number
  reason: string
  targetLabel: string
}

export interface RestDayCautionPlan {
  severity: 'high' | 'moderate' | 'gentle'
  headline: string
  summary: string
  riskNote: string
  recentSessionName: string | null
  recentLiftName: string | null
  recoveringMuscles: MuscleId[]
  recoveringLevels: Partial<Record<MuscleId, number>>
  lightSession: RestDayAlternativeSession | null
  cardioOptions: RestDayCardioOption[]
  cardioNote: string
  fallbackRoutineName: string
  anywayNote: string
}

const UPPER_GROUP = new Set<MuscleId>(['chest', 'shoulders', 'lats', 'upper_back', 'biceps', 'triceps'])
const LOWER_GROUP = new Set<MuscleId>(['quads', 'hamstrings', 'glutes', 'lower_back', 'adductors', 'calves'])
const LEGS_FOR_CARDIO = new Set<MuscleId>(['quads', 'hamstrings', 'glutes', 'lower_back'])

const CANDIDATES_LOWER_FRESH = [
  'leg_extension',
  'seated_leg_curl',
  'standing_calf_raise',
  'dumbbell_calf_raise',
  'bodyweight_calf_raise',
  'cable_crunch',
  'crunch',
  'lying_leg_raise',
  'glute_bridge',
] as const

const CANDIDATES_UPPER_FRESH = [
  'dumbbell_curl',
  'cable_curl',
  'cable_triceps_pushdown',
  'dumbbell_overhead_triceps_extension',
  'dumbbell_lateral_raise',
  'cable_lateral_raise',
  'cable_face_pull',
  'cable_crunch',
  'forearm_plank',
  'crunch',
] as const

const CANDIDATES_LOW_STRAIN = [
  'cable_crunch',
  'crunch',
  'lying_leg_raise',
  'standing_calf_raise',
  'dumbbell_calf_raise',
  'bodyweight_calf_raise',
  'dumbbell_wrist_curl',
  'forearm_plank',
  'dumbbell_farmers_carry',
] as const

const CANDIDATES_GENTLE_TUNEUP = [
  'dumbbell_goblet_squat',
  'leg_extension',
  'cable_seated_row',
  'dumbbell_curl',
  'dumbbell_lateral_raise',
  'cable_crunch',
  'forearm_plank',
  'bodyweight_calf_raise',
] as const

const cleanProseName = (value: string): string => value.replace(/[—–-]+/g, ' ').replace(/\s+/g, ' ').trim()

function buildLightRestRoutine(input: {
  candidateIds: readonly string[]
  lifts: readonly Exercise[]
  equip: ReadonlySet<string>
  hiddenIds?: ReadonlySet<string>
  justSet: ReadonlySet<MuscleId>
  recoveringSet: ReadonlySet<MuscleId>
  targetLabel: string
  reason: string
}): RestDayAlternativeSession | null {
  const { candidateIds, lifts, equip, hiddenIds, justSet, recoveringSet, targetLabel, reason } = input
  const byId = new Map(lifts.map((l) => [l.id, l]))

  const touchesAny = (lift: Exercise, set: ReadonlySet<MuscleId>): boolean =>
    lift.primaryMuscles.some((m) => set.has(m)) || lift.secondaryMuscles.some((m) => set.has(m))

  const orderedPool: Exercise[] = []
  const seen = new Set<string>()
  for (const id of candidateIds) {
    const l = byId.get(id)
    if (!l || seen.has(l.id) || hiddenIds?.has(l.id) || !canDo(l, equip)) continue
    orderedPool.push(l)
    seen.add(l.id)
  }
  for (const l of lifts) {
    if (seen.has(l.id) || hiddenIds?.has(l.id) || !canDo(l, equip)) continue
    if (l.progressionCategory === 'isolation') {
      orderedPool.push(l)
      seen.add(l.id)
    }
  }

  // Strictly skip lifts touching just-worked muscles (primary or secondary), preferring non-recovering first.
  const freshOnly = orderedPool.filter((l) => !touchesAny(l, justSet) && !touchesAny(l, recoveringSet))
  const noJustWorked = orderedPool.filter((l) => !touchesAny(l, justSet))
  const fallbacks = orderedPool.filter((l) => !l.primaryMuscles.some((m) => justSet.has(m)) && l.progressionCategory === 'isolation')
  const safePool = freshOnly.length >= 3 ? freshOnly : noJustWorked.length >= 3 ? noJustWorked : fallbacks
  if (safePool.length === 0) return null

  const picked: Exercise[] = []
  const usedPrimaries = new Set<MuscleId>()
  for (const lift of safePool) {
    const p = lift.primaryMuscles[0]
    if (!p || !usedPrimaries.has(p)) {
      picked.push(lift)
      if (p) usedPrimaries.add(p)
    }
    if (picked.length === 4) break
  }
  for (const lift of safePool) {
    if (picked.length >= 3) break
    if (!picked.some((x) => x.id === lift.id)) picked.push(lift)
  }

  const slots: RoutineSlot[] = picked.map((lift, order) => ({
    exerciseId: lift.id,
    order,
    targetSets: 2,
    repMin: lift.defaultRepRange.min,
    repMax: lift.defaultRepRange.max,
    restSeconds: Math.min(lift.defaultRestSeconds, 75),
  }))

  const minutes = estimateMinutes(slots)
  const word = slots.length === 1 ? 'exercise' : 'exercises'
  return {
    routine: {
      id: 'adhoc_today',
      name: 'Light rest day session',
      isTemplate: false,
      scheduleDays: [],
      slots,
    },
    minutes,
    summary: `${slots.length} ${word} · about ${minutes} min · zero overlap with tired muscles`,
    reason,
    targetLabel,
  }
}

/**
 * Evidence-backed caution and concrete gym alternatives when a user taps Start workout on a scheduled rest day.
 * Cites recent sessions/lifts, lights up only recovering muscles, builds a zero-overlap light session filtered to
 * active equipment, and tailors cardio choices to avoid high-impact leg interference (Schumann et al., 2022).
 */
export function buildRestDayCaution(input: {
  fallbackRoutine: Routine | null
  recentSets: readonly LoggedSet[]
  workouts: readonly WorkoutTimeRow[]
  lifts?: readonly Exercise[]
  gym: Pick<GymProfile, 'equipmentIds'> | undefined
  hiddenIds?: ReadonlySet<string>
  now: Date
  coachSex: CoachSex
  coachStyle: CoachStyle
  isBeginner?: boolean
}): RestDayCautionPlan {
  const {
    fallbackRoutine,
    recentSets,
    workouts,
    gym,
    hiddenIds,
    now,
    coachSex,
    coachStyle,
    isBeginner = false,
  } = input
  const lifts = input.lifts && input.lifts.length > 0 ? input.lifts : LIFTS
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const equip = availableEquipment(gym ? gym.equipmentIds : EQUIPMENT.map((e) => e.id))

  const freshness = muscleFreshness(recentSets, lifts, now)
  const infoByMuscle = new Map(freshness.map((f) => [f.muscle, f]))
  const justWorked = freshness.filter((f) => f.status === 'just').map((f) => f.muscle)
  const recoveringOnly = freshness.filter((f) => f.status === 'recovering').map((f) => f.muscle)
  const recoveringMuscles = [...justWorked, ...recoveringOnly]

  const justSet = new Set<MuscleId>(justWorked)
  const recoveringSet = new Set<MuscleId>(recoveringOnly)
  const recoveringLevels: Partial<Record<MuscleId, number>> = {}
  for (const m of justWorked) recoveringLevels[m] = 0.95
  for (const m of recoveringOnly) recoveringLevels[m] = 0.6

  const nowMs = now.getTime()
  let latestSetAt = 0
  const liftCounts = new Map<string, number>()
  let hadFailure = false
  let hadLowerCompound = false
  let recentSetsCount = 0

  for (const s of recentSets) {
    if (s.setType === 'warmup') continue
    const at = new Date(s.completedAt).getTime()
    const lift = byId.get(s.exerciseId)
    if (!lift || !(nowMs - at < FRESHNESS_WINDOW_HOURS * HOUR_MS) || nowMs - at < 0) continue
    recentSetsCount += 1
    latestSetAt = Math.max(latestSetAt, at)
    if (isFailureSet(s)) hadFailure = true
    if (lift.progressionCategory === 'lower_compound') hadLowerCompound = true
    liftCounts.set(lift.name, (liftCounts.get(lift.name) ?? 0) + 1)
  }

  let recentLiftName: string | null = null
  let topCount = 0
  for (const [name, count] of liftCounts.entries()) {
    if (count > topCount) {
      topCount = count
      recentLiftName = name
    }
  }

  const recentWorkout = workouts
    .filter((w) => {
      const at = new Date(w.completedAt).getTime()
      return !Number.isNaN(at) && nowMs - at >= 0 && nowMs - at < FRESHNESS_WINDOW_HOURS * HOUR_MS
    })
    .sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1))[0]

  const recentSessionName = recentWorkout?.routineSnapshotName ? recentWorkout.routineSnapshotName : null
  const fallbackRoutineName = fallbackRoutine?.name ?? 'your next session'
  const fallbackPrimaries = fallbackRoutine
    ? [...new Set(fallbackRoutine.slots.flatMap((s) => byId.get(s.exerciseId)?.primaryMuscles ?? []))]
    : []
  const overlapsJust = fallbackPrimaries.some((m) => justSet.has(m))
  const overlapsRecovering = fallbackPrimaries.some((m) => recoveringSet.has(m))

  const severity: RestDayCautionPlan['severity'] =
    overlapsJust || justWorked.length > 0 ? 'high' : overlapsRecovering || recoveringOnly.length > 0 ? 'moderate' : 'gentle'

  const headline =
    severity === 'high'
      ? 'Take a pause before lifting today'
      : severity === 'moderate'
        ? 'Your muscles are still recovering'
        : 'Today is set as a rest day'

  const when = latestSetAt > 0 ? recencyPhrase(new Date(latestSetAt), now) : 'recently'
  const musclePhrase = recoveringMuscles.length > 0 ? lowerNames(recoveringMuscles, 3) : 'worked muscles'
  const plural = isPluralMuscles(recoveringMuscles.slice(0, 3))
  const cleanSession = recentSessionName ? cleanProseName(recentSessionName) : null
  const cleanLift = recentLiftName ? cleanProseName(recentLiftName) : null
  const cleanFallback = cleanProseName(fallbackRoutineName)

  let summary: string
  if (recoveringMuscles.length > 0) {
    const liftBit = cleanLift ? `, including ${cleanLift}` : recentSetsCount > 0 ? ` (${recentSetsCount} working sets)` : ''
    const sessionBit = cleanSession ? ` during ${cleanSession}` : ''
    summary =
      coachStyle === 'straight'
        ? `You trained ${musclePhrase}${sessionBit} ${when}${liftBit}. ${plural ? 'Those muscles are' : 'That muscle is'} still rebuilding.`
        : `You worked ${musclePhrase}${sessionBit} ${when}${liftBit}. Rest today lets ${plural ? 'those muscles' : 'that muscle'} finish rebuilding stronger.`
  } else {
    summary = 'Your schedule sets today as recovery so tendons and energy stay sharp for your next lifting day.'
  }

  let riskNote: string
  if (severity === 'high') {
    const hasLongWindow = hadFailure || hadLowerCompound || [...infoByMuscle.values()].some((f) => f.status !== 'fresh' && f.recoveryHours === 72)
    if (hasLongWindow) {
      riskNote =
        isBeginner || coachStyle === 'explain'
          ? 'Hitting the same tired muscles again within 24 hours drops your rep power and crowds tendon recovery, which takes 2 to 3 days to bounce back.'
          : 'Lifting recovering muscles too soon lowers barbell force and crowds tendon recovery across a 2 to 3 day window.'
    } else {
      riskNote =
        coachSex === 'male'
          ? 'Training the same muscles back to back cuts rep quality and gives joints less time to reset.'
          : 'Working tired muscles again so soon lowers strength output and squeezes tendon recovery before tomorrow.'
    }
  } else if (severity === 'moderate') {
    riskNote = 'Those muscles are partway through recovery, so heavy sets targeting them today often feel slower and drop reps.'
  } else {
    riskNote = 'Light gym work on non overlapping muscles or steady cardio keeps blood flowing without cutting into tomorrow.'
  }

  const upperTired = recoveringMuscles.some((m) => UPPER_GROUP.has(m))
  const lowerTired = recoveringMuscles.some((m) => LOWER_GROUP.has(m))
  const legsImpacted = recoveringMuscles.some((m) => LEGS_FOR_CARDIO.has(m))

  let lightSession: RestDayAlternativeSession | null
  if (upperTired && !lowerTired) {
    lightSession = buildLightRestRoutine({
      candidateIds: CANDIDATES_LOWER_FRESH,
      lifts,
      equip,
      hiddenIds,
      justSet,
      recoveringSet,
      targetLabel: 'Fresh legs, calves, and core',
      reason: 'Keeps chest, shoulders, back, and arms completely untouched while legs and core stay active.',
    })
  } else if (lowerTired && !upperTired) {
    lightSession = buildLightRestRoutine({
      candidateIds: CANDIDATES_UPPER_FRESH,
      lifts,
      equip,
      hiddenIds,
      justSet,
      recoveringSet,
      targetLabel: 'Light arms, shoulders, and core',
      reason: 'Skips squats, hinges, and heavy spine loading so tired lower muscles recharge cleanly.',
    })
  } else if (upperTired && lowerTired) {
    lightSession = buildLightRestRoutine({
      candidateIds: CANDIDATES_LOW_STRAIN,
      lifts,
      equip,
      hiddenIds,
      justSet,
      recoveringSet,
      targetLabel: 'Low strain core, calves, and grip',
      reason: 'Focuses strictly on calves, core, and grip work so your main tired movers stay rested.',
    })
  } else {
    lightSession = buildLightRestRoutine({
      candidateIds: CANDIDATES_GENTLE_TUNEUP,
      lifts,
      equip,
      hiddenIds,
      justSet,
      recoveringSet,
      targetLabel: 'Light full body tune up',
      reason: 'Short two set tune up at easy effort so you leave energized for your next session.',
    })
  }

  const cardioOptions: RestDayCardioOption[] = legsImpacted
    ? [
        {
          id: 'walk',
          title: 'Incline treadmill walk',
          duration: '20 to 30 min',
          detail: 'Easy conversational pace loosens stiff hips with zero pounding.',
        },
        {
          id: 'bike',
          title: 'Stationary bike spin',
          duration: '20 to 30 min',
          detail: 'Light resistance cycling boosts leg blood flow without joint impact.',
        },
        {
          id: 'mobility',
          title: 'Light mobility flow',
          duration: '10 to 15 min',
          detail: 'Gentle hip, knee, and spine motion to reduce stiffness before bed.',
        },
      ]
    : [
        {
          id: 'walk',
          title: 'Incline treadmill walk',
          duration: '20 to 30 min',
          detail: 'Steady walk raises heart rate while upper muscles stay relaxed.',
        },
        {
          id: 'bike',
          title: 'Stationary bike spin',
          duration: '20 to 30 min',
          detail: 'Comfortable steady cardio that supports fitness cleanly between lift days.',
        },
        {
          id: 'stairs',
          title: 'Steady stair climber',
          duration: '15 to 20 min',
          detail: 'Even lower body cardio while your legs are fresh and upper body rests.',
        },
      ]

  const cardioNote = legsImpacted
    ? 'Because your legs worked recently, choose walking or cycling and skip running or sprints today.'
    : 'Steady cardio on a separate rest day protects muscle size and strength while boosting recovery.'

  return {
    severity,
    headline,
    summary,
    riskNote,
    recentSessionName,
    recentLiftName,
    recoveringMuscles,
    recoveringLevels,
    lightSession,
    cardioOptions,
    cardioNote,
    fallbackRoutineName,
    anywayNote: `Moved your gym day? Start ${cleanFallback} anyway.`,
  }
}

const FOCUS_PRIMARY_CHECK: Record<'full' | 'upper' | 'lower' | 'push' | 'pull', readonly MuscleId[]> = {
  full: ['quads', 'chest', 'lats', 'hamstrings', 'shoulders', 'upper_back', 'glutes'],
  upper: ['chest', 'lats', 'shoulders', 'upper_back', 'triceps', 'biceps'],
  lower: ['quads', 'hamstrings', 'glutes', 'calves', 'lower_back'],
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['lats', 'upper_back', 'biceps', 'forearms', 'lower_back'],
}

/**
 * Flags when a manually selected focus in Build Today overlaps muscles still inside their 48 to 72 h recovery window.
 */
export function buildFocusOverlapCaution(input: {
  focus: 'full' | 'upper' | 'lower' | 'push' | 'pull'
  recentSets: readonly LoggedSet[]
  lifts?: readonly Exercise[]
  now: Date
}): { muscles: MuscleId[]; text: string } | null {
  const { focus, recentSets, now } = input
  if (recentSets.length === 0) return null
  const lifts = input.lifts && input.lifts.length > 0 ? input.lifts : LIFTS
  const targets = new Set(FOCUS_PRIMARY_CHECK[focus])
  const overlapping = muscleFreshness(recentSets, lifts, now)
    .filter((f) => (f.status === 'just' || f.status === 'recovering') && targets.has(f.muscle))
    .map((f) => f.muscle)

  if (overlapping.length === 0) return null
  const slice = overlapping.slice(0, 3)
  const names = lowerNames(slice, 3)
  const plural = isPluralMuscles(slice)
  return {
    muscles: overlapping,
    text: `Caution: ${names} ${plural ? 'are' : 'is'} still rebuilding from recent sets. Switch to Fresh muscles to avoid overlap.`,
  }
}
