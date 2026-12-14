import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { getActiveGymProfile } from '../db/gymReads'
import { listLifts } from '../db/liftReads'
import { listRoutines } from '../db/routineReads'
import type { ActiveSession, Exercise, LoggedSet, ProgressionState, Routine } from '../db/schema'
import { getActiveSession, lastSessionSets, listProgressionStates, listWorkoutTimes, type WorkoutTimeRow } from '../db/sessionReads'
import { listLoggedSetsSince } from '../db/setReads'
import { getSettings, type Settings } from '../db/settings'
import { useLive } from '../db/useLive'
import { Button } from '../components/Button'
import { Chip } from '../components/Chip'
import { CoachFigure } from '../components/CoachFigure'
import type { RequireLegal } from '../components/Legal'
import { PlannedLiftRow } from '../components/LiftRow'
import { MuscleRow } from '../components/VolumeBar'

import { SAMPLE_EXERCISES } from '../data/sampleExercises'
import { SAMPLE_TODAY as T } from '../data/sample'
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

const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

/** Figma "01 Today": real gym, plan and weekly sets when a plan is saved; sample preview on a first visit. */
export interface TodayProps {
  settings: Settings
  requireLegal: RequireLegal
  onChangeSettings: (patch: Partial<Settings>) => void
  onOpenSettings: () => void
  onDismissInstall: () => void
  onBackupSaved?: (iso: string) => void
  onOpenGym: () => void
  onOpenPlan: () => void
  onOpenBuild: () => void
  onStartAdhocWorkout: (routine: Routine) => void
  onResumeWorkout?: () => void
  restCautionTick?: number
  onStartPlannedAnyway?: () => void
}

