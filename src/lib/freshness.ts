import { MUSCLES, muscleName, type MuscleId } from '../data/muscles'
import type { Exercise, LoggedSet, Routine } from '../db/schema'
import type { WorkoutTimeRow } from '../db/sessionReads'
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
}

export const FRESHNESS_WINDOW_HOURS = 72
const SPACING_WINDOW_HOURS = 120
const HOUR_MS = 3_600_000
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const weekdayLong = new Intl.DateTimeFormat(undefined, { weekday: 'long' })

/**
 * An estimate from logged sets, not advice. Looks at working sets (no warm-ups) in the last 72 hours, by each set's time.
 * Off-day sets count, the same as the weekly sets on the Body tab.
 * Just worked: under 24 h. Recovering: 24 to under 48 h, or 48 to under 72 h when the load is 8 or more. Fresh: the rest.
 */
export function muscleFreshness(sets: readonly LoggedSet[], lifts: readonly Exercise[], now: Date): MuscleFreshness[] {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const nowMs = now.getTime()
  const load = new Map<MuscleId, number>()
  const latest = new Map<MuscleId, number>()
  for (const s of sets) {
    const lift = byId.get(s.exerciseId)
    const at = new Date(s.completedAt).getTime()
    // A stamp after `now` (clock set back) counts as just now; NaN fails the comparison and is skipped.
    if (!lift || s.setType === 'warmup' || !(nowMs - at < FRESHNESS_WINDOW_HOURS * HOUR_MS)) continue
    const age = Math.max(nowMs - at, 0)
    const add = (m: MuscleId, w: number) => {
      load.set(m, (load.get(m) ?? 0) + w)
      latest.set(m, Math.min(latest.get(m) ?? age, age))
    }
    for (const m of lift.primaryMuscles) add(m, 1)
    for (const m of lift.secondaryMuscles) add(m, 0.5)
  }
  return MUSCLES.map(({ id }) => {
    const age = latest.get(id)
    const l = load.get(id) ?? 0
    if (age === undefined) return { muscle: id, status: 'fresh', hoursSince: null, load: 0 }
    const hours = age / HOUR_MS
    const status: Freshness = hours < 24 ? 'just' : hours < 48 || l >= 8 ? 'recovering' : 'fresh'
    return { muscle: id, status, hoursSince: hours, load: l }
  })
}

