import { muscleName, type MuscleId } from '../../data/muscles'
import { getActiveGymProfile } from '../../db/gymReads'
import { listRoutines } from '../../db/routineReads'
import { db, type Exercise, type GymProfile, type LoggedSet, type ProgressionState, type Routine } from '../../db/schema'
import { getSettings } from '../../db/settings'
import { liftSeries, weeklyStreak } from '../analytics'
import { pickCoachForDate, type CoachSex } from '../coach'
import { resolveCoachStyle } from '../coachStyle'
import { getBlockStatus } from '../trainingBlock'
import { displayWeightIn, type Unit } from '../units'
import { dayIndex, weekStart } from '../week'
import { estimateMinutes } from '../../screens/today/helpers'
import type { CoachContextPacket, CoachLiftSummary, CoachMuscleSummary } from './types'

export interface RawCoachData {
  packet: CoachContextPacket
  gym: GymProfile | null
  routines: Routine[]
  todayRoutine: Routine | null
  exercises: Exercise[]
  hiddenSwapLifts: string[]
}

const EIGHT_WEEKS_MS = 56 * 86_400_000

function computeTrend(series: { value: number }[]): 'up' | 'flat' | 'down' | 'new' {
  if (series.length < 2) return 'new'
  const recent = series[series.length - 1].value
  const prev = series[series.length - 2].value
  const delta = recent - prev
  if (delta > prev * 0.015) return 'up'
  if (delta < -prev * 0.02) return 'down'
  return 'flat'
}

function buildLiftSummary(
  ex: Exercise,
  sets: LoggedSet[],
  prog: ProgressionState | undefined,
  note: string | undefined,
  unit: Unit,
  repRange: string,
): CoachLiftSummary {
  const working = sets.filter((s) => (s.setType === 'working' || s.setType === 'failure') && s.reps >= 1)
  const sorted = [...working].sort((a, b) => a.completedAt.localeCompare(b.completedAt))
  const last = sorted[sorted.length - 1]
  const series = liftSeries(sorted, ex, unit)
  const bestE1rm = series.length > 0 ? Math.max(...series.map((p) => p.value)) : null
  const recentEffort = sorted
    .slice(-6)
    .map((s) => s.repsLeft)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const avgRepsLeft = recentEffort.length > 0 ? Math.round((recentEffort.reduce((a, b) => a + b, 0) / recentEffort.length) * 10) / 10 : null

  const targetWeight = prog
    ? displayWeightIn(
        { weightKg: prog.currentTargetWeightKg, displayWeight: prog.currentTargetDisplayWeight, loggedUnit: prog.currentUnit },
        unit,
      )
    : null

  return {
    exerciseId: ex.id,
    name: ex.name,
    equipment: ex.equipment,
    primaryMuscle: ex.primaryMuscles[0] ?? 'chest',
    targetWeight,
    repRange,
    lastSetLabel: last ? `${displayWeightIn(last, unit)} ${unit} x ${last.reps}` : null,
    bestE1rm,
    trend: computeTrend(series),
    consecutiveMissCount: prog?.consecutiveMissCount ?? 0,
    pendingResetConfirm: prog?.pendingResetConfirm ?? false,
    avgRepsLeft,
    note: note ?? null,
    setupCue: ex.cues?.setup ?? null,
    executionCue: ex.cues?.execution ?? null,
    mistakeCue: ex.cues?.mistake ?? null,
  }
}

/**
 * Assemble a compact, deterministic, privacy-clean local summary strictly from Dexie.
 * Excludes progress photos, body measurements, and raw timestamps so only training context enters prompts.
 */
