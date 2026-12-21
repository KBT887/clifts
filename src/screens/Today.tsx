import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getActiveGymProfile } from '../db/gymReads'
import { listLifts } from '../db/liftReads'
import { listRoutines } from '../db/routineReads'
import type { ActiveSession, Exercise, LoggedSet, ProgressionState, Routine } from '../db/schema'
import { getActiveSession, lastSessionSets, listProgressionStates, listWorkoutTimes, type WorkoutTimeRow } from '../db/sessionReads'
import { listLoggedSetsSince } from '../db/setReads'
import { getSettings, type Settings } from '../db/settings'
import { useLive } from '../db/useLive'
import { Button } from '../components/Button'
import { CoachFigure } from '../components/CoachFigure'
import type { RequireLegal } from '../components/Legal'
import { PlannedLiftRow } from '../components/LiftRow'
import type { UndoAction, UndoToastItem } from '../components/UndoToast'
import { MuscleRow } from '../components/VolumeBar'

import { SAMPLE_EXERCISES } from '../data/sampleExercises'
import { SAMPLE_TODAY as T } from '../data/sample'
import { formatSets } from '../lib/formatSets'
import { resolveCoachStyle } from '../lib/coachStyle'
import '../lib/install'
import { firstWeight, isStarterBeginner, progressionStateKey } from '../lib/progressionCore'
import { isTimedLift } from '../lib/timed'
import { easyWeekHoldSeconds, easyWeekSets, easyWeekWeight, getBlockStatus } from '../lib/trainingBlock'
import { displayWeightIn } from '../lib/units'
import { dayIndex, weekStart } from '../lib/week'
import { FULL_DAY_NAMES, estimateMinutes, formatScheme, nextTrainingDay, safeRead, scheduledDays, todayPrimaryVolume, todayRoutine } from './today/helpers'
import { WeekStrip } from './today/WeekStrip'

const InstallGuide = lazy(() => import('../components/InstallGuide').then((m) => ({ default: m.InstallGuide })))


const LiftDetailsSheet = lazy(() => import('./library/LiftDetailsSheet').then((m) => ({ default: m.LiftDetailsSheet })))
const LiftForm = lazy(() => import('../components/LiftForm').then((m) => ({ default: m.LiftForm })))
const UndoToast = lazy(() => import('../components/UndoToast').then((m) => ({ default: m.UndoToast })))
const CoachSheet = lazy(() => import('../components/CoachSheet').then((m) => ({ default: m.CoachSheet })))
const TodayKitCredit = lazy(() => import('../components/CoachKitCredit').then((m) => ({ default: m.TodayKitCredit })))
const TodayNote = lazy(() => import('../components/TodayNote').then((m) => ({ default: m.TodayNote })))
const BuildTodaySheet = lazy(() => import('./today/BuildTodaySheet').then((m) => ({ default: m.BuildTodaySheet })))
const loadRestBriefing = () => import('./today/RestDayBriefing')
const RestDayBriefing = lazy(() => loadRestBriefing().then((m) => ({ default: m.RestDayBriefing })))
const TrainingRecoveryNote = lazy(() => loadRestBriefing().then((m) => ({ default: m.TrainingRecoveryNote })))
const RestDayCautionSheet = lazy(() =>
  import('./today/RestDayCautionSheet').then((m) => ({ default: m.RestDayCautionSheet })),
)
const UpdateBanner = lazy(() => import('../components/UpdateBanner').then((m) => ({ default: m.UpdateBanner })))
const ShareAppButton = lazy(() => import('../components/ShareAppButton').then((m) => ({ default: m.ShareAppButton })))

const CHEVRON = (
  <svg width="16" height="16" viewBox="0 0 16 16" className="v32-chev" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 6L8 10L12 6" />
  </svg>
)