export function Today({ settings, requireLegal, onChangeSettings, onOpenSettings, onDismissInstall, onBackupSaved, onOpenGym, onOpenPlan, onOpenBuild, onStartAdhocWorkout, onResumeWorkout, restCautionTick = 0, onStartPlannedAnyway }: TodayProps) {
  const [now, setNow] = useState(() => new Date())
  // Refresh local date if the installed PWA stays open across midnight.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const fresh = new Date()
      setNow((prev) => (prev.toDateString() === fresh.toDateString() ? prev : fresh))
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  const [detailsLift, setDetailsLift] = useState<Exercise | null>(null)
  const [detailsMounted, setDetailsMounted] = useState(false)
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
  const date = dateLabel.format(now)
  const todayIdx = dayIndex(now)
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
  const routines = useLive(() => safeRead(() => listRoutines(), [] as Routine[]), [])
  const storedLifts = useLive(() => safeRead(() => listLifts(), [] as Exercise[]), [])
  const recentSets = useLive(() => safeRead(() => listLoggedSetsSince(since42Iso), [] as LoggedSet[]), [since42Iso])
  const loggedSets = recentSets?.filter((s) => s.completedAt >= sinceIso)
  const workouts = useLive(() => safeRead(() => listWorkoutTimes(), [] as WorkoutTimeRow[]), [])
  const progressionStates = useLive(() => safeRead(() => listProgressionStates(), [] as ProgressionState[]), [])
  const activeSession = useLive(() => safeRead<ActiveSession | undefined>(() => getActiveSession(), undefined), [])

  const gymName = gym?.name ?? T.gym
  const hasPlan = (routines?.length ?? 0) > 0
  const lifts: readonly Exercise[] = useMemo(
    () => (storedLifts && storedLifts.length > 0 ? storedLifts : SAMPLE_EXERCISES),
    [storedLifts],
  )
  const liftById = useMemo(() => new Map(lifts.map((l) => [l.id, l])), [lifts])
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
    onStart: () => onResumeWorkout?.(),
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
    <Suspense fallback={<div className="h-9" aria-hidden="true" />}>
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
      className="press hover-surface -mx-2 -my-1 flex min-h-12 w-[calc(100%+16px)] items-center justify-between gap-2 rounded-xl px-2 text-left t-strong text-muted"
    >
      <span>Short on time or build today</span>
      <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 3.5L10.5 8L6 12.5" />
      </svg>
    </button>
  )

  const blockChip = blockStatus ? (
    <button
      type="button"
      onClick={onOpenPlan}
      data-testid="today-block-chip"
      className={`press flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold leading-none whitespace-nowrap ${
        isEasyWeek ? 'easy-pill' : 'glass-pill'
      }`}
    >
      {isEasyWeek
        ? `Easy week · Wk ${blockStatus.weekNumber}/${blockStatus.lengthWeeks}`
        : `Wk ${blockStatus.weekNumber}/${blockStatus.lengthWeeks}`}
    </button>
  ) : null

  const heroRight = showCoach ? (
    <CoachFigure choice={coachChoice} pose="kit" date={now} onClick={openCoach} testId="today-coach" className="h-[112px] w-[84px]" />
  ) : (
    <Button variant="small" className="shrink-0" onClick={onOpenPlan}>
      Swap
    </Button>
  )

  const openDetails = (lift: Exercise) => {
    setDetailsMounted(true)
    setDetailsLift(lift)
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

  return (
    <div className="px-6 pt-3 pb-8">
      <header className="flex min-h-6 flex-wrap items-center justify-between gap-x-2">
        <button type="button" className="hover-dim -ml-2 flex min-h-12 min-w-0 items-center gap-1 px-2 t-strong" onClick={onOpenGym}>
          <span className="truncate">{gymName}</span>
          <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 6L8 10L12 6" />
          </svg>
        </button>
        <div className="flex shrink-0 items-center">
          <span className="t-body text-muted">{date}</span>
          <button type="button" aria-label="Settings" onClick={onOpenSettings} className="hover-dim -mr-3 grid size-12 place-items-center rounded-xl">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 7H13M19 7H20M4 17H5M11 17H20" />
              <circle cx="16" cy="7" r="2.5" />
              <circle cx="8" cy="17" r="2.5" />
            </svg>
          </button>
        </div>
      </header>

      {hasPlan && trainingDays && <WeekStrip todayIndex={todayIdx} trainingDays={trainingDays} onOpenPlan={onOpenPlan} />}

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
        <div className="pane-2 mt-6">
          <div className="min-w-0">
            <section className="flex flex-col gap-3" aria-labelledby="session-title">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 break-words">
                  <h1 id="session-title" className="t-display">
                    {currentRoutine ? currentRoutine.name : T.title}
                  </h1>
                  <p className="mt-0.5 t-body text-muted">
                    {currentRoutine
                      ? `${FULL_DAY_NAMES[todayIdx]}, ${orderedSlots.length} ${orderedSlots.length === 1 ? 'lift' : 'lifts'}`
                      : T.subtitle}
                  </p>
                  {showCoach && (
                    <Button variant="small" className="mt-2.5" onClick={onOpenPlan}>
                      Swap
                    </Button>
                  )}
                </div>
                {heroRight}
              </div>
              <ul className="flex flex-wrap items-center gap-2" aria-label="Session facts">
                {currentRoutine ? (
                  <>
                    <Chip>{`${minutes} min`}</Chip>
                    <Chip>{`${orderedSlots.length} ${orderedSlots.length === 1 ? 'lift' : 'lifts'}`}</Chip>
                    {blockChip && <li>{blockChip}</li>}
                  </>
                ) : (
                  T.facts.map((f) => <Chip key={f}>{f}</Chip>)
                )}
              </ul>
              {kitCredit}
              {buildTodayTrigger}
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
                  <p>Easy week — lighter weights (~85%) and one fewer set. Your target weights stay saved.</p>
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
            </section>

            {noteCard}

            {volumeRows.length > 0 && (
              <section className="mt-6" aria-labelledby="volume-title">
                <div className="flex min-h-7 items-baseline justify-between gap-2">
                  <h2 id="volume-title" className="t-title">
                    Working sets this week
                  </h2>
                  <span className="t-small text-muted">Sets / target</span>
                </div>
                <ul>
                  {volumeRows.map((v) => (
                    <MuscleRow key={v.key} muscle={v.muscle} done={v.done} target={v.target} />
                  ))}
                </ul>
              </section>
            )}
          </div>

          <section className="mt-6 min-w-0" aria-labelledby="lifts-title">
            <div className="flex items-baseline justify-between">
              <h2 id="lifts-title" className="t-title">
                Lifts
              </h2>
              <span className="t-small text-muted">{plannedRows.length} planned</span>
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
                  figure={figure}
                  unit={unit}
                  gym={gym}
                  progression={r.prog}
                  starter={r.starter}
                  easyWeight={r.easyWeight}
                  onSelect={r.lift ? () => openDetails(r.lift!) : undefined}
                />
              ))}
            </ol>
          </section>
        </div>
      ) : (
        <section className="mt-6 flex flex-col gap-3" aria-labelledby="session-title">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <h1 id="session-title" className="t-display">
                Rest day
              </h1>
              <p className="mt-0.5 t-body text-muted">{next ? `Next: ${next.routine.name} on ${next.dayName}` : 'No training days scheduled yet.'}</p>
            </div>
            <Button variant="small" className="shrink-0" onClick={onOpenPlan}>
              Swap
            </Button>
          </div>
          {blockChip && <div className="flex">{blockChip}</div>}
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
          {buildTodayTrigger}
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
            onClose={() => setDetailsLift(null)}
            onEdit={() => {}}
            requireLegal={requireLegal}
            figure={figure}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            onChangeCoachStyle={(nextStyle) => onChangeSettings({ coachStyle: nextStyle })}
          />
        </Suspense>
      )}

      {coachMounted && (
        <Suspense fallback={null}>
          <CoachSheet
            open={coachOpen}
            onClose={() => setCoachOpen(false)}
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