export async function loadCoachData(opts?: { focusedLiftId?: string | null; now?: Date }): Promise<RawCoachData> {
  const now = opts?.now ?? new Date()
  const cutoffIso = new Date(now.getTime() - EIGHT_WEEKS_MS).toISOString()
  const weekIso = weekStart(now).toISOString()

  const [settings, activeGym, routines, exercises, sessions, recentSets, progressions, liftNotes] = await Promise.all([
    getSettings(),
    getActiveGymProfile(),
    listRoutines(),
    db.exercises.toArray(),
    db.sessions.toArray(),
    db.loggedSets.where('completedAt').aboveOrEqual(cutoffIso).toArray(),
    db.progressionState.toArray(),
    db.liftNotes.toArray(),
  ])
  const gym = activeGym ?? null

  const unit: Unit = settings.unitSystem
  const coachSex: CoachSex = pickCoachForDate(settings.coachChoice ?? 'both', now)
  const coachStyle = resolveCoachStyle(settings)
  const todayIdx = dayIndex(now)
  const todayRoutine = routines.find((r) => r.scheduleDays.includes(todayIdx)) ?? null
  const exById = new Map(exercises.map((e) => [e.id, e]))
  const progByEx = new Map<string, ProgressionState>()
  for (const p of progressions) {
    if (!progByEx.has(p.exerciseId) || p.consecutiveMissCount > (progByEx.get(p.exerciseId)?.consecutiveMissCount ?? 0)) {
      progByEx.set(p.exerciseId, p)
    }
  }
  const noteByEx = new Map(liftNotes.map((n) => [n.id, n.note]))
  const setsByEx = new Map<string, LoggedSet[]>()
  for (const s of recentSets) {
    const arr = setsByEx.get(s.exerciseId)
    if (arr) arr.push(s)
    else setsByEx.set(s.exerciseId, [s])
  }

  // Weekly sets done vs planned target per muscle
  const doneByMuscle = new Map<MuscleId, number>()
  const targetByMuscle = new Map<MuscleId, number>()
  for (const s of recentSets) {
    if (s.completedAt < weekIso || (s.setType !== 'working' && s.setType !== 'failure')) continue
    const ex = exById.get(s.exerciseId)
    if (!ex) continue
    for (const m of ex.primaryMuscles) doneByMuscle.set(m, (doneByMuscle.get(m) ?? 0) + 1)
  }
  for (const r of routines) {
    const mult = Math.max(1, r.scheduleDays.length)
    for (const slot of r.slots) {
      const ex = exById.get(slot.exerciseId)
      if (!ex) continue
      for (const m of ex.primaryMuscles) targetByMuscle.set(m, (targetByMuscle.get(m) ?? 0) + slot.targetSets * mult)
    }
  }
  const muscleIds = new Set<MuscleId>([...doneByMuscle.keys(), ...targetByMuscle.keys()])
  const muscles: CoachMuscleSummary[] = [...muscleIds]
    .map((m) => ({
      muscle: m,
      label: muscleName(m),
      done: doneByMuscle.get(m) ?? 0,
      target: targetByMuscle.get(m) ?? 0,
    }))
    .sort((a, b) => b.target - a.target || b.done - a.done)
    .slice(0, 8)

  // Candidate lifts: focused lift + today's lifts + stalled lifts + most recently trained lifts (max 10)
  const orderedIds: string[] = []
  const pushId = (id: string | null | undefined) => {
    if (id && exById.has(id) && !orderedIds.includes(id)) orderedIds.push(id)
  }
  pushId(opts?.focusedLiftId)
  if (todayRoutine) for (const slot of todayRoutine.slots) pushId(slot.exerciseId)
  for (const p of progressions) {
    if (p.consecutiveMissCount >= 2 || p.pendingResetConfirm) pushId(p.exerciseId)
  }
  const recentOrder = [...setsByEx.entries()]
    .sort((a, b) => (b[1][b[1].length - 1]?.completedAt ?? '').localeCompare(a[1][a[1].length - 1]?.completedAt ?? ''))
    .map(([id]) => id)
  for (const id of recentOrder) {
    if (orderedIds.length >= 10) break
    pushId(id)
  }

  const slotRangeByEx = new Map<string, string>()
  for (const r of routines) {
    for (const sl of r.slots) {
      if (!slotRangeByEx.has(sl.exerciseId)) slotRangeByEx.set(sl.exerciseId, `${sl.repMin}-${sl.repMax}`)
    }
  }

  const lifts: CoachLiftSummary[] = orderedIds.map((id) => {
    const ex = exById.get(id)!
    const repRange = slotRangeByEx.get(id) ?? `${ex.defaultRepRange.min}-${ex.defaultRepRange.max}`
    return buildLiftSummary(ex, setsByEx.get(id) ?? [], progByEx.get(id), noteByEx.get(id), unit, repRange)
  })
  const stalledLifts = lifts.filter((l) => l.consecutiveMissCount >= 2 || l.pendingResetConfirm)
  const focusedLift = opts?.focusedLiftId ? lifts.find((l) => l.exerciseId === opts.focusedLiftId) ?? null : null

  const workoutDates = sessions.map((s) => s.completedAt ?? s.startedAt)
  const s = weeklyStreak(workoutDates, routines, now)
  const block = getBlockStatus(settings.trainingBlock ?? null, now)
  const isEasyWeek = Boolean(block?.isEasyWeek)
  const easyWeekLabel = block ? `Week ${block.weekNumber} of ${block.lengthWeeks}` : null
  const availSet = gym ? new Set(gym.equipmentIds) : null
  if (availSet?.has('adjustable_bench')) availSet.add('flat_bench')
  const availCount = availSet ? availSet.size : 0

  const packet: CoachContextPacket = {
    generatedAt: now.toISOString(),
    unit,
    firstName: (settings.firstName ?? '').trim(),
    coachSex,
    coachStyle,
    gymName: gym?.name ?? 'Default gym',
    availableEquipmentCount: availCount,
    hasPlan: routines.length > 0,
    todayRoutineId: todayRoutine?.id ?? null,
    todayRoutineName: todayRoutine?.name ?? null,
    todayEstimatedMinutes: todayRoutine ? estimateMinutes(todayRoutine.slots) : 0,
    todayLiftCount: todayRoutine?.slots.length ?? 0,
    isRestDay: routines.length > 0 && !todayRoutine,
    isEasyWeek,
    easyWeekLabel,
    streakWeeks: s.weeks,
    sessionsThisWeek: s.thisWeek,
    sessionsTarget: s.target,
    totalCompletedWorkouts: settings.completedWorkoutsCount,
    muscles,
    lifts,
    stalledLifts,
    focusedLift,
  }

  return {
    packet,
    gym,
    routines,
    todayRoutine,
    exercises,
    hiddenSwapLifts: settings.hiddenSwapLifts ?? [],
  }
}