/** Muscle ids per group, in body order. */
export function freshnessGroups(sets: readonly LoggedSet[], lifts: readonly Exercise[], now: Date): Record<Freshness, MuscleId[]> {
  const out: Record<Freshness, MuscleId[]> = { just: [], recovering: [], fresh: [] }
  for (const m of muscleFreshness(sets, lifts, now)) out[m.status].push(m.muscle)
  return out
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

function lowerNames(ids: readonly MuscleId[], max = 3): string {
  return joinList(ids.slice(0, max).map((id) => muscleName(id).toLowerCase()))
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
}

export interface WeekRecoveryMap {
  levels: Partial<Record<MuscleId, number>>
  workedMuscles: WorkedMuscleItem[]
  freshMuscles: MuscleId[]
  totalWeekSets: number
}

/** Anatomical figure shading + muscle status chips for the current week (Mon-Sun) and 72 h freshness window. */
export function weekRecoveryMap(
  weekSets: readonly LoggedSet[],
  recentSets: readonly LoggedSet[],
  lifts: readonly Exercise[],
  now: Date,
): WeekRecoveryMap {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const fresh = muscleFreshness(recentSets, lifts, now)
  const statusById = new Map<MuscleId, Freshness>(fresh.map((f) => [f.muscle, f.status]))
  const primarySets = new Map<MuscleId, number>()
  const secondarySets = new Map<MuscleId, number>()
  let totalWeekSets = 0

  for (const s of weekSets) {
    if (s.setType === 'warmup') continue
    const lift = byId.get(s.exerciseId)
    if (!lift) continue
    totalWeekSets += 1
    for (const m of lift.primaryMuscles) primarySets.set(m, (primarySets.get(m) ?? 0) + 1)
    for (const m of lift.secondaryMuscles) secondarySets.set(m, (secondarySets.get(m) ?? 0) + 0.5)
  }

  const levels: Partial<Record<MuscleId, number>> = {}
  const workedMuscles: WorkedMuscleItem[] = []
  for (const { id } of MUSCLES) {
    const p = primarySets.get(id) ?? 0
    const weighted = p + (secondarySets.get(id) ?? 0)
    const status = statusById.get(id) ?? 'fresh'
    if (weighted > 0) {
      // Scale clearly on the silhouette so even 2-3 working sets read unmistakably as worked this week.
      levels[id] = Math.min(1, 0.35 + weighted / 10)
    } else if (status !== 'fresh') {
      levels[id] = status === 'just' ? 0.65 : 0.45
    }
    if (p > 0 || status !== 'fresh') {
      workedMuscles.push({ muscle: id, label: muscleName(id), sets: p, status })
    }
  }

  const rankStatus = (st: Freshness) => (st === 'just' ? 2 : st === 'recovering' ? 1 : 0)
  workedMuscles.sort((a, b) => rankStatus(b.status) - rankStatus(a.status) || b.sets - a.sets)

  const freshMuscles = fresh.filter((f) => f.status === 'fresh' && (primarySets.get(f.muscle) ?? 0) === 0).map((f) => f.muscle)
  return { levels, workedMuscles, freshMuscles, totalWeekSets }
}

export interface RestDayRecoveryBrief {
  lead: string
  beats: readonly CoachBriefingBeat[]
}

/** Grounded Theo / Tess rest-day recovery briefing tying sleep, protein, and next workout directly to worked muscles. */
export function buildRestDayRecovery(input: {
  map: WeekRecoveryMap
  next: { routine: Routine; dayName: string } | null
  lifts: readonly Exercise[]
  coachSex: CoachSex
  coachStyle: CoachStyle
}): RestDayRecoveryBrief {
  const { map, next, lifts, coachSex, coachStyle } = input
  const recovering = map.workedMuscles.filter((m) => m.status !== 'fresh')
  const focusList = (recovering.length > 0 ? recovering : map.workedMuscles).map((m) => m.muscle)
  const area = lowerNames(focusList, 3)
  const hasWork = focusList.length > 0

  let lead: string
  if (!hasWork) {
    lead = coachRestDayBriefing(coachSex, coachStyle, next?.routine.name, next?.dayName)
  } else {
    const setsWord = map.totalWeekSets === 1 ? '1 working set' : `${map.totalWeekSets} working sets`
    const volumeNote = map.totalWeekSets > 0 ? `${setsWord} across ${area} this week` : `${area} from your last session`
    if (coachSex === 'male') {
      if (coachStyle === 'straight') lead = `Rest day. ${volumeNote[0].toUpperCase()}${volumeNote.slice(1)}.`
      else if (coachStyle === 'encouraging') lead = `Rest day. ${volumeNote[0].toUpperCase()}${volumeNote.slice(1)}. Good work.`
      else lead = `Rest day. You put ${volumeNote}. Today is where those muscles rebuild.`
    } else {
      if (coachStyle === 'straight') lead = `Rest day. You logged ${volumeNote}.`
      else if (coachStyle === 'encouraging') lead = `Rest day. You put in ${volumeNote}, and today counts toward that progress.`
      else lead = `Rest day. Your ${area} did real work this week, and resting today lets that tissue rebuild stronger.`
    }
  }

  const sleepText = hasWork
    ? `Aim for 7 to 9 hours tonight. Muscle repair for your ${area} happens mainly during deep sleep.`
    : 'Protect 7 to 9 hours of sleep tonight so you start your next session rested.'

  const proteinText = hasWork
    ? `Include a solid protein source at each main meal today so your ${area} have what they need to rebuild. The daily total matters most.`
    : 'Include protein at each main meal today. The daily total matters more than any single meal.'

  let nextText: string
  if (next) {
    const byId = new Map(lifts.map((l) => [l.id, l]))
    const nextPrimary = [...new Set(next.routine.slots.flatMap((s) => byId.get(s.exerciseId)?.primaryMuscles ?? []))]
    const recoveringSet = new Set(focusList)
    const freshNext = nextPrimary.filter((m) => !recoveringSet.has(m))
    if (hasWork && freshNext.length > 0) {
      nextText = `${next.routine.name} on ${next.dayName} shifts the work to fresh ${lowerNames(freshNext, 3)} while your ${area} finish recovering.`
    } else if (hasWork) {
      nextText = `${next.routine.name} on ${next.dayName} gives your ${area} rest between sessions so you do not reload them too soon.`
    } else {
      nextText = `${next.routine.name} is next on ${next.dayName} (${next.routine.slots.length} ${next.routine.slots.length === 1 ? 'lift' : 'lifts'}).`
    }
  } else {
    nextText = 'When you feel ready, pick your next session or build a fresh-muscle workout.'
  }

  return {
    lead,
    beats: [
      { num: '01', label: 'Sleep', text: sleepText },
      { num: '02', label: 'Protein', text: proteinText },
      { num: '03', label: 'Next up', text: nextText },
    ],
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

/**
 * Training-day recovery-spacing note:
 * - Explains why today's session skips recently trained muscles so they recover ("because we worked chest on Monday...").
 * - Or warns calmly when today's plan overlaps still-recovering muscles and offers a 1-tap fresh-muscle swap.
 */
export function buildTrainingRecoveryNote(input: {
  todayRoutine: Routine | null
  recentSets: readonly LoggedSet[]
  lifts: readonly Exercise[]
  now: Date
  coachSex: CoachSex
  coachStyle: CoachStyle
}): TrainingRecoveryNoteData | null {
  const { todayRoutine, recentSets, lifts, now, coachSex, coachStyle } = input
  if (!todayRoutine || todayRoutine.slots.length === 0 || recentSets.length === 0) return null

  const byId = new Map(lifts.map((l) => [l.id, l]))
  const todayPrimary = [...new Set(todayRoutine.slots.flatMap((s) => byId.get(s.exerciseId)?.primaryMuscles ?? []))]
  if (todayPrimary.length === 0) return null
  const todayPrimarySet = new Set(todayPrimary)

  // Check active 72h freshness first for overlap protection
  const freshness = muscleFreshness(recentSets, lifts, now)
  const recoveringNow = freshness.filter((f) => f.status === 'just' || f.status === 'recovering')

  // Track latest working-set timestamp per primary muscle within last 5 days (120h)
  const nowMs = now.getTime()
  const latestPrimaryMs = new Map<MuscleId, number>()
  const primarySetCount = new Map<MuscleId, number>()
  for (const s of recentSets) {
    if (s.setType === 'warmup') continue
    const lift = byId.get(s.exerciseId)
    const at = new Date(s.completedAt).getTime()
    if (!lift || !(nowMs - at < SPACING_WINDOW_HOURS * HOUR_MS) || nowMs - at < 0) continue
    for (const m of lift.primaryMuscles) {
      latestPrimaryMs.set(m, Math.max(latestPrimaryMs.get(m) ?? 0, at))
      primarySetCount.set(m, (primarySetCount.get(m) ?? 0) + 1)
    }
  }
  if (latestPrimaryMs.size === 0) return null

  // Case 1: Overlap with a muscle that is still just-worked (<24h) or recovering (<48h / heavy <72h)
  const overlapping = recoveringNow
    .filter((f) => todayPrimarySet.has(f.muscle) && (primarySetCount.get(f.muscle) ?? 0) >= 2)
    .map((f) => f.muscle)

  if (overlapping.length > 0) {
    const newestMs = Math.max(...overlapping.map((m) => latestPrimaryMs.get(m) ?? 0))
    const when = newestMs > 0 ? recencyPhrase(new Date(newestMs), now) : 'recently'
    const names = lowerNames(overlapping, 2)
    const capNames = `${names[0].toUpperCase()}${names.slice(1)}`
    const text =
      coachSex === 'male'
        ? `${capNames} ${overlapping.length === 1 ? 'is' : 'are'} still recovering from ${when}. Switch to a fresh-muscle session so you do not keep loading ${overlapping.length === 1 ? 'it' : 'them'}.`
        : `Your ${names} ${overlapping.length === 1 ? 'is' : 'are'} still recovering from ${when}. Switching to fresh muscles today gives ${overlapping.length === 1 ? 'it' : 'them'} room to rebuild without extra pressure.`
    return {
      kind: 'overlap',
      text,
      workedMuscles: overlapping,
      focusMuscles: todayPrimary,
      suggestFreshBuild: true,
    }
  }

  // Case 2: Clean recovery split — explain why recently trained muscles are skipped today
  const skipped = [...primarySetCount.entries()]
    .filter(([m, c]) => !todayPrimarySet.has(m) && c >= 2)
    .sort((a, b) => (latestPrimaryMs.get(b[0]) ?? 0) - (latestPrimaryMs.get(a[0]) ?? 0) || b[1] - a[1])
    .map(([m]) => m)

  if (skipped.length === 0) return null
  const topSkipped = skipped.slice(0, 2)
  const newestMs = Math.max(...topSkipped.map((m) => latestPrimaryMs.get(m) ?? 0))
  const when = recencyPhrase(new Date(newestMs), now)
  const skippedNames = lowerNames(topSkipped, 2)
  const focusNames = lowerNames(todayPrimary, 2)

  let text: string
  if (coachSex === 'male') {
    if (coachStyle === 'straight') {
      text = `You trained ${skippedNames} ${when}. Today skips ${topSkipped.length === 1 ? 'it' : 'them'} for recovery and hits ${focusNames}.`
    } else if (coachStyle === 'encouraging') {
      text = `Because you worked ${skippedNames} ${when}, today gives ${topSkipped.length === 1 ? 'it' : 'them'} time to recover while you train fresh ${focusNames}.`
    } else {
      text = `Because you worked ${skippedNames} ${when}, today leaves those exercises out so ${topSkipped.length === 1 ? 'it recovers' : 'they recover'} fully while you train ${focusNames}.`
    }
  } else {
    if (coachStyle === 'straight') {
      text = `Because we worked your ${skippedNames} ${when}, today skips those lifts for recovery and focuses on ${focusNames}.`
    } else if (coachStyle === 'encouraging') {
      text = `You put solid work into your ${skippedNames} ${when}, so today gives ${topSkipped.length === 1 ? 'it' : 'them'} recovery time while we shift to fresh ${focusNames}.`
    } else {
      text = `Because we worked your ${skippedNames} ${when}, we left those exercises out today so your ${skippedNames} get full recovery while we train ${focusNames}.`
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
