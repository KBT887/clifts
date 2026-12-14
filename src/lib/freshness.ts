import { MUSCLES, muscleName, type MuscleId } from '../data/muscles'
import type { Exercise, LoggedSet, Routine } from '../db/schema'
import type { WorkoutTimeRow } from '../db/sessionReads'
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
    topic: 'Sleep & muscle rebuilding',
    summary: 'Short sleep slows overnight muscle rebuilding by nearly a fifth and drops strength on big lifts like squats and deadlifts first.',
    reference: 'Knowles et al. (2018), J Sci Med Sport; Saner et al. (2020), J Physiol; Lamon et al. (2021), Physiol Rep',
  },
  {
    topic: 'Daily & meal-by-meal protein',
    summary: '49-study review puts strength-training protein around 1.6 to 2.2 g/kg/day (0.7 to 1.0 g/lb), spread across 3 to 4 meals plus optional slow protein before sleep.',
    reference: 'Morton et al. (2018), Br J Sports Med; Schoenfeld & Aragon (2018), JISSN; Snijders et al. (2019), Front Nutr',
  },
  {
    topic: '2 to 3 day spacing & failure sets',
    summary: 'Heavy leg lifts and sets pushed all the way to your limit take 2 to 3 days for full strength to return vs 1 to 2 days when stopping a rep or two shy.',
    reference: 'Korak et al. (2015), Int J Exerc Sci; Moran-Navarro et al. (2017), Eur J Appl Physiol; Damas et al. (2015), Sports Med',
  },
  {
    topic: 'Walking & warmth vs stretching & ice baths',
    summary: '99-study review shows walking, massage, and warm showers ease stiffness far better than static stretching; routine ice baths right after lifting slow muscle growth.',
    reference: 'Dupuy et al. (2018), Front Physiol; Roberts et al. (2015), J Physiol; Pinero et al. (2024), Eur J Sport Sci',
  },
  {
    topic: 'Carbs & rest-day hydration',
    summary: 'Everyday carbs refill worked-muscle fuel over 24 hours while steady water and normal lightly salted meals restore fluids.',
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
        ? `${nameLead} ${consecutiveDays} lifting days in a row across ${area}. Take a real day off so whole-body tiredness clears and strength comes back strong.`
        : `${nameLead} You trained ${consecutiveDays} days in a row across ${area}, so taking today completely off gives your body and muscles time to bounce back.`
  } else if (map.hadFailureSets) {
    lead =
      coachSex === 'male'
        ? `${nameLead} Pushing ${area} to the limit takes ${daysSpan} to bounce back instead of one. Today protects that strength.`
        : `${nameLead} Because you pushed ${area} all the way to the limit this week, full strength needs ${daysSpan} to return, and resting today locks those gains in.`
  } else if (map.hadLowerCompound) {
    const setsWord = map.totalWeekSets === 1 ? '1 working set' : `${map.totalWeekSets} working sets`
    lead =
      coachSex === 'male'
        ? `${nameLead} ${setsWord} including heavy lower-body lifts across ${area}. Give legs and core ${daysSpan} for full strength to return.`
        : `${nameLead} Lifting gives the signal, and rest is when muscles actually rebuild stronger. After heavy lower-body work across ${area} (${setsWord}), resting today lets your body catch up.`
  } else {
    const setsWord = map.totalWeekSets === 1 ? '1 working set' : `${map.totalWeekSets} working sets`
    if (coachSex === 'male') {
      if (coachStyle === 'straight') lead = `${nameLead} ${setsWord} across ${area}. Muscle rebuilds between sessions.`
      else if (coachStyle === 'encouraging') lead = `${nameLead} ${setsWord} across ${area} this week. Good work — now let those muscles rebuild.`
      else lead = `${nameLead} ${setsWord} across ${area}. Lifting gives the signal; rest is when muscle tissue actually rebuilds stronger.`
    } else {
      if (coachStyle === 'straight') lead = `${nameLead} ${setsWord} logged across ${area}. Today is for rebuilding.`
      else if (coachStyle === 'encouraging') lead = `${nameLead} You put in ${setsWord} across ${area}, and resting today turns that work into real strength.`
      else lead = `${nameLead} Your ${area} did real work this week (${setsWord}). Workouts only start the process — your body actually builds new strength here on rest days.`
    }
  }

  // 01 · Sleep (Watson 2015; Knowles 2018; Saner 2020; Lamon 2021; Gardiner 2023 caffeine cutoff)
  let sleepText: string
  if (!hasWork) {
    sleepText =
      'Aim for 7 to 9 hours on a steady bedtime and wake schedule. Good sleep keeps big multi-joint lifts strong and starts every week on full energy.'
  } else if (map.hadLowerCompound || consecutiveDays >= 3) {
    sleepText =
      coachStyle === 'straight'
        ? 'Get 8 to 9 hours tonight (at least 7). Stacking short nights under 6 hours drops squat and deadlift strength first; wrap up coffee 8 to 9 hours before bed.'
        : `Aim for 8 to 9 hours tonight (at least 7) in a cool, dark room. Short sleep under 6 hours drains big barbell lifts like squats and deadlifts first, so wrap up coffee 8 to 9 hours before bed and keep your bedtime steady.`
  } else if (map.hadFailureSets || map.totalWeekSets >= 12) {
    const verb = areaPlural ? 'rebuild' : 'rebuilds'
    sleepText =
      coachStyle === 'straight'
        ? `Aim for 7 to 9 hours tonight. Missing sleep slows how fast your ${area} ${verb} by nearly a fifth and makes warm-ups feel heavy.`
        : `Aim for 7 to 9 hours of steady sleep tonight. Even one super-short night slows down how fast your ${area} ${verb} by nearly a fifth and makes weights feel heavier next time — cut caffeine by early afternoon.`
  } else if (isBeginner) {
    sleepText = `Get 7 to 9 hours at roughly the same bedtime tonight. Deep sleep early in the night is when your body sends its strongest rebuilding wave to your ${area}, so put your phone away 30 minutes before bed and stop coffee about 8 hours earlier.`
  } else {
    sleepText = `Lock in 7 to 9 hours on a consistent sleep schedule. Most overnight rebuilding for your ${area} happens during deep sleep early in the night — wrap up coffee 8 to 9 hours before bed so you do not lose deep sleep.`
  }

  // 02 · Food & protein (Morton 2018 BJSM; Schoenfeld & Aragon 2018; Snijders 2019; Trommelen 2023; Kerksick 2018)
  let proteinText: string
  const needsCarbRefill = map.hadLowerCompound || map.totalWeekSets >= 12
  const validWeightKg = typeof bodyWeightKg === 'number' && Number.isFinite(bodyWeightKg) && bodyWeightKg >= 35 && bodyWeightKg <= 250

  if (validWeightKg) {
    const lowMult = goalIntent === 'lean' ? 1.8 : 1.6
    const lowG = round5(bodyWeightKg * lowMult)
    const highG = Math.max(lowG + 20, round5(bodyWeightKg * 2.2))
    const mealG = Math.min(50, Math.max(25, round5(bodyWeightKg * 0.4)))
    if (coachStyle === 'straight') {
      proteinText = `Eat full protein today: ${lowG}–${highG} g total (~${mealG} g across 3–4 meals).${needsCarbRefill ? ' Keep normal carbs (rice, potatoes, oats, fruit) to refill muscle fuel.' : ' Optional: cottage cheese or Greek yogurt 30–60 min before bed.'}`
    } else if (isBeginner) {
      const beRebuild = areaPlural ? 'are still rebuilding' : 'is still rebuilding'
      const base = `Do not cut back on protein just because you are resting — your ${area} ${beRebuild}. For your logged weight, aim for roughly ${lowG} to ${highG} g today (around ${mealG} g, or a palm-sized serving of chicken, fish, eggs, tofu, lentils, or Greek yogurt, at each main meal).`
      const extra = needsCarbRefill
        ? ' Keep everyday carbs like rice, potatoes, oats, or fruit in your meals so your muscles refill their fuel tanks for next session.'
        : ' If you are short at night, cottage cheese or Greek yogurt 30 to 60 minutes before bed helps overnight rebuilding — skip it if late food disturbs sleep.'
      proteinText = base + extra
    } else {
      const base = `Keep rest-day protein as steady as lifting days. For your logged weight, target ${lowG} to ${highG} g today — about ${mealG} g across 3 or 4 meals switches muscle repair on for your ${area}, and a busy day with larger meals still works well.`
      const extra = needsCarbRefill
        ? ' Keep normal carb foods like rice, potatoes, oats, or bread in your meals to refill muscle fuel over 24 hours.'
        : ' About 30 to 40 g of slow-digesting protein like cottage cheese or Greek yogurt 30 to 60 minutes before sleep keeps rebuilding going overnight.'
      proteinText = base + extra
    }
  } else {
    const ratio = unitSystem === 'kg' ? '1.6 to 2.2 g per kg of body weight' : '0.7 to 1.0 g per lb of body weight'
    const beRebuild = areaPlural ? 'are still rebuilding' : 'is still rebuilding'
    if (coachStyle === 'straight') {
      proteinText = isBeginner
        ? `Keep protein steady: build 3–4 meals around a palm-sized serving of meat, fish, eggs, tofu, lentils, or Greek yogurt.${needsCarbRefill ? ' Keep normal carbs to refill fuel.' : ''}`
        : `Keep protein steady at ${ratio} (~25–40 g across 3–4 meals).${needsCarbRefill ? ' Include normal carbs for fuel refill.' : ''}`
    } else if (isBeginner) {
      const base = hasWork
        ? `Keep eating full protein on rest days since your ${area} ${beRebuild} for 1 to 2 days after lifting. Center each of your 3 or 4 meals on a palm-sized portion of chicken, fish, eggs, tofu, lentils, or Greek yogurt — no need to count every gram.`
        : 'Build each of your 3 or 4 meals around a palm-sized serving of chicken, fish, eggs, tofu, lentils, or Greek yogurt so your muscles always have building blocks ready.'
      const extra = needsCarbRefill
        ? ' Include everyday carbs like rice, potatoes, oats, or fruit to top off muscle fuel for your next workout.'
        : ' A bowl of cottage cheese or Greek yogurt about an hour before bed can help overnight repair if dinner was light.'
      proteinText = base + extra
    } else {
      const base = hasWork
        ? `Do not cut protein on rest days — aim for ${ratio}, spread across 3 or 4 meals of roughly 25 to 40 g so your ${area} stay fed while rebuilding.`
        : `Aim for ${ratio}, split into 3 or 4 meals of about 25 to 40 g across the day.`
      const extra = needsCarbRefill
        ? ' Pair meals with rice, potatoes, oats, or fruit to refill drained muscle fuel within 24 hours.'
        : ' If you fall short before bed, 30 to 40 g of slow protein like cottage cheese or Greek yogurt supports overnight rebuilding unless eating late bothers your sleep.'
      proteinText = base + extra
    }
  }

  // 03 · Rest-day habits (Dupuy 2018; Roberts 2015; Pinero 2024; Afonso 2021; Cleveland Clinic hydration)
  let activeText: string
  if (consecutiveDays >= 3) {
    activeText =
      'Skip bonus workouts or leg circuits today so tiredness clears. Take a relaxed 15 to 30 minute walk, drink water with normal lightly salted meals (aim for pale-yellow urine), and rest up.'
  } else if (needsCarbRefill || map.totalWeekSets >= 14) {
    activeText =
      'A relaxed 20 to 30 minute walk plus steady water with normal salted meals helps move fluid and stiffness out of tired muscles. Skip ice baths right after lifting if muscle growth matters — cold water quiets the growth signal; choose a warm shower instead.'
  } else if (map.hadFailureSets || isBeginner) {
    activeText =
      'A light 20 minute walk, warm shower, or brief self-massage loosens stiffness much better than static stretching alone, which barely speeds recovery. You do not need to feel sore for a workout to count — drink water to pale-yellow urine and protect sleep.'
  } else if (hasWork) {
    activeText = `Take an easy 20 to 30 minute walk and drink water alongside normal lightly salted meals to keep circulation flowing to your ${area}. Skip cold plunges right after strength sessions — a warm shower feels good without slowing growth.`
  } else {
    activeText = 'A 20 to 30 minute relaxed walk and steady water with normal meals keep you loose and ready for your next workout.'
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
      nextText = `${next.routine.name} on ${next.dayName} shifts the work to fresh ${lowerNames(freshNext, 3)} while your ${area} ${finishVerb} ${daysSpan} recharge, so you can push full weights cleanly.`
    } else if (hasWork) {
      nextText = `Resting today gives your ${area} the ${daysSpan} of recovery needed before ${next.routine.name} on ${next.dayName} so weights stay strong.`
    } else {
      nextText = `${next.routine.name} is next on ${next.dayName} (${next.routine.slots.length} ${next.routine.slots.length === 1 ? 'lift' : 'lifts'}) with every muscle group fresh.`
    }
  } else {
    nextText = 'When you feel ready, pick your next planned workout or build a fresh-muscle session.'
  }

  return {
    lead,
    beats: [
      { num: '01', label: 'Sleep', text: sleepText },
      { num: '02', label: 'Food & protein', text: proteinText },
      { num: '03', label: 'Rest-day habits', text: activeText },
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
          ? `${capNames} went to the limit on ${st.topLiftName ?? 'your last session'} ${when}. Failure sets need 2 to 3 days to bounce back — switch to ${altPhrase} today.`
          : `You pushed ${names} all the way to the limit on ${st.topLiftName ?? 'your last session'} ${when}, which usually needs 2 to 3 days to recover. Switching to ${altPhrase} today keeps your lifts strong.`
    } else if (isBeginner) {
      text = `Your ${names} worked hard ${when} (${liftPhrase}) and usually ${needVerb} ${waitDays} to rebuild. Lifting tired muscles back-to-back means lighter weights and fewer solid reps — switch to ${altPhrase} today.`
    } else if (coachSex === 'male') {
      text = `${capNames} took ${liftPhrase} ${when} and still ${needVerb} ${waitDays} to recharge. Hitting ${objPronoun} again early drops rep output — switch to ${altPhrase} today.`
    } else {
      text = `Your ${names} took ${liftPhrase} ${when} and usually ${needVerb} ${waitDays} for full strength to come back. Training ${objPronoun} again too soon cuts rep quality — switch to ${altPhrase} today.`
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
        ? `You pushed ${skippedNames} to the limit (${liftRef} ${when}). Those sets need 2 to 3 days to bounce back, so today works fresh ${focusNames}.`
        : `Because you pushed ${skippedNames} all the way to the limit on ${leadStat.topLiftName ?? 'your last session'} ${when}, full strength takes 2 to 3 days to return. Today skips those lifts and trains fresh ${focusNames}.`
  } else if (leadStat.hadLowerCompound) {
    text =
      coachSex === 'male'
        ? `${liftRef} ${when} — big lower-body lifts take 2 to 3 days for full strength to come back. Today trains fresh ${focusNames} while ${skippedNames} ${subjRecharge}.`
        : `Heavy lower-body lifts like ${leadStat.topLiftName ?? 'squats and hinges'} (${when}) need 2 to 3 days for full strength to return. Today leaves those out and works fresh ${focusNames}.`
  } else if (isBeginner) {
    text =
      coachStyle === 'straight'
        ? `${liftRef} on ${skippedNames} ${when}. Giving ${skippedNames} ${waitDays} to rebuild while you train fresh ${focusNames}.`
        : `Because you logged ${liftRef} ${when}${carryoverTail}, today leaves ${skippedNames} exercises out for ${waitDays} so ${subjPronoun} cleanly while you work fresh ${focusNames}.`
  } else if (coachSex === 'male') {
    if (coachStyle === 'straight') {
      text = `${liftRef} on ${skippedNames} ${when} — ${subjNeed} ${waitDays}. Today skips ${objSkip} and hits fresh ${focusNames}.`
    } else if (coachStyle === 'encouraging') {
      text = `You logged ${liftRef} ${when}, so giving ${skippedNames} ${waitDays} to rebuild lets you hit fresh ${focusNames} at full strength.`
    } else {
      text = `Because you logged ${liftRef} ${when}${carryoverTail}, ${skippedNames} ${subjNeed} ${waitDays} for full strength to return. Today leaves those exercises out so ${subjPronoun} cleanly while you train fresh ${focusNames}.`
    }
  } else {
    if (coachStyle === 'straight') {
      text = `You logged ${liftRef} ${when}, so today skips ${skippedNames} for ${waitDays} recovery and trains fresh ${focusNames}.`
    } else if (coachStyle === 'encouraging') {
      text = `After ${liftRef} ${when}, spacing ${skippedNames} by ${waitDays} lets those muscles adapt stronger while you put clean work into fresh ${focusNames}.`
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