/** Compact plain-text grounding block (< ~700 tokens) fed into on-device models. */
export function formatContextForPrompt(packet: CoachContextPacket): string {
  const lines: string[] = [
    `Gym: ${packet.gymName} (${packet.availableEquipmentCount} equipment items, unit: ${packet.unit}).`,
    `Week progress: ${packet.sessionsThisWeek}/${packet.sessionsTarget} sessions done, ${packet.streakWeeks}-week streak, ${packet.totalCompletedWorkouts} total workouts.`,
  ]
  if (packet.todayRoutineName) {
    lines.push(`Today: ${packet.todayRoutineName} (${packet.todayLiftCount} lifts, ~${packet.todayEstimatedMinutes} min).`)
  } else if (packet.isRestDay) {
    lines.push('Today: Rest day.')
  } else {
    lines.push('Plan: Sample day (no saved plan yet).')
  }
  if (packet.isEasyWeek) {
    lines.push(`Easy week active (${packet.easyWeekLabel ?? 'lighter week'}): ~85% weight, 1 fewer set.`)
  }
  if (packet.focusedLift) {
    const f = packet.focusedLift
    lines.push(
      `Focused lift: ${f.name} | target ${f.targetWeight ?? 'starter'} ${packet.unit} for ${f.repRange} | last ${f.lastSetLabel ?? 'none'} | trend ${f.trend} | misses ${f.consecutiveMissCount}${f.setupCue ? ` | setup: ${f.setupCue}` : ''}.`,
    )
  }
  if (packet.stalledLifts.length > 0) {
    lines.push(
      `Stalled lifts: ${packet.stalledLifts.map((l) => `${l.name} (${l.consecutiveMissCount} misses${l.pendingResetConfirm ? ', reset ready' : ''})`).join('; ')}.`,
    )
  }
  if (packet.muscles.length > 0) {
    lines.push(`Weekly sets: ${packet.muscles.map((m) => `${m.label} ${m.done}/${m.target}`).join(', ')}.`)
  }
  if (packet.lifts.length > 0) {
    lines.push('Recent lifts:')
    for (const l of packet.lifts.slice(0, 6)) {
      const parts = [
        `${l.name}:`,
        l.targetWeight !== null ? `target ${l.targetWeight} ${packet.unit} (${l.repRange})` : `range ${l.repRange}`,
        l.lastSetLabel ? `last ${l.lastSetLabel}` : 'no sets yet',
        l.bestE1rm !== null ? `best ${l.bestE1rm} ${packet.unit}` : '',
        l.avgRepsLeft !== null ? `avg ${l.avgRepsLeft} reps left` : '',
        l.consecutiveMissCount >= 2 ? `stalled (${l.consecutiveMissCount} misses)` : '',
      ].filter(Boolean)
      lines.push(`- ${parts.join(', ')}`)
    }
  }
  return lines.join('\n')
}