/** Follows the theme switch so only the matching hero photo is downloaded. */
function useIsLight(): boolean {
  const read = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
  const [light, setLight] = useState(read)
  useEffect(() => {
    const obs = new MutationObserver(() => setLight(read()))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return light
}

/** Reps of the heaviest set in the last session (ties go to the later set). */
function lastTopReps(sets: readonly LoggedSet[] | undefined): number | undefined {
  if (!sets || sets.length === 0) return undefined
  let best = sets[0]
  for (const st of sets) if (st.weightKg >= best.weightKg) best = st
  return best.reps
}

/** Figma "01 Today": real gym, plan and weekly sets when a plan is saved; sample preview on a first visit. */
export interface TodayProps {
  settings: Settings
  requireLegal: RequireLegal
  /** Midnight-aware local Date lifted in App so Today and App stay synced across midnight rollover. */
  now?: Date
  /** Local weekday index (0 = Mon ... 6 = Sun) matching `now`. */
  todayIndex?: number
  /** Pre-loaded/live routines from App; undefined while IndexedDB is still loading. */
  routines?: readonly Routine[]
  onChangeSettings: (patch: Partial<Settings>) => void
  onOpenSettings: () => void
  onDismissInstall: () => void
  onBackupSaved?: (iso: string) => void
  onOpenGym: () => void
  onOpenPlan: () => void
  onOpenBuild: () => void
  onStartAdhocWorkout: (routine: Routine) => void
  /** Guarded workout start (rest-day caution + legal gate), used by the coach nudge Start CTA. */
  onStartWorkout?: () => void
  /** Direct resume for an active in-progress workout. */
  onResumeWorkout?: () => void
  restCautionTick?: number
  onStartPlannedAnyway?: () => void
}

export function Today({ settings, requireLegal, now: nowProp, todayIndex: todayIndexProp, routines: routinesProp, onChangeSettings, onOpenSettings, onDismissInstall, onBackupSaved, onOpenGym, onOpenPlan, onOpenBuild, onStartAdhocWorkout, onStartWorkout, onResumeWorkout, restCautionTick = 0, onStartPlannedAnyway }: TodayProps) {
  const [fallbackNow, setFallbackNow] = useState(() => new Date())
  // Fallback midnight refresh when Today is rendered standalone without App's lifted clock.
  useEffect(() => {
    if (nowProp) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const fresh = new Date()
      setFallbackNow((prev) => (prev.toDateString() === fresh.toDateString() ? prev : fresh))
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [nowProp])
  const now = nowProp ?? fallbackNow
  const [detailsLiftId, setDetailsLiftId] = useState<string | null>(null)
  const [detailsMounted, setDetailsMounted] = useState(false)
  const [editingLift, setEditingLift] = useState<Exercise | null>(null)
  const [liftFormOpen, setLiftFormOpen] = useState(false)
  const [liftFormMounted, setLiftFormMounted] = useState(false)
  const [undo, setUndo] = useState<UndoToastItem | null>(null)
  const [undoMounted, setUndoMounted] = useState(false)
  const nextUndoId = useRef(0)
  const showUndo = useCallback((action: UndoAction) => {
    setUndoMounted(true)
    setUndo({ id: ++nextUndoId.current, ...action })
  }, [])
  const dismissUndo = useCallback(() => setUndo(null), [])
  const openEditLift = useCallback((lift: Exercise) => {
    setEditingLift(lift)
    setLiftFormMounted(true)
    setLiftFormOpen(true)
  }, [])
  const [coachOpen, setCoachOpen] = useState(false)
  const [coachMounted, setCoachMounted] = useState(false)
  const [buildTodayOpen, setBuildTodayOpen] = useState(false)
  const [buildTodayMounted, setBuildTodayMounted] = useState(false)
  const [buildTodayMode, setBuildTodayMode] = useState<'trim' | 'fresh'>('trim')
  const [restCautionOpen, setRestCautionOpen] = useState(false)
  const [restCautionMounted, setRestCautionMounted] = useState(false)
  const [handledCautionTick, setHandledCautionTick] = useState(0)
  if (restCautionTick > 0 && restCautionTick !== handledCautionTick) {
    setHandledCautionTick(restCautionTick)
    setRestCautionMounted(true)
    setRestCautionOpen(true)
  }
  const isLight = useIsLight()
  const [setsOpen, setSetsOpen] = useState(false)
  const todayIdx = todayIndexProp ?? dayIndex(now)
  const sinceIso = weekStart(now).toISOString()
  // 42 days, so the note can point at a real gain over the last two weeks and still count this week's sets.
  const since42Iso = new Date(now.getTime() - 42 * 86_400_000).toISOString()
  const unit = settings.unitSystem
  const coachChoice = settings.coachChoice ?? 'both'
  const coachStyle = resolveCoachStyle(settings)
  const showCoach = settings.showCoach !== false
  const openCoach = () => {
    setCoachMounted(true)
    setCoachOpen(true)
  }
  const openBuildToday = (mode: 'trim' | 'fresh' = 'trim') => {
    setBuildTodayMode(mode)
    setBuildTodayMounted(true)
    setBuildTodayOpen(true)
  }

  const figure = useLive(() => getSettings().then((s) => s.bodyFigure ?? 'mixed', () => 'mixed' as const), [])
  const gym = useLive(() => safeRead(() => getActiveGymProfile(), undefined), [])
  const liveRoutines = useLive(() => (routinesProp !== undefined ? Promise.resolve(routinesProp) : safeRead(() => listRoutines(), [] as Routine[])), [routinesProp])
  const routines = routinesProp ?? liveRoutines
  const storedLifts = useLive(() => safeRead(() => listLifts(), [] as Exercise[]), [])
  const recentSets = useLive(() => safeRead(() => listLoggedSetsSince(since42Iso), [] as LoggedSet[]), [since42Iso])
  const loggedSets = recentSets?.filter((s) => s.completedAt >= sinceIso)
  const workouts = useLive(() => safeRead(() => listWorkoutTimes(), [] as WorkoutTimeRow[]), [])
  const progressionStates = useLive(() => safeRead(() => listProgressionStates(), [] as ProgressionState[]), [])
  const activeSession = useLive(() => safeRead<ActiveSession | undefined>(() => getActiveSession(), undefined), [])

  const routinesLoading = routines === undefined
  const gymName = gym?.name ?? T.gym
  const hasPlan = routines !== undefined && routines.length > 0
  const lifts: readonly Exercise[] = useMemo(
    () => (storedLifts && storedLifts.length > 0 ? storedLifts : SAMPLE_EXERCISES),
    [storedLifts],
  )
  const liftById = useMemo(() => new Map(lifts.map((l) => [l.id, l])), [lifts])
  const detailsLift = useMemo(() => (detailsLiftId ? liftById.get(detailsLiftId) ?? null : null), [detailsLiftId, liftById])
  const progByKey = useMemo(() => new Map((progressionStates ?? []).map((st) => [st.stateKey, st])), [progressionStates])
  const starterBeginner = isStarterBeginner(settings.onboardingProfile)
  const activeLoggedCount = activeSession ? activeSession.draftSets.filter((s) => s.completed).length : 0

  const currentRoutine = hasPlan ? todayRoutine(routines!, todayIdx) : null
  const trainingDays = hasPlan ? scheduledDays(routines!) : null
  const blockStatus = hasPlan ? getBlockStatus(settings.trainingBlock, now) : null
  const isEasyWeek = Boolean(blockStatus?.isEasyWeek)
  const orderedSlots = currentRoutine ? [...currentRoutine.slots].sort((a, b) => a.order - b.order) : []
  const minutes = currentRoutine
    ? estimateMinutes(isEasyWeek ? orderedSlots.map((s) => ({ ...s, targetSets: easyWeekSets(s.targetSets) })) : orderedSlots)
    : 0
  const primaryVolume = currentRoutine ? todayPrimaryVolume(routines!, currentRoutine, lifts, loggedSets ?? [], now) : []
  const next = hasPlan && !currentRoutine ? nextTrainingDay(routines!, todayIdx) : null
  const noteProps = {
    settings,
    onChangeSettings,
    now,
    ready: workouts !== undefined && routines !== undefined && recentSets !== undefined,
    workouts: workouts ?? [],
    routines: routines ?? [],
    sets: recentSets ?? [],
    lifts: liftById,
    unit,
    activeSession: Boolean(activeSession),
    currentRoutine,
    minutes,
    onStart: () => (onStartWorkout ? onStartWorkout() : onResumeWorkout?.()),
  }
  const shownIds = (hasPlan ? orderedSlots : T.lifts).map((s) => s.exerciseId).join(',')
  const lastSetsByEx = useLive(
    () => safeRead(async () => new Map(await Promise.all(shownIds.split(',').filter(Boolean).map(async (id) => [id, await lastSessionSets(id)] as const))), new Map<string, LoggedSet[]>()),
    [shownIds],
  )
  // Same choice as the workout prefill: last logged session first, else a light start.
  const firstStart = (lift: Exercise | undefined, slot: { repMin: number; repMax: number }) =>
    lift && gym ? firstWeight(lastSetsByEx?.get(lift.id) ?? [], lift, slot, gym, unit, starterBeginner) : undefined

  // Sits directly under the day's headline, never above it: the session stays the hero.
  const noteCard = (
    <Suspense fallback={null}>
      <TodayNote {...noteProps} />
    </Suspense>
  )

  const kitCredit = showCoach ? (
    <Suspense fallback={<div className="h-11" aria-hidden="true" />}>
      <TodayKitCredit choice={coachChoice} date={now} />
    </Suspense>
  ) : null

  const plannedForSheet: Routine | null = !buildTodayMounted
    ? null
    : hasPlan
      ? currentRoutine
      : {
          id: 'sample_today',
          name: T.title,
          isTemplate: false,
          scheduleDays: [],
          slots: T.lifts.map((l, order) => ({ ...l, order })),
        }

  const buildTodayTrigger = (
    <button
      type="button"
      onClick={() => openBuildToday('trim')}
      className="press v32-menu-item w-full border-t border-line"
    >
      <span>Short on time or build today</span>
      <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0 text-muted" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 3.5L10.5 8L6 12.5" />
      </svg>
    </button>
  )

  const blockChip = blockStatus ? (
    <button type="button" onClick={onOpenPlan} data-testid="today-block-chip" className="press v32-mono-btn">
      <span className={isEasyWeek ? 'easy-ink' : undefined}>
        {`Week ${blockStatus.weekNumber} of ${blockStatus.lengthWeeks}${isEasyWeek ? ' · Easy week' : ''}`}
      </span>
    </button>
  ) : null

  const openDetails = (lift: Exercise) => {
    setDetailsMounted(true)
    setDetailsLiftId(lift.id)
  }

  const volumeRows = !hasPlan
    ? T.volume.map((v) => ({ key: v.muscle, muscle: v.muscle, done: v.done, target: v.target }))
    : primaryVolume.map((v) => ({ key: v.muscleId, muscle: v.muscle, done: v.done, target: v.target }))

  const plannedRows = !hasPlan
    ? T.lifts.map((l) => {
        const lift = liftById.get(l.exerciseId)
        const prog = progByKey.get(progressionStateKey(l.exerciseId, l.repMin, l.repMax))
        return { key: l.name, name: l.name, scheme: l.scheme, lift, prog, starter: prog ? undefined : firstStart(lift, l), easyWeight: undefined as number | undefined }
      })
    : orderedSlots.map((slot) => {
        const lift = liftById.get(slot.exerciseId)
        const prog = progByKey.get(progressionStateKey(slot.exerciseId, slot.repMin, slot.repMax))
        const starter = prog ? undefined : firstStart(lift, slot)
        const shownSlot = isEasyWeek
          ? {
              ...slot,
              targetSets: easyWeekSets(slot.targetSets),
              ...(isTimedLift(lift) ? { repMin: easyWeekHoldSeconds(slot.repMin), repMax: easyWeekHoldSeconds(slot.repMax) } : {}),
            }
          : slot
        let easyWeight: number | undefined
        if (isEasyWeek && lift) {
          const base = prog
            ? displayWeightIn({ weightKg: prog.currentTargetWeightKg, displayWeight: prog.currentTargetDisplayWeight, loggedUnit: prog.currentUnit }, unit)
            : lift.loadMode === 'bodyweight_plus_extra'
              ? 0
              : starter?.weight
          if (base !== undefined) {
            easyWeight = gym ? easyWeekWeight(base, lift.loadMode, gym, unit, lift.equipment, lift.progressionCategory) : base
          }
        }
        return { key: `${slot.order}-${slot.exerciseId}`, name: lift?.name ?? slot.exerciseId, scheme: formatScheme(shownSlot), lift, prog, starter, easyWeight }
      })

  const showTrainingDay = !hasPlan || Boolean(currentRoutine)
  const doneDays = useMemo(() => {
    const out = new Set<number>()
    for (const w of workouts ?? []) if (w.completedAt >= sinceIso) out.add(dayIndex(new Date(w.completedAt)))
    return out
  }, [workouts, sinceIso])
  const liftCount = showTrainingDay ? (currentRoutine ? orderedSlots.length : T.lifts.length) : 0
  const liftWord = liftCount === 1 ? 'lift' : 'lifts'
  const topVolume = volumeRows[0]
  const heroImg = (
    <img
      src={isLight ? '/v32/hero-barbell-light-2x.webp' : '/v32/hero-barbell-dark-2x.webp'}
      width={360}
      height={302}
      decoding="async"
      alt=""
      className="v32-hero-img"
    />
  )

  if (routinesLoading) {
    return (
      <div className="px-6 pt-3 pb-20" aria-busy="true" data-testid="today-loading">
        <div className="flex min-h-12 items-center justify-between gap-2">
          <span className="h-5 w-36 rounded-lg bg-surface-2" aria-hidden="true" />
          <span className="size-10 rounded-xl bg-surface-2" aria-hidden="true" />
        </div>
        <div className="mt-6 flex flex-col gap-3">
          <span className="h-4 w-24 rounded-md bg-surface-2" aria-hidden="true" />
          <span className="h-11 w-48 rounded-xl bg-surface-2" aria-hidden="true" />
          <span className="h-4 w-32 rounded-md bg-surface-2" aria-hidden="true" />
        </div>
        <div className="mt-8 flex flex-col gap-3">
          <span className="h-16 w-full rounded-xl bg-surface" aria-hidden="true" />
          <span className="h-16 w-full rounded-xl bg-surface" aria-hidden="true" />
          <span className="h-16 w-full rounded-xl bg-surface" aria-hidden="true" />
        </div>
      </div>
    )
  }

  return (
    <div className="px-6 pt-3 pb-20">
      <header className="flex min-h-12 items-center justify-between gap-x-2">
        <button type="button" className="hover-dim -ml-2 flex min-h-12 min-w-0 items-center gap-1 px-2 text-[1.0625rem] font-semibold" onClick={onOpenGym}>
          <span className="truncate">{gymName}</span>
          <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 6L8 10L12 6" />
          </svg>
        </button>
        <div className="flex shrink-0 items-center">
          <Suspense fallback={<span className="size-12 shrink-0" aria-hidden="true" />}>
            <ShareAppButton
              variant="icon"
              testId="today-share"
              onPress={() => {
                void import('../lib/haptics').then((m) => m.hapticSelection())
              }}
            />
          </Suspense>
          <button type="button" aria-label="Settings" onClick={onOpenSettings} className="hover-dim v32-gear shrink-0">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
        </div>
      </header>

      <Suspense fallback={null}>
        <UpdateBanner suppressed={activeLoggedCount > 0} />
      </Suspense>

      {activeSession && activeLoggedCount > 0 && onResumeWorkout && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-line-strong bg-surface px-4 py-3">
          <div className="min-w-0">
            <p className="truncate t-strong">{activeSession.routineSnapshotName} in progress</p>
            <p className="t-small text-muted">
              {activeLoggedCount} of {activeSession.draftSets.length} sets logged
            </p>
          </div>
          <Button variant="small" className="shrink-0" onClick={onResumeWorkout}>
            Resume
          </Button>
        </div>
      )}

      {showTrainingDay ? (
        <div className="pane-2 mt-2">
          <div className="min-w-0">
            <section className="v32-hero" aria-labelledby="session-title">
              {heroImg}
              <div className="v32-hero-copy flex flex-col">
                <p className="v32-mono">{blockChip ?? <span>{currentRoutine ? FULL_DAY_NAMES[todayIdx] : T.subtitle}</span>}</p>
                <h1 id="session-title" className="v32-title">
                  {currentRoutine ? currentRoutine.name : T.title}
                </h1>
                <p className="v32-meta">
                  {currentRoutine ? `${liftCount} ${liftWord} / ${minutes} min` : T.facts.join(' / ')}
                </p>
                <div className="v32-hero-actions">
                  <Button variant="small" onClick={onOpenPlan}>
                    Swap
                  </Button>
                  {showCoach && (
                    <CoachFigure choice={coachChoice} pose="kit" date={now} onClick={openCoach} testId="today-coach" className="h-[60px] w-[48px]" />
                  )}
                </div>
              </div>
            </section>

            {hasPlan && (
              <WeekStrip todayIndex={todayIdx} trainingDays={trainingDays ?? new Set<number>()} onOpenPlan={onOpenPlan} now={now} doneDays={doneDays} />
            )}

            <div className="mt-4 flex flex-col gap-3">
              {!hasPlan ? (
                <>
                  <p className="t-small text-muted">Sample day. Build your own plan in under a minute.</p>
                  <Button variant="secondary" onClick={onOpenBuild}>
                    Build my plan
                  </Button>
                </>
              ) : isEasyWeek ? (
                <div
                  data-testid="today-easy-week-banner"
                  className="easy-banner flex items-center gap-3 rounded-2xl px-4 py-3 t-small leading-[19px] text-ink"
                >
                  <span className="size-2 shrink-0 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
                  <p>Easy week. Lighter weights (~85%) and one fewer set. Your target weights stay saved.</p>
                </div>
              ) : null}
              {hasPlan && currentRoutine && recentSets && recentSets.length > 0 && (
                <Suspense fallback={null}>
                  <TrainingRecoveryNote
                    todayRoutine={currentRoutine}
                    recentSets={recentSets}
                    lifts={lifts}
                    now={now}
                    coachChoice={coachChoice}
                    coachStyle={coachStyle}
                    showCoach={showCoach}
                    isBeginner={Boolean(settings.onboardingProfile?.tuning?.beginner) || settings.completedWorkoutsCount < 12}
                    onOpenCoach={openCoach}
                    onOpenFreshBuild={() => openBuildToday('fresh')}
                  />
                </Suspense>
              )}
            </div>

            {noteCard}
          </div>

          <div className="min-w-0">
            <section className="mt-4" aria-labelledby="lifts-title">
              <div className="v32-section-head">
                <h2 id="lifts-title" className="v32-section-title">
                  Today&apos;s lifts
                </h2>
                <button type="button" className="press v32-link" onClick={onOpenPlan}>
                  Edit
                  <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 3.5L10.5 8L6 12.5" />
                  </svg>
                </button>
              </div>
              <ol>
                {plannedRows.map((r) => (
                  <PlannedLiftRow
                    key={r.key}
                    name={r.name}
                    scheme={r.scheme}
                    equipment={r.lift?.equipment ?? 'bodyweight'}
                    loadMode={r.lift?.loadMode ?? 'external'}
                    primaryMuscles={r.lift?.primaryMuscles}
                    secondaryMuscles={r.lift?.secondaryMuscles}
                    lastReps={lastTopReps(r.lift ? lastSetsByEx?.get(r.lift.id) : undefined)}
                    timed={isTimedLift(r.lift)}
                    unit={unit}
                    gym={gym}
                    progression={r.prog}
                    starter={r.starter}
                    easyWeight={r.easyWeight}
                    onSelect={r.lift ? () => openDetails(r.lift!) : undefined}
                  />
                ))}
              </ol>
              {buildTodayTrigger}
            </section>

            {volumeRows.length > 0 && topVolume && (
              <section className="v32-sets" aria-labelledby="volume-title">
                <button
                  type="button"
                  className="press v32-sets-toggle"
                  aria-expanded={setsOpen}
                  aria-controls="volume-list"
                  onClick={() => setSetsOpen((o) => !o)}
                >
                  <span id="volume-title">Sets this week</span>
                  <span>
                    {topVolume.muscle} {formatSets(topVolume.done)} / {formatSets(topVolume.target)}
                    {CHEVRON}
                  </span>
                </button>
                {setsOpen && (
                  <ul id="volume-list" className="v32-menu">
                    {volumeRows.map((v) => (
                      <MuscleRow key={v.key} muscle={v.muscle} done={v.done} target={v.target} />
                    ))}
                  </ul>
                )}
              </section>
            )}

            {kitCredit && <div className="mt-4">{kitCredit}</div>}
          </div>
        </div>
      ) : (
        <section className="mt-2 flex flex-col" aria-labelledby="session-title">
          <p className="v32-mono">
            <span>{FULL_DAY_NAMES[todayIdx]}</span>
            {blockChip && (
              <>
                <span aria-hidden="true" className="px-2">/</span>
                {blockChip}
              </>
            )}
          </p>
          <div className="flex items-center justify-between gap-3">
            <h1 id="session-title" className="v32-title">
              Rest day
            </h1>
            <Button variant="small" className="shrink-0" onClick={onOpenPlan}>
              Swap
            </Button>
          </div>
          {hasPlan && trainingDays && (
            <WeekStrip todayIndex={todayIdx} trainingDays={trainingDays} onOpenPlan={onOpenPlan} now={now} doneDays={doneDays} />
          )}
          <div className="v32-next">
            <div className="min-w-0">
              <p className="v32-mono">{next ? `Next up / ${next.dayName}` : 'Next up'}</p>
              <p className="v32-next-title">{next ? next.routine.name : 'No training days yet'}</p>
              <p className="v32-meta !mt-1 !text-[1rem]">
                {next ? `${next.routine.slots.length} ${next.routine.slots.length === 1 ? 'lift' : 'lifts'} / ${estimateMinutes(next.routine.slots)} min` : 'Add days in your plan.'}
              </p>
            </div>
            <button type="button" className="press v32-next-btn" aria-label="Short on time or build today" onClick={() => openBuildToday('trim')}>
              Build today
            </button>
          </div>
          <Suspense fallback={null}>
            <RestDayBriefing
              coachChoice={coachChoice}
              coachStyle={coachStyle}
              showCoach={showCoach}
              figure={figure}
              settings={settings}
              lifts={lifts}
              weekSets={loggedSets ?? []}
              recentSets={recentSets ?? []}
              workouts={workouts ?? []}
              now={now}
              next={next}
              onOpenCoach={openCoach}
              onOpenPlan={onOpenPlan}
            />
          </Suspense>
          {kitCredit && <div className="mt-4">{kitCredit}</div>}
        </section>
      )}

      {hasPlan && !currentRoutine && noteCard}

      <Suspense fallback={null}>
        <InstallGuide
          variant="card"
          dismissed={Boolean(settings.installGuideDismissedAt)}
          completedWorkouts={settings.completedWorkoutsCount}
          lastBackupAt={settings.lastBackupAt}
          onDismiss={onDismissInstall}
          onBackupSaved={onBackupSaved}
        />
      </Suspense>

      {detailsMounted && (
        <Suspense fallback={null}>
          <LiftDetailsSheet
            lift={detailsLift}
            onClose={() => setDetailsLiftId(null)}
            onEdit={openEditLift}
            onDeleted={showUndo}
            requireLegal={requireLegal}
            figure={figure}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            onChangeCoachStyle={(nextStyle) => onChangeSettings({ coachStyle: nextStyle })}
          />
        </Suspense>
      )}

      {liftFormMounted && (
        <Suspense fallback={null}>
          <LiftForm
            open={liftFormOpen}
            onClose={() => {
              setLiftFormOpen(false)
              setEditingLift(null)
            }}
            requireLegal={requireLegal}
            lift={editingLift}
          />
        </Suspense>
      )}

      {undoMounted && (
        <Suspense fallback={null}>
          <UndoToast item={undo} onDismiss={dismissUndo} placement="page" />
        </Suspense>
      )}

      {coachMounted && (
        <Suspense fallback={null}>
          <CoachSheet
            open={coachOpen}
            onClose={() => setCoachOpen(false)}
            date={now}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            onChangeChoice={(nextChoice) => onChangeSettings({ coachChoice: nextChoice })}
            onChangeStyle={(nextStyle) => onChangeSettings({ coachStyle: nextStyle })}
            onToggleShow={(nextShow) => onChangeSettings({ showCoach: nextShow })}
          />
        </Suspense>
      )}

      {buildTodayMounted && (
        <Suspense fallback={null}>
          <BuildTodaySheet
            open={buildTodayOpen}
            onClose={() => setBuildTodayOpen(false)}
            plannedRoutine={plannedForSheet}
            gym={gym}
            lifts={lifts}
            recentSets={recentSets ?? []}
            now={now}
            hasActiveWorkout={activeLoggedCount > 0}
            initialMode={buildTodayMode}
            onStartWorkout={onStartAdhocWorkout}
          />
        </Suspense>
      )}

      {restCautionMounted && (
        <Suspense fallback={null}>
          <RestDayCautionSheet
            open={restCautionOpen}
            onClose={() => setRestCautionOpen(false)}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            isBeginner={Boolean(settings.onboardingProfile?.tuning?.beginner) || settings.completedWorkoutsCount < 12}
            figure={figure}
            fallbackRoutine={routines?.[0] ?? next?.routine ?? null}
            gym={gym}
            lifts={lifts}
            recentSets={recentSets ?? []}
            workouts={workouts ?? []}
            now={now}
            onStartLightSession={onStartAdhocWorkout}
            onCustomizeFresh={() => {
              setRestCautionOpen(false)
              openBuildToday('fresh')
            }}
            onStartAnyway={() => {
              setRestCautionOpen(false)
              onStartPlannedAnyway?.()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
