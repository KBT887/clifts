import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import '../styles/v32-live.css'
import { BodyMap } from '../components/BodyMap'
import { Button } from '../components/Button'
import { CoachFigure } from '../components/CoachFigure'
import { CoachKitBanner } from '../components/CoachKitCredit'
import type { RequireLegal } from '../components/Legal'
import { LoadedBarbell } from '../components/LoadedBarbell'
import { Sheet } from '../components/Sheet'
import { StreakCard } from '../components/StreakCard'
import { UndoToast, type UndoToastItem } from '../components/UndoToast'
import { FIGURE_PAIR } from '../data/bodyart'
import { getCoachKitForAsset } from '../data/coachKits'
import { formatTargetMuscles, type MuscleId } from '../data/muscles'
import {
  addDraftSet,
  addSessionSlot,
  discardActiveSession,
  finishActiveSession,
  getActiveGymProfile,
  getActiveSession,
  getSettings,
  discardIfUntouched,
  listLifts,
  listExerciseHistory,
  listRoutines,
  logDraftSet,
  moveSessionSlot,
  removeDraftSet,
  removeSessionSlot,
  replaceSessionSlot,
  resolveSessionReset,
  restoreDraftSet,
  setActiveSlot,
  setDraftSetEffort,
  startActiveSession,
  toggleSessionOffDay,
  unlogDraftSet,
  updateDraftSet,
  updateRestTimer,
  updateSettings,
  useLive,
  type CoachStyle,
  type DraftSet,
  type Exercise,
  type Routine,
  type SetType,
  type UnitSystem,
} from '../db'
import { demoDisclosureText, demoFor, hasFormGuide } from '../data/demos'
import { listLiftSets, listLiftsWithHistory, listWorkoutDates } from '../db/history'
import { getLiftNote } from '../db/liftNotes'
import { LIFTS } from '../data/lifts'
import { SAMPLE_TODAY } from '../data/sample'
import { COACH_NAMES, coachAssetFor, coachStyleLabel, resolveCoachStyle } from '../lib/coach'
import { canShowStageForm, isDataSaverOn, isNewLiftForDemo, warmWorkoutDemos } from '../lib/demoCache'
import type { RepsLeft } from '../lib/effort'
import { cleanFirstName, finishLine, historyFacts, MAX_NAME, restLine } from '../lib/encourage'
import { epley, newRecord, sessionVolume, streakNote, weeklyStreak, type SetRow } from '../lib/analytics'
import { nextUp } from '../lib/liveExtras'
import { supersetLabels } from '../lib/supersets'
import { formatSeconds, isTimedLift } from '../lib/timed'
import { makeStoredWeight } from '../lib/units'
import { dayIndex } from '../lib/week'
import { hapticImpact, hapticNotification, hapticSelection } from '../lib/haptics'
import {
  LIFT_SWIPE_DEADZONE_PX,
  canStartLiftSwipe,
  classifyLiftSwipe,
  dampLiftSwipe,
  shouldCommitLiftSwipe,
} from '../lib/liftSwipe'
import { primeRestAudio } from '../lib/restTimer'
import { DemoFrame } from './library/DemoFrame'
import { LiftDetailsSheet } from './library/LiftDetailsSheet'
import { HistorySheet } from './live/HistorySheet'
import { LiveMenu, type LiveMenuItem } from './live/LiveMenu'
import { ManageLiftsSheet } from './live/ManageLiftsSheet'
import { ReplaceSheet } from './live/ReplaceSheet'
import { RestTimerDock } from './live/RestTimerDock'
import { SessionClock } from './live/SessionClock'
import { SessionLiftsSheet } from './live/SessionLiftsSheet'
import { SetTimeline } from './live/SetTimeline'
import { createMutationQueue } from './live/mutationQueue'
import { repRangeLabel } from './live/repRange'
import { nextOpenSlotIndex, setDisplayName, workingSetNumber } from './live/liveNav'
import { cleanBodyFigure } from '../lib/bodyFigure'
// Lazy inside, behind its own error boundary and loading stand-in.
import { SafeFormGuideSheet as FormGuideSheet } from './library/SafeFormGuideSheet'

const StarSheet = lazy(() => import('../components/PostWorkout').then((m) => ({ default: m.StarSheet })))
const LiftLibrary = lazy(() => import('./LiftLibrary').then((m) => ({ default: m.LiftLibrary })))
const LiftDemo = lazy(() => import('./library/LiftDemo'))
// Native shell only: voice set logging sits beside Log set (0 B in Web PWA builds).
const NativeVoiceSetControl = __NATIVE_SHELL__
  ? lazy(() => import('./live/NativeVoiceSetControl').then((m) => ({ default: m.NativeVoiceSetControl })))
  : null

export interface LiveSessionProps {
  open: boolean
  onClose: () => void
  /** Routine to start when no activeSession exists yet; null falls back to sample Upper A. */
  routine: Routine | null
  unit: UnitSystem
  requireLegal: RequireLegal
  coachStyle?: CoachStyle
  onChangeCoachStyle?: (style: CoachStyle) => void
}

function formatDuration(startedAt: string): string {
  const mins = Math.max(1, Math.round((Date.now() - Date.parse(startedAt)) / 60_000))
  return `${mins} min`
}

/**
 * Direction E Live Workout Screen: studio-lit LoadedBarbell, vertical set timeline, 1-tap set logging,
 * 0-tap lift auto-advance, instant strict-durability Dexie persistence, and timestamp-driven rest timer.
 */
export function LiveSession({ open, onClose, routine, unit, requireLegal, coachStyle, onChangeCoachStyle }: LiveSessionProps) {
  const sessionLoad = useLive(async () => ({ session: await getActiveSession().catch(() => undefined) }), [])
  const gymLoad = useLive(async () => ({ gym: await getActiveGymProfile().catch(() => undefined) }), [])
  const storedLifts = useLive(() => listLifts().catch(() => [] as Exercise[]), [])
  const liftsWithHistory = useLive(() => listLiftsWithHistory().catch(() => [] as string[]), [])
  const figure = useLive(() => getSettings().then((s) => s.bodyFigure ?? 'mixed', () => 'mixed' as const), [])

  const encourageSettings = useLive(
    () =>
      getSettings().then(
        (s) => ({
          name: cleanFirstName(s.firstName),
          workouts: s.completedWorkoutsCount,
          coachChoice: s.coachChoice ?? ('both' as const),
          coachStyle: resolveCoachStyle(s),
          showCoach: s.showCoach !== false,
          restPushEnabled: s.restPushEnabled === true,
        }),
        () => ({
          name: '',
          workouts: 0,
          coachChoice: 'both' as const,
          coachStyle: 'explain' as const,
          showCoach: true,
          restPushEnabled: false,
        }),
      ),
    [],
  )
  const resolvedCoachChoice = encourageSettings?.coachChoice ?? 'both'
  const resolvedCoachStyle = coachStyle ?? encourageSettings?.coachStyle ?? 'explain'
  const resolvedShowCoach = encourageSettings?.showCoach !== false
  const restPushEnabled = encourageSettings?.restPushEnabled === true

  const activeSession = sessionLoad?.session
  const gym = gymLoad?.gym

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [startAttempt, setStartAttempt] = useState(0)
  const [undoItem, setUndoItem] = useState<UndoToastItem | null>(null)
  // Session (by startedAt) whose live view is reopened from the finish summary ("Back to workout").
  const [reviewingKey, setReviewingKey] = useState<string | null>(null)
  // Writes run one after another: a tap that lands while an earlier write is in flight is queued, never dropped.
  const [queue] = useState(() =>
    createMutationQueue({
      onError: (e) => setError(e instanceof Error ? e.message : 'Could not save that change.'),
      onClearError: () => setError(null),
      onBusyChange: setBusy,
    }),
  )
  const undoIdRef = useRef(0)
  // Once Finish starts no other write is queued behind it (it would fail after the session closes): the queue
  // refuses them and the screen goes inert. The ref stops a double tap within one render.
  const finishingRef = useRef(false)
  const [finishing, setFinishing] = useState(false)
  const [weightError, setWeightError] = useState<string | null>(null)
  const [cuesOpen, setCuesOpen] = useState(false)
  const [formGuideOpen, setFormGuideOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const [liftsOverviewOpen, setLiftsOverviewOpen] = useState(false)
  const [liftAnim, setLiftAnim] = useState<{ slotIndex: number; dir: 'next' | 'prev' } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerMounted, setPickerMounted] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState<boolean | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [notes, setNotes] = useState('')
  const [nameDraft, setNameDraft] = useState('')
  const [stageState, setStageState] = useState<{
    sessionKey: string
    overrides: Map<string, 'load' | 'form'>
    failed: Set<string>
  }>(() => ({ sessionKey: '', overrides: new Map(), failed: new Set() }))
  const [restExpiredAt, setRestExpiredAt] = useState<string | null>(null)
  const [restAlertsBusy, setRestAlertsBusy] = useState(false)
  const [restAlertsHint, setRestAlertsHint] = useState<string | null>(null)
  const [isWidePane, setIsWidePane] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 960px)').matches,
  )
  const [cuesFoldState, setCuesFoldState] = useState<{ key: string; open: boolean } | null>(null)
  const initRunningRef = useRef(false)
  const restPushModRef = useRef<typeof import('../lib/restPush') | null>(null)
  const scheduledWebPushEndAtRef = useRef<string | null>(null)
  const scheduledWebPushSigRef = useRef<string | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const stageHostRef = useRef<HTMLDivElement>(null)
  const muscleCueId = useId()

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 960px)')
    const onChange = (e: MediaQueryListEvent) => setIsWidePane(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Start a fresh active session only after both activeSession and active gym have finished loading.
  useEffect(() => {
    if (!open || sessionLoad === undefined || gymLoad === undefined || activeSession !== undefined || initRunningRef.current) return
    initRunningRef.current = true
    setStartError(null)
    void import('../db/boot')
      .then((m) => m.bootSeed())
      .then(() => startActiveSession({ routine, gym, unit }))
      .catch((e: unknown) => {
        setStartError(e instanceof Error ? e.message : 'Could not start workout.')
      })
      .finally(() => {
        initRunningRef.current = false
      })
  }, [open, sessionLoad, gymLoad, activeSession, routine, gym, unit, startAttempt])

  const lifts: readonly Exercise[] = storedLifts && storedLifts.length > 0 ? storedLifts : LIFTS
  const liftById = useMemo(() => new Map(lifts.map((l) => [l.id, l])), [lifts])

  const slots = useMemo(() => activeSession?.slots ?? [], [activeSession?.slots])
  const orderedSlots = useMemo(() => [...slots].sort((a, b) => a.slotIndex - b.slotIndex), [slots])
  // Undo restores sets by slot position, so drop a pending Undo whenever lifts are added, removed, reordered or replaced.
  const slotLayout = orderedSlots.map((sl) => `${sl.slotIndex}:${sl.exerciseId}`).join(',')
  const lastSlotLayout = useRef(slotLayout)
  useEffect(() => {
    if (lastSlotLayout.current === slotLayout) return
    lastSlotLayout.current = slotLayout
    setUndoItem(null)
  }, [slotLayout])
  const supersetLabelBySlot = useMemo(() => {
    const labels = supersetLabels(orderedSlots)
    const map = new Map<number, string>()
    orderedSlots.forEach((sl, i) => {
      const lbl = labels[i]
      if (lbl) map.set(sl.slotIndex, lbl)
    })
    return map
  }, [orderedSlots])
  const draftSets = useMemo(() => activeSession?.draftSets ?? [], [activeSession?.draftSets])
  const sessionUnit: UnitSystem = activeSession?.unit ?? unit
  const activeSlotIndex = activeSession?.activeSlotIndex ?? 0
  const currentSlot = orderedSlots.find((s) => s.slotIndex === activeSlotIndex) ?? orderedSlots[0]
  const activeIdx = currentSlot ? Math.max(0, orderedSlots.findIndex((s) => s.slotIndex === currentSlot.slotIndex)) : 0
  const currentSupersetLabel = currentSlot ? (supersetLabelBySlot.get(currentSlot.slotIndex) ?? null) : null

  useEffect(() => {
    if (!open) return
    bodyRef.current?.closest('dialog')?.scrollTo({ top: 0 })
  }, [open, activeSlotIndex])
  const currentExercise = currentSlot ? liftById.get(currentSlot.exerciseId) : undefined
  const currentLiftId = currentExercise?.id
  const liftNote = useLive(() => (currentLiftId ? getLiftNote(currentLiftId) : Promise.resolve(undefined)), [currentLiftId])
  const [frontFigure, backFigure] = figure ? FIGURE_PAIR[cleanBodyFigure(figure)] : []
  const muscleLevels = useMemo(() => {
    const m: Partial<Record<MuscleId, number>> = {}
    for (const id of currentExercise?.secondaryMuscles ?? []) m[id] = 0.45
    for (const id of currentExercise?.primaryMuscles ?? []) m[id] = 1
    return m
  }, [currentExercise])
  const muscleLabels = useMemo(
    () => (currentExercise ? formatTargetMuscles(currentExercise.primaryMuscles, currentExercise.secondaryMuscles) : null),
    [currentExercise],
  )

  const currentSlotSets = useMemo(
    () => (currentSlot ? draftSets.filter((s) => s.slotIndex === currentSlot.slotIndex) : []),
    [draftSets, currentSlot],
  )
  const activeSet = useMemo(() => currentSlotSets.find((s) => !s.completed) ?? null, [currentSlotSets])
  const allCompletedCount = useMemo(() => draftSets.filter((s) => s.completed).length, [draftSets])
  const allDone = draftSets.length > 0 && allCompletedCount === draftSets.length
  // The thumb CTA turns from "Log set" into "Finish workout" under the same finger: hold it briefly so a double tap
  // on the last set cannot finish the workout before the finish screen is seen. Set by the last log tap.
  const [finishHold, setFinishHold] = useState(false)

  // Encouragement: the set just logged, and that lift's earlier sessions (tagged with the lift so a stale load is never used).
  const lastDone = useMemo(
    () => draftSets.filter((s) => s.completed).reduce<DraftSet | null>((a, s) => (!a || (s.completedAt ?? '') > (a.completedAt ?? '') ? s : a), null),
    [draftSets],
  )
  // Effort rating applies exclusively to the just-logged non-warmup set while resting.
  const rateableSet = lastDone && lastDone.setType !== 'warmup' ? lastDone : null
  const historyLoad = useLive(
    async () => (lastDone ? { id: lastDone.exerciseId, entries: await listExerciseHistory(lastDone.exerciseId).catch(() => []) } : undefined),
    [lastDone?.exerciseId],
  )
  const restEndAt = activeSession?.restTimerEndAt
  const sessionStartedAt = activeSession?.startedAt
  const sessionKey = open ? (sessionStartedAt ?? 'open') : ''

  // Track whether rest countdown is currently running so the body-map card swaps setup -> execution cue.
  useEffect(() => {
    if (!restEndAt) return
    const msLeft = Date.parse(restEndAt) - Date.now()
    const delay = Number.isFinite(msLeft) && msLeft > 0 ? msLeft : 0
    const id = window.setTimeout(() => setRestExpiredAt(restEndAt), delay)
    return () => window.clearTimeout(id)
  }, [restEndAt])
  const restActive = Boolean(restEndAt && restExpiredAt !== restEndAt)

  // Warm demo clips for every lift in the active workout on Start / Resume (skipped under Data Saver).
  const slotExerciseKey = useMemo(() => slots.map((s) => s.exerciseId).join('|'), [slots])
  useEffect(() => {
    if (!open || !slotExerciseKey) return
    void warmWorkoutDemos(slotExerciseKey.split('|'))
  }, [open, slotExerciseKey])

  const activeStageOverrides = stageState.sessionKey === sessionKey ? stageState.overrides : null
  const activeFailedClips = stageState.sessionKey === sessionKey ? stageState.failed : null
  const historySet = useMemo(() => (liftsWithHistory ? new Set(liftsWithHistory) : null), [liftsWithHistory])
  const dataSaver = isDataSaverOn()
  const currentDemo = currentExercise && !currentExercise.isCustom ? demoFor(currentExercise.id) : undefined
  const clipFailed = currentExercise ? Boolean(activeFailedClips?.has(currentExercise.id)) : false
  const showStageForm = canShowStageForm(Boolean(currentDemo) && !clipFailed, resolvedShowCoach, dataSaver)
  const showFormGuide = Boolean(currentExercise && !currentExercise.isCustom && hasFormGuide(currentExercise.id))
  const defaultStageView: 'load' | 'form' =
    showStageForm && currentExercise && historySet && isNewLiftForDemo(currentExercise.id, historySet) ? 'form' : 'load'
  const stageView: 'load' | 'form' =
    showStageForm && currentExercise ? (activeStageOverrides?.get(currentExercise.id) ?? defaultStageView) : 'load'
  const isAutoForm = Boolean(currentExercise && stageView === 'form' && !activeStageOverrides?.has(currentExercise.id))

  const setCurrentStageView = (next: 'load' | 'form') => {
    if (!currentExercise) return
    setStageState((prev) => {
      const same = prev.sessionKey === sessionKey
      const overrides = new Map(same ? prev.overrides : undefined)
      if (overrides.get(currentExercise.id) === next && same) return prev
      overrides.set(currentExercise.id, next)
      return { sessionKey, overrides, failed: same ? prev.failed : new Set() }
    })
  }

  const markClipFailed = (liftId: string) => {
    setStageState((prev) => {
      const same = prev.sessionKey === sessionKey
      const failed = new Set(same ? prev.failed : undefined)
      failed.add(liftId)
      return { sessionKey, overrides: same ? prev.overrides : new Map(), failed }
    })
  }
  const restFacts = useMemo(() => {
    if (!restEndAt || !lastDone || historyLoad?.id !== lastDone.exerciseId) return undefined
    const lift = liftById.get(lastDone.exerciseId)
    return lift ? historyFacts(historyLoad.entries, lift, sessionUnit) : undefined
  }, [restEndAt, lastDone, historyLoad, liftById, sessionUnit])
  const restIsPr = useMemo(() => {
    if (!lastDone || lastDone.setType === 'warmup' || lastDone.weight === null || !restFacts || restFacts.bestE1rm === null) return false
    const lift = liftById.get(lastDone.exerciseId)
    if (!lift || lift.loadMode !== 'external' || isTimedLift(lift)) return false
    const e = epley(lastDone.weight, lastDone.reps)
    return e !== null && Math.round(e * 10) / 10 > restFacts.bestE1rm
  }, [lastDone, restFacts, liftById])
  const restCoachAsset = useMemo(
    () => (restEndAt ? coachAssetFor(resolvedCoachChoice, restIsPr ? 'pr' : 'ready') : null),
    [restEndAt, resolvedCoachChoice, restIsPr],
  )
  const restEncouragement = useMemo(() => {
    if (!restEndAt || !sessionStartedAt || !lastDone || historyLoad?.id !== lastDone.exerciseId || !encourageSettings) return null
    const lift = liftById.get(lastDone.exerciseId)
    const activeSex = restCoachAsset?.sex
    return restLine({
      seed: sessionStartedAt,
      index: allCompletedCount,
      name: encourageSettings.name,
      setType: lastDone.setType,
      weight: lastDone.weight,
      reps: lastDone.reps,
      history: restFacts,
      external: lift?.loadMode === 'external' && !isTimedLift(lift),
      timed: isTimedLift(lift),
      liftSetsLeft: draftSets.filter((s) => s.slotIndex === lastDone.slotIndex && s.setType !== 'warmup' && !s.completed).length,
      doneTotal: allCompletedCount,
      totalSets: draftSets.length,
      coachSex: resolvedShowCoach ? activeSex : undefined,
      style: resolvedShowCoach ? resolvedCoachStyle : undefined,
    })
  }, [restEndAt, sessionStartedAt, lastDone, historyLoad, encourageSettings, liftById, restCoachAsset, restFacts, allCompletedCount, draftSets, resolvedShowCoach, resolvedCoachStyle])

  const restNext = useMemo(
    () =>
      restEndAt
        ? nextUp(draftSets, lastDone?.slotIndex ?? null, sessionUnit, (id) => liftById.get(id), {
            activeSlotIndex,
            labelOf: (slotIndex) => supersetLabelBySlot.get(slotIndex) ?? null,
          })
        : null,
    [restEndAt, draftSets, lastDone, sessionUnit, liftById, activeSlotIndex, supersetLabelBySlot],
  )

  // Finish screen: volume and records. Earlier completed sessions only (the active session is still a draft).
  const finishIds = allDone ? [...new Set(draftSets.map((s) => s.exerciseId))].join('|') : ''
  const priorLoad = useLive(
    async () =>
      finishIds
        ? Object.fromEntries(
            await Promise.all(finishIds.split('|').map(async (id) => [id, await listLiftSets(id).catch(() => [])] as const)),
          ) as Record<string, SetRow[]>
        : undefined,
    [finishIds],
  )
  const finishStats = useMemo(() => {
    if (!allDone) return null
    const rows = new Map<string, SetRow[]>()
    for (const s of draftSets) {
      if (!s.completed || s.weight === null) continue
      const row: SetRow = { sessionId: 'current', setType: s.setType, reps: s.reps, completedAt: s.completedAt ?? '', ...makeStoredWeight(s.weight, s.unit) }
      rows.set(s.exerciseId, [...(rows.get(s.exerciseId) ?? []), row])
    }
    let volume = 0
    const records: string[] = []
    for (const [id, current] of rows) {
      const lift = liftById.get(id)
      if (!lift) continue
      if (lift.loadMode === 'external' && !isTimedLift(lift)) volume += sessionVolume(current, sessionUnit)
      const rec = priorLoad?.[id] && newRecord(current, priorLoad[id], lift, sessionUnit)
      if (rec) {
        const desc =
          rec.metric === 'e1rm'
            ? `new best e1RM ${rec.value} ${sessionUnit}`
            : rec.metric === 'seconds'
              ? `longest hold ${formatSeconds(rec.value)}`
              : `most reps ${rec.value}`
        records.push(`${lift.name} · ${desc}`)
      }
    }
    return { volume: Math.round(volume), records }
  }, [allDone, draftSets, liftById, priorLoad, sessionUnit])

  // Finish screen: live weekly streak preview including the workout being finished right now.
  const finishStreakData = useLive(
    async () =>
      allDone
        ? {
            dates: await listWorkoutDates().catch(() => [] as string[]),
            routines: await listRoutines().catch(() => [] as Routine[]),
          }
        : undefined,
    [allDone],
  )
  const finishStreak = useMemo(() => {
    const finishedIso = lastDone?.completedAt ?? activeSession?.startedAt
    if (!allDone || !finishStreakData || !finishedIso) return null
    const at = new Date(finishedIso)
    const before = weeklyStreak(finishStreakData.dates, finishStreakData.routines, at)
    const after = weeklyStreak([...finishStreakData.dates, finishedIso], finishStreakData.routines, at)
    const previousRatio = before.target > 0 ? Math.min(1, before.thisWeek / before.target) : 0
    return { before, after, todayIndex: dayIndex(at), previousRatio }
  }, [allDone, finishStreakData, lastDone?.completedAt, activeSession?.startedAt])

  const heroWeight = useMemo(() => {
    if (activeSet) return activeSet.weight
    const last = [...currentSlotSets].reverse().find((s) => s.weight !== null)
    return last?.weight ?? null
  }, [activeSet, currentSlotSets])

  const finishCoachAsset = useMemo(
    () => coachAssetFor(resolvedCoachChoice, finishStats && finishStats.records.length > 0 ? 'pr' : 'kit'),
    [resolvedCoachChoice, finishStats],
  )
  const finishText = useMemo(
    () =>
      activeSession && encourageSettings
        ? finishLine({
            seed: activeSession.startedAt,
            index: allCompletedCount,
            name: encourageSettings.name,
            workoutCount: encourageSettings.workouts + 1,
            coachSex: resolvedShowCoach ? finishCoachAsset.sex : undefined,
            style: resolvedShowCoach ? resolvedCoachStyle : undefined,
          })
        : null,
    [activeSession, encourageSettings, allCompletedCount, resolvedShowCoach, finishCoachAsset.sex, resolvedCoachStyle],
  )

  const title = activeSession?.routineSnapshotName ?? routine?.name ?? SAMPLE_TODAY.title

  const runMutation = queue.run

  const showUndo = (label: string, undo: () => Promise<unknown>) => {
    undoIdRef.current += 1
    setUndoItem({
      id: undoIdRef.current,
      label,
      // A failed undo rejects so the toast stays up (and can be retried) instead of reading as done.
      undo: async () => {
        if (!(await runMutation(undo))) throw new Error('Undo failed')
        return true
      },
    })
  }

  const reviewing = Boolean(sessionStartedAt && reviewingKey === sessionStartedAt)
  const showSummary = allDone && !reviewing

  const handleUpdateSet = (setId: string, patch: Partial<Pick<DraftSet, 'weight' | 'reps' | 'setType'>>) => {
    setWeightError(null)
    return runMutation(() => updateDraftSet(setId, patch))
  }

  const handleRateEffort = (setId: string, repsLeft: RepsLeft | null) => {
    void runMutation(() => setDraftSetEffort(setId, repsLeft))
  }

  // Logs from the stored session, after any queued edit (e.g. the typed weight the tap just blurred) has landed.
  const logQueued = (setId: string, before?: () => Promise<unknown>) => {
    setWeightError(null)
    void runMutation(async () => {
      if (before) await before()
      const cur = await getActiveSession()
      const target = cur?.draftSets.find((s) => s.id === setId)
      if (!cur || !target || target.completed) return
      if (target.weight === null) {
        setWeightError('Enter a working weight above before logging.')
        return
      }
      hapticImpact('medium')
      if (cur.draftSets.filter((s) => !s.completed).length === 1) {
        setFinishHold(true)
        setTimeout(() => setFinishHold(false), 800)
      }
      await logDraftSet(setId)
      setReviewingKey(null)
      showUndo(`${setDisplayName(cur.draftSets, target)} logged`, () => unlogDraftSet(setId))
    })
  }

  const handleLogSetById = (setId: string) => {
    const target = draftSets.find((s) => s.id === setId)
    if (!target || target.completed) return
    primeRestAudio()
    logQueued(setId)
  }

  const handleLogActiveSet = () => {
    if (!activeSet) return
    handleLogSetById(activeSet.id)
  }

  const handleVoiceConfirmSet = (setId: string, patch: { weight: number; reps: number; setType?: SetType }) => {
    const target = draftSets.find((s) => s.id === setId)
    if (!target || target.completed) return
    primeRestAudio()
    logQueued(setId, () => updateDraftSet(setId, patch))
  }

  const handleAddSet = (slotIndex: number) => {
    void runMutation(async () => {
      const next = await addDraftSet(slotIndex)
      const added = next.draftSets.filter((s) => s.slotIndex === slotIndex).reduce((a, s) => (s.setOrder > a.setOrder ? s : a))
      showUndo(`${setDisplayName(next.draftSets, added)} added`, () => removeDraftSet(added.id))
    })
  }

  const handleDeleteSet = (setId: string) => {
    const target = draftSets.find((s) => s.id === setId)
    if (!target) return
    const label = setDisplayName(draftSets, target)
    void runMutation(async () => {
      const { removed, position } = await removeDraftSet(setId)
      showUndo(`${label} deleted`, () => restoreDraftSet(removed, position))
    })
  }

  const handleAdjustRest = (deltaSeconds: number) => {
    if (!activeSession?.restTimerEndAt) return
    const curEnd = Date.parse(activeSession.restTimerEndAt)
    const base = Math.max(Date.now(), Number.isFinite(curEnd) ? curEnd : Date.now())
    const nextEnd = base + deltaSeconds * 1000
    if (nextEnd <= Date.now()) {
      void runMutation(() => updateRestTimer(null, 0))
    } else {
      const nextDur = Math.max(15, (activeSession.restDurationSeconds ?? 90) + deltaSeconds)
      void runMutation(() => updateRestTimer(new Date(nextEnd).toISOString(), nextDur))
    }
  }

  const handleSkipRest = () => {
    void runMutation(() => updateRestTimer(null, 0))
  }

  // Native shell only (__NATIVE_SHELL__ === true; eliminated to 0 B in Web PWA builds):
  // sync OS-scheduled rest alert + iOS Live Activity / Android ongoing chronometer and receive +15s / Skip actions.
  const nativeRestActionRef = useRef({ adjust: handleAdjustRest, skip: handleSkipRest })
  useEffect(() => {
    nativeRestActionRef.current = { adjust: handleAdjustRest, skip: handleSkipRest }
  })

  const restDurationSec = activeSession?.restDurationSeconds ?? 0
  const currentExerciseName = currentExercise?.name ?? title
  useEffect(() => {
    if (typeof __NATIVE_SHELL__ === 'undefined' || !__NATIVE_SHELL__) return
    void import('../lib/native/restNotifications')
      .then((m) =>
        m.syncNativeRestTimer({
          endAt: restEndAt ?? null,
          durationSeconds: restDurationSec,
          exerciseName: currentExerciseName,
          sessionName: title,
          nextLabel: restNext,
        }),
      )
      .catch(() => {})
  }, [restEndAt, restDurationSec, currentExerciseName, title, restNext])

  const hasActiveSession = Boolean(activeSession)
  useEffect(() => {
    if (typeof __NATIVE_SHELL__ === 'undefined' || !__NATIVE_SHELL__ || !hasActiveSession) return
    let active = true
    let unsub: (() => void) | null = null
    void import('../lib/native/restNotifications')
      .then((m) => {
        if (!active) return
        unsub = m.subscribeNativeRestActions(({ action }) => {
          if (action === 'add15') nativeRestActionRef.current.adjust(15)
          else if (action === 'skip') nativeRestActionRef.current.skip()
        })
      })
      .catch(() => {})
    return () => {
      active = false
      unsub?.()
    }
  }, [hasActiveSession])

  // Web PWA only (!__NATIVE_SHELL__): pre-warm lazy restPush module + SW/VAPID cache when LiveSession opens so
  // clicking "Rest alerts" invokes Notification.requestPermission() -> pushManager.subscribe() inside user activation.
  useEffect(() => {
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) return
    if (!open) return
    let active = true
    void import('../lib/restPush')
      .then((m) => {
        if (!active) return
        restPushModRef.current = m
        void m.warmWebRestPush()
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [open])

  const cancelPendingWebRestPush = () => {
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) return
    const prevEndAt = scheduledWebPushEndAtRef.current
    scheduledWebPushEndAtRef.current = null
    scheduledWebPushSigRef.current = null
    if (!prevEndAt) return
    const prevEndMs = Date.parse(prevEndAt)
    // Do NOT cancel if the timer already expired naturally; only cancel when cleared before endAt.
    if (!Number.isFinite(prevEndMs) || prevEndMs <= Date.now()) return
    const mod = restPushModRef.current
    if (mod) {
      void mod.cancelWebRestPush().catch(() => {})
    } else {
      void import('../lib/restPush')
        .then((m) => m.cancelWebRestPush())
        .catch(() => {})
    }
  }

  // Web PWA only (!__NATIVE_SHELL__): schedule or cancel opt-in Web Push rest alerts as restEndAt changes.
  useEffect(() => {
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) return
    if (!restEndAt) {
      cancelPendingWebRestPush()
      return
    }
    if (!restPushEnabled) {
      cancelPendingWebRestPush()
      return
    }
    const endMs = Date.parse(restEndAt)
    if (!Number.isFinite(endMs) || endMs - Date.now() < 2000) return
    const sig = `${restEndAt}|${currentExerciseName}|${restNext ?? ''}`
    if (scheduledWebPushSigRef.current === sig) return
    scheduledWebPushSigRef.current = sig
    scheduledWebPushEndAtRef.current = restEndAt
    const mod = restPushModRef.current
    if (mod) {
      void mod
        .scheduleWebRestPush({ endAt: restEndAt, exerciseName: currentExerciseName, nextLabel: restNext })
        .catch(() => {})
    } else {
      void import('../lib/restPush')
        .then((m) => m.scheduleWebRestPush({ endAt: restEndAt, exerciseName: currentExerciseName, nextLabel: restNext }))
        .catch(() => {})
    }
  }, [restEndAt, restPushEnabled, currentExerciseName, restNext])

  const handleToggleRestAlerts = async () => {
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) return
    if (restAlertsBusy) return
    setRestAlertsBusy(true)
    setRestAlertsHint(null)
    try {
      const mod = restPushModRef.current ?? (await import('../lib/restPush'))
      restPushModRef.current = mod
      if (restPushEnabled) {
        scheduledWebPushEndAtRef.current = null
        scheduledWebPushSigRef.current = null
        await mod.disableWebRestPush()
        await updateSettings({ restPushEnabled: false })
        return
      }
      const res = await mod.enableWebRestPush()
      if (res.ok) {
        await updateSettings({ restPushEnabled: true })
        if (restEndAt) {
          const endMs = Date.parse(restEndAt)
          if (Number.isFinite(endMs) && endMs - Date.now() >= 2000) {
            const sig = `${restEndAt}|${currentExerciseName}|${restNext ?? ''}`
            scheduledWebPushSigRef.current = sig
            scheduledWebPushEndAtRef.current = restEndAt
            void mod
              .scheduleWebRestPush({ endAt: restEndAt, exerciseName: currentExerciseName, nextLabel: restNext })
              .catch(() => {})
          }
        }
        setRestAlertsHint('Alert set — you will get a banner when rest ends.')
      } else {
        await updateSettings({ restPushEnabled: false })
        setRestAlertsHint(
          res.reason === 'ios-install'
            ? "Add C' Lifts to Home Screen for lock-screen alerts."
            : res.reason === 'denied'
              ? 'Notifications blocked in browser settings.'
              : res.reason === 'retry-tap'
                ? 'Ready now — tap Rest alerts once more.'
                : res.reason === 'sw-not-ready'
                  ? 'Still loading offline app — pull to refresh once, then tap again.'
                  : res.reason === 'server-unavailable'
                    ? 'Alerts work offline in-app; background alerts unavailable right now.'
                    : res.reason === 'unsupported'
                      ? 'Background alerts are not supported in this browser.'
                      : res.detail
                        ? `Could not turn on rest alerts right now (${res.detail}).`
                        : 'Could not turn on rest alerts right now.',
        )
      }
    } catch {
      setRestAlertsHint('Could not turn on rest alerts right now.')
    } finally {
      setRestAlertsBusy(false)
    }
  }

  const handleStartManualRest = () => {
    if (!currentSlot || currentSlot.restSeconds <= 0) return
    primeRestAudio()
    const endIso = new Date(Date.now() + currentSlot.restSeconds * 1000).toISOString()
    void runMutation(() => updateRestTimer(endIso, currentSlot.restSeconds))
  }

  const openLiftPicker = () => {
    setPickerMounted(true)
    setPickerOpen(true)
  }

  const handleFinish = () => {
    if (finishingRef.current) return
    finishingRef.current = true
    setFinishing(true)
    cancelPendingWebRestPush()
    setUndoItem(null)
    const typedName = encourageSettings?.name === '' ? cleanFirstName(nameDraft) : ''
    void queue.runFinal(async () => {
      // A first name typed on the summary but not saved with its own button still counts.
      if (typedName) await updateSettings({ firstName: typedName }).catch(() => {})
      await finishActiveSession(notes)
      hapticNotification('success')
      setNotes('')
      setNameDraft('')
      setReviewingKey(null)
      setConfirmDiscard(false)
      setManageOpen(false)
      setLiftsOverviewOpen(false)
      setPickerOpen(false)
      onClose()
    }).finally(() => {
      finishingRef.current = false
      setFinishing(false)
    })
  }

  const handleDiscard = () => {
    cancelPendingWebRestPush()
    setUndoItem(null)
    void runMutation(async () => {
      await discardActiveSession()
      setConfirmDiscard(false)
      setManageOpen(false)
      setLiftsOverviewOpen(false)
      setPickerOpen(false)
      onClose()
    })
  }

  const handleClose = () => {
    setManageOpen(false)
    setLiftsOverviewOpen(false)
    setPickerOpen(false)
    setUndoItem(null)
    // Minimizing an untouched 0-set session cleans up its empty shell so Today keeps "Start workout".
    // Always checked against the stored session after queued writes land (a queued Undo may leave 0 logged sets):
    // logged sets, added / removed / replaced lifts or edited weights keep it.
    if (activeSession) {
      void queue
        .run(async () => {
          if (await discardIfUntouched()) cancelPendingWebRestPush()
        })
        .finally(() => onClose())
      return
    }
    onClose()
  }

  // The next lift that still has open sets (after the current one, wrapping), for the "Next lift" CTA.
  const nextOpenSlot = allDone || activeSet ? null : nextOpenSlotIndex(orderedSlots, draftSets, currentSlot?.slotIndex ?? null)

  const handleNextLift = () => {
    if (nextOpenSlot === null) return
    const targetPos = orderedSlots.findIndex((s) => s.slotIndex === nextOpenSlot)
    if (targetPos >= 0 && targetPos !== activeIdx) setLiftAnim({ slotIndex: nextOpenSlot, dir: targetPos > activeIdx ? 'next' : 'prev' })
    hapticSelection()
    void runMutation(() => setActiveSlot(nextOpenSlot))
  }

  // Primary thumb CTA: log the active set, move to the next lift with sets left, or finish only once every set is done.
  const activeSetNumber = activeSet ? workingSetNumber(currentSlotSets, activeSet) : 0
  const ctaMode: 'log' | 'next' | 'finish' | 'summary' = allDone
    ? reviewing
      ? 'summary'
      : 'finish'
    : activeSet
      ? 'log'
      : nextOpenSlot !== null
        ? 'next'
        : 'finish'
  const ctaLabel =
    ctaMode === 'finish'
      ? 'Finish workout'
      : ctaMode === 'summary'
        ? 'Review & finish'
        : ctaMode === 'next'
          ? 'Next lift'
          : activeSet?.setType === 'warmup'
            ? 'Log warm-up'
            : `Log set ${activeSetNumber}`
  const handleCta =
    ctaMode === 'finish'
      ? handleFinish
      : ctaMode === 'summary'
        ? () => setReviewingKey(null)
        : ctaMode === 'next'
          ? handleNextLift
          : handleLogActiveSet

  const offDayActive = Boolean(activeSession?.isOffDayFrozen || currentSlot?.isOffDayFrozen)
  const liveControls = Boolean(activeSession && !showSummary && slots.length > 0 && currentExercise)
  const stageMounted = Boolean(liveControls && liftsWithHistory !== undefined && currentSlot)
  const nestedSheetOpen = cuesOpen || formGuideOpen || historyOpen || replaceOpen || manageOpen || pickerOpen || liftsOverviewOpen || feedbackOpen === true

  const swipeStateRef = useRef({
    disabled: true,
    liftCount: 0,
    canPrev: false,
    canNext: false,
    stepLift: (_step: -1 | 1) => {},
  })
  useEffect(() => {
    swipeStateRef.current = {
      disabled: !open || showSummary || nestedSheetOpen,
      liftCount: orderedSlots.length,
      canPrev: activeIdx > 0,
      canNext: activeIdx < orderedSlots.length - 1,
      stepLift: (step: -1 | 1) => {
        const nextSlot = orderedSlots[activeIdx + step]
        if (!nextSlot) return
        setLiftAnim({ slotIndex: nextSlot.slotIndex, dir: step > 0 ? 'next' : 'prev' })
        hapticSelection()
        void runMutation(() => setActiveSlot(nextSlot.slotIndex))
      },
    }
  })

  useEffect(() => {
    const host = stageHostRef.current
    if (!stageMounted || !host) return

    const IGNORED = 'button, a, input, select, textarea, summary, [role="radio"], [role="tab"]'
    let pid = -1
    let engaged = false
    let startX = 0
    let startY = 0
    let lastX = 0
    let lastDx = 0
    let lastTime = 0
    let velocityX = 0
    let suppressClickUntil = 0
    let settleTimer = 0

    const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const clearTransform = () => {
      window.clearTimeout(settleTimer)
      host.style.transition = ''
      host.style.transform = ''
    }

    const snapBack = () => {
      window.clearTimeout(settleTimer)
      if (reduced()) {
        clearTransform()
        return
      }
      host.style.transition = 'transform 180ms var(--ease-out)'
      host.style.transform = 'translate3d(0, 0, 0)'
      settleTimer = window.setTimeout(clearTransform, 190)
    }

    const onDown = (e: PointerEvent) => {
      if (pid !== -1 || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
      if (e.target instanceof Element && e.target.closest(IGNORED)) return
      const s = swipeStateRef.current
      const dialog = host.closest('dialog')
      const sheetLeft = dialog ? dialog.getBoundingClientRect().left : 0
      if (!canStartLiftSwipe({ clientX: e.clientX, sheetLeft, disabled: s.disabled, liftCount: s.liftCount })) return
      if (e.pointerType === 'mouse') e.preventDefault()
      pid = e.pointerId
      engaged = false
      startX = lastX = e.clientX
      startY = e.clientY
      lastDx = velocityX = 0
      lastTime = performance.now()
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pid) return
      const dx = e.clientX - startX
      if (!engaged) {
        const decision = classifyLiftSwipe(dx, e.clientY - startY)
        if (decision === 'pending') return
        if (decision === 'cancel') {
          pid = -1
          return
        }
        engaged = true
        window.clearTimeout(settleTimer)
        try {
          host.setPointerCapture(e.pointerId)
        } catch {
          // Synthetic pointer events may not support capture.
        }
      }

      const now = performance.now()
      velocityX = velocityX * 0.4 + ((e.clientX - lastX) / Math.max(1, now - lastTime)) * 0.6
      lastX = e.clientX
      lastDx = dx
      lastTime = now

      if (!reduced()) {
        const s = swipeStateRef.current
        const visualRaw = dx === 0 ? 0 : Math.sign(dx) * Math.max(0, Math.abs(dx) - LIFT_SWIPE_DEADZONE_PX)
        const shifted = dampLiftSwipe(visualRaw, { canPrev: s.canPrev, canNext: s.canNext })
        host.style.transition = 'none'
        host.style.transform = `translate3d(${shifted.toFixed(1)}px, 0, 0)`
      }
    }

    const finish = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerId !== pid) return
      const wasEngaged = engaged
      pid = -1
      engaged = false
      if (!wasEngaged) return
      suppressClickUntil = performance.now() + 320
      const s = swipeStateRef.current
      const step = cancelled
        ? 0
        : shouldCommitLiftSwipe({ dx: lastDx, velocityX, canPrev: s.canPrev, canNext: s.canNext })
      if (step !== 0) {
        clearTransform()
        s.stepLift(step)
      } else {
        snapBack()
      }
    }

    const onUp = (e: PointerEvent) => finish(e, false)
    const onCancel = (e: PointerEvent) => finish(e, true)
    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntil) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    host.addEventListener('click', onClickCapture, { capture: true })
    host.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      clearTransform()
      host.removeEventListener('click', onClickCapture, { capture: true })
      host.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [stageMounted])

  const liftEnterClass =
    currentSlot && liftAnim?.slotIndex === currentSlot.slotIndex
      ? liftAnim.dir === 'next'
        ? 'lv-lift-next'
        : 'lv-lift-prev'
      : undefined
  const menuItems: LiveMenuItem[] = liveControls
    ? [
        { label: 'Edit lifts', onSelect: () => setManageOpen(true) },
        { label: 'Lift details', onSelect: () => setCuesOpen(true) },
        { label: 'Lift history', onSelect: () => setHistoryOpen(true) },
        { label: 'Replace lift', onSelect: () => setReplaceOpen(true) },
      ]
    : []
  const repRange = currentSlot ? repRangeLabel(currentSlot, isTimedLift(currentExercise)) : ''
  const cueLines = currentExercise?.cues
    ? [currentExercise.cues.setup, currentExercise.cues.execution, currentExercise.cues.mistake].filter((c) => c.trim() !== '')
    : []
  const cuesFoldKey = `${currentExercise?.id ?? ''}-${isWidePane ? 'wide' : 'narrow'}`
  const cuesFoldOpen = cuesFoldState?.key === cuesFoldKey ? cuesFoldState.open : isWidePane
  const workingDoneInSlot = currentSlotSets.filter((s) => s.setType !== 'warmup' && s.completed).length
  const workingTotalInSlot = currentSlotSets.filter((s) => s.setType !== 'warmup').length

  return (
    <>
      <Sheet
        full
        wide
        open={open}
        onClose={handleClose}
        title={title}
        titleAside={
          // v32-live.css lays the Sheet head out as:  ×  | title clock [Easy week] |  •••
          <>
            <span className="lv-head-meta">
              {activeSession && <SessionClock startedAt={activeSession.startedAt} className="lv-clock" />}
              {activeSession?.isEasyWeek && (
                <span
                  data-testid="live-easy-week-badge"
                  className="easy-pill inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[12px] font-semibold leading-none whitespace-nowrap"
                >
                  Easy week
                </span>
              )}
            </span>
            <LiveMenu items={menuItems} />
          </>
        }
      >
        <div ref={bodyRef} inert={finishing} className="lv-root flex min-h-[calc(var(--app-h)-56px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col">
          <div className="flex-1 pb-6">
            {!activeSession || liftsWithHistory === undefined ? (
              startError && !activeSession ? (
                <div className="mt-4 flex flex-col items-start gap-3">
                  <p role="alert" className="t-body">
                    Could not start the workout. {startError}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStartError(null)
                      setStartAttempt((n) => n + 1)
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : (
                <p className="mt-4 t-body text-muted">Starting workout...</p>
              )
            ) : showSummary ? (
              <section className="mt-4 flex flex-col gap-4" aria-labelledby="finish-summary-heading">
                <div className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 id="finish-summary-heading" className="t-num-l">
                        All sets logged
                      </h3>
                      <p className="mt-1 t-body text-muted">
                        {allCompletedCount} {allCompletedCount === 1 ? 'set' : 'sets'} across {slots.length} {slots.length === 1 ? 'lift' : 'lifts'} · {formatDuration(activeSession.startedAt)}
                      </p>
                      {finishStats && finishStats.volume > 0 && (
                        <p className="mt-0.5 t-body text-muted tabular-nums" data-testid="finish-volume">
                          {finishStats.volume.toLocaleString()} {sessionUnit} lifted
                        </p>
                      )}
                      {finishText && !resolvedShowCoach && (
                        <p className="mt-2 t-body" data-testid="finish-encouragement">
                          {finishText}
                        </p>
                      )}
                    </div>
                    {resolvedShowCoach && (
                      <CoachFigure
                        asset={finishCoachAsset}
                        testId="finish-coach"
                        className="h-[108px] w-[80px]"
                      />
                    )}
                  </div>
                  {finishText && resolvedShowCoach && (
                    <div
                      data-testid="finish-voice-card"
                      className="coach-voice-in mt-3 rounded-xl border border-line bg-canvas px-3.5 py-3"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="t-small font-semibold text-ink">{COACH_NAMES[finishCoachAsset.sex]}</span>
                        <span className="text-[11px] font-semibold text-muted">
                          Session takeaway · {coachStyleLabel(resolvedCoachStyle)}
                        </span>
                      </div>
                      <p
                        data-testid="finish-encouragement"
                        className="mt-2 border-l-[2.5px] border-ink pl-3 text-[15px] leading-[22px] font-semibold text-ink"
                      >
                        {finishText}
                      </p>
                    </div>
                  )}
                  {resolvedShowCoach && (
                    <CoachKitBanner
                      kit={getCoachKitForAsset(finishCoachAsset)}
                      eyebrow="Today's kit"
                      testId="finish-kit-link"
                      className="mt-3"
                    />
                  )}
                  {finishStats && finishStats.records.length > 0 && (
                    <div className="mt-3" data-testid="finish-records">
                      <p className="t-strong">New records</p>
                      <ul className="mt-1 t-body text-muted">
                        {finishStats.records.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {slots.map((sl) => {
                      const ex = liftById.get(sl.exerciseId)
                      const ssLabel = supersetLabelBySlot.get(sl.slotIndex)
                      const warmDone = draftSets.filter((s) => s.slotIndex === sl.slotIndex && s.completed && s.setType === 'warmup').length
                      const workDone = draftSets.filter((s) => s.slotIndex === sl.slotIndex && s.completed && s.setType !== 'warmup').length
                      return (
                        <li key={sl.slotIndex} className="flex items-baseline justify-between gap-2 py-2.5 last:pb-0">
                          <span className="min-w-0 truncate t-strong">
                            {ssLabel ? `${ssLabel} · ` : ''}
                            {ex?.name ?? sl.exerciseId}
                          </span>
                          <span className="shrink-0 t-small text-muted">
                            {warmDone > 0 ? `${warmDone}W + ` : ''}
                            {workDone} {workDone === 1 ? 'set' : 'sets'}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="small" onClick={() => activeSession && setReviewingKey(activeSession.startedAt)}>
                      Back to workout
                    </Button>
                    {currentSlot && (
                      <Button
                        variant="small"
                        aria-label={`Add a set to ${currentExercise?.name ?? 'this lift'}`}
                        onClick={() => handleAddSet(currentSlot.slotIndex)}
                      >
                        Add set
                      </Button>
                    )}
                  </div>
                </div>

                {finishStreak && (
                  <StreakCard
                    streak={finishStreak.after}
                    todayIndex={finishStreak.todayIndex}
                    highlightDay={finishStreak.todayIndex}
                    previousRatio={finishStreak.previousRatio}
                    headingAs="h3"
                    note={streakNote(finishStreak.after, finishStreak.before)}
                    testId="finish-streak"
                  />
                )}

                <div>
                  <label htmlFor="session-notes" className="block t-strong">
                    Session notes (optional)
                  </label>
                  <textarea
                    id="session-notes"
                    rows={2}
                    maxLength={280}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Sleep, joints, or bar speed"
                    className="mt-1.5 w-full rounded-xl border-[1.5px] border-line-strong bg-surface p-3 t-body"
                  />
                </div>

                {encourageSettings?.name === '' && (
                  <div>
                    <label htmlFor="first-name-finish" className="block t-strong">
                      What should we call you? (optional)
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        id="first-name-finish"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        maxLength={MAX_NAME}
                        autoComplete="given-name"
                        enterKeyHint="done"
                        className="h-12 min-w-0 flex-1 rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body"
                      />
                      <Button
                        variant="small"
                        disabled={busy || cleanFirstName(nameDraft) === ''}
                        onClick={() => void runMutation(async () => void (await updateSettings({ firstName: cleanFirstName(nameDraft) })))}
                      >
                        Save
                      </Button>
                    </div>
                    <p className="mt-1.5 t-small text-muted">Only used for encouragement. It stays on this phone.</p>
                  </div>
                )}

                <div className="border-t border-line pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setFeedbackOpen(true)}
                    className="press hover-dim inline-flex min-h-12 items-center justify-center rounded-xl px-3 t-small text-muted underline underline-offset-4"
                  >
                    Enjoying C&apos; Lifts? Send feedback or star on GitHub
                  </button>
                </div>
              </section>
            ) : slots.length === 0 ? (
              <section
                className="mt-6 flex flex-col gap-3 rounded-xl border border-line bg-surface p-5"
                aria-label="Empty quick workout"
                data-testid="empty-quick-workout"
              >
                <p className="t-body text-muted">No lifts yet. Add a lift to start logging.</p>
                <Button disabled={busy} onClick={openLiftPicker}>
                  Add a lift
                </Button>
                <Button variant="quiet" disabled={busy} onClick={handleDiscard}>
                  Discard workout
                </Button>
              </section>
            ) : currentSlot && currentExercise ? (
              <>
                {/* Lift progress: one segment per lift (done = green, current = ink) + inline 1/N overview trigger. */}
                <div className="lv-segs-row">
                  <div role="tablist" aria-label="Session lifts" className="lv-segs">
                    {orderedSlots.map((sl) => {
                      const slSets = draftSets.filter((s) => s.slotIndex === sl.slotIndex)
                      const slDone = slSets.length > 0 && slSets.every((s) => s.completed)
                      const selected = sl.slotIndex === currentSlot.slotIndex
                      const exName = liftById.get(sl.exerciseId)?.name ?? sl.exerciseId
                      const ssLabel = supersetLabelBySlot.get(sl.slotIndex)
                      return (
                        <button
                          key={sl.slotIndex}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          data-state={slDone ? 'done' : selected ? 'current' : 'todo'}
                          onClick={() => void runMutation(() => setActiveSlot(sl.slotIndex))}
                          className="lv-seg"
                        >
                          <span aria-hidden="true" className="lv-seg-bar" />
                          <span className="sr-only">
                            {ssLabel ?? sl.slotIndex + 1} {exName}
                            {slDone ? ', done' : ''}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    data-testid="live-lifts-overview-btn"
                    aria-label={`Session lifts: ${activeIdx + 1} of ${orderedSlots.length}. View all lifts`}
                    onClick={() => setLiftsOverviewOpen(true)}
                    className="press lv-segs-count"
                  >
                    <span>
                      {activeIdx + 1}/{orderedSlots.length}
                    </span>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 6L8 10L12 6" />
                    </svg>
                  </button>
                </div>

                <div className="pane-2 mt-3">
                  <div ref={stageHostRef} className="pane-sticky lv-stage-host min-w-0">
                    <div
                      key={currentSlot.slotIndex}
                      className={liftEnterClass}
                      onAnimationEnd={(e) => e.target === e.currentTarget && liftAnim?.slotIndex === currentSlot.slotIndex && setLiftAnim(null)}
                    >
                    <h3 className="lv-lift-title">{currentExercise.name}</h3>
                    {/* Set N of M + muted rep range, with the Form | Load switch (or Form cues when no clip / coach off / Data Saver) */}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <p
                        className={`lv-setline${currentSupersetLabel && !offDayActive ? ' lv-setline-paired' : ''}`}
                        data-testid="live-set-subtitle"
                      >
                        {currentSupersetLabel && (
                          <span data-testid="live-superset-badge" className="lv-ss-badge">
                            {currentSupersetLabel} · Superset
                          </span>
                        )}
                        <span className="shrink-0 font-semibold whitespace-nowrap text-ink">
                          {activeSet
                            ? activeSet.setType === 'warmup'
                              ? 'Warm-up ramp'
                              : `Set ${activeSetNumber} of ${workingTotalInSlot}`
                            : `Completed ${workingDoneInSlot} of ${workingTotalInSlot} sets`}
                        </span>
                        {activeSet && activeSet.setType !== 'warmup' && <span className="min-w-0 truncate whitespace-nowrap text-muted">{repRange}</span>}
                        {offDayActive && <span className="t-small text-muted">Off day (progression frozen)</span>}
                      </p>
                      {showStageForm ? (
                        <div role="radiogroup" aria-label="Show" data-testid="stage-switch" className="lv-toggle">
                          {(['form', 'load'] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              role="radio"
                              aria-checked={stageView === mode}
                              onClick={() => setCurrentStageView(mode)}
                              className="press lv-toggle-opt"
                            >
                              {mode === 'load' ? 'Load' : 'Form'}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <Button variant="small" className="shrink-0" onClick={() => setCuesOpen(true)}>
                          Form cues
                        </Button>
                      )}
                    </div>

                    {/* Stage: form clip (Form) or LoadedBarbell (Load) at one shared height, 180 ms opacity fade */}
                    <div
                      key={`${currentExercise.id}-${stageView}`}
                      className="lv-stage mt-3 animate-[bodyart-in_180ms_var(--ease-out)] motion-reduce:animate-none"
                    >
                      {stageView === 'form' && currentDemo ? (
                        <div>
                          <Suspense
                            fallback={
                              <div>
                                <DemoFrame src={currentDemo} frameClassName={currentDemo.coach === 'anatomy' ? 'lv-fg-demo-hero' : ''} />
                                <p data-testid="demo-disclosure" className="mt-1.5 t-small text-muted">
                                  {demoDisclosureText(currentDemo.coach)}
                                </p>
                              </div>
                            }
                          >
                            <LiftDemo
                              key={currentExercise.id}
                              src={currentDemo}
                              liftName={currentExercise.name}
                              describedById={muscleCueId}
                              active={open && !cuesOpen && !formGuideOpen && stageView === 'form'}
                              cacheFirst
                              autoReturnMs={isAutoForm ? 15_000 : undefined}
                              onAutoReturn={isAutoForm ? () => setCurrentStageView('load') : undefined}
                              onLoadError={() => markClipFailed(currentExercise.id)}
                              frameClassName={currentDemo.coach === 'anatomy' ? 'lv-fg-demo-hero' : ''}
                              overlay={
                                showFormGuide && currentDemo.coach === 'anatomy' ? (
                                  <button
                                    type="button"
                                    data-testid="live-form-guide-btn"
                                    onClick={() => setFormGuideOpen(true)}
                                    aria-label={`Open full-screen 3D Form Guide for ${currentExercise.name}`}
                                    className="press lv-fg-stage-btn"
                                  >
                                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" />
                                    </svg>
                                    <span>Full screen · 360°</span>
                                  </button>
                                ) : undefined
                              }
                            />
                          </Suspense>
                        </div>
                      ) : (
                        <LoadedBarbell
                          exercise={currentExercise}
                          weight={heroWeight}
                          unit={sessionUnit}
                          gym={gym}
                          onSnapWeight={activeSet ? (w) => handleUpdateSet(activeSet.id, { weight: w }) : undefined}
                        />
                      )}
                    </div>

                    {/* Numbered cues from the lift's setup, execution and mistake lines (collapsed on <960px so the active set stays above the fold) */}
                    {cueLines.length > 0 && (
                      <div className="relative">
                        <details
                          className="lv-cues-fold"
                          open={cuesFoldOpen}
                          onToggle={(e) => {
                            const next = e.currentTarget.open
                            setCuesFoldState((prev) =>
                              prev?.key === cuesFoldKey && prev.open === next ? prev : { key: cuesFoldKey, open: next },
                            )
                          }}
                        >
                          <summary className={`lv-cues-summary${showFormGuide && stageView !== 'form' ? ' lv-cues-summary-fg' : ''}`}>
                            <span>Key cues</span>
                            <span className="lv-cues-count" aria-hidden="true">
                              {cueLines.length}
                            </span>
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 16 16"
                              aria-hidden="true"
                              className="lv-cues-chev"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M4 6L8 10L12 6" />
                            </svg>
                          </summary>
                          <ol className="lv-cues" aria-label="Key cues" data-testid="live-cues">
                            {cueLines.map((cue, i) => (
                              <li key={i}>
                                <span aria-hidden="true" className="lv-cue-n">
                                  {String(i + 1).padStart(2, '0')}
                                </span>
                                <span className="min-w-0">{cue}</span>
                              </li>
                            ))}
                          </ol>
                        </details>
                        {showFormGuide && currentExercise && stageView !== 'form' && (
                          <button
                            type="button"
                            data-testid="live-form-guide-btn"
                            onClick={() => setFormGuideOpen(true)}
                            aria-label={`Open 3D Form Guide for ${currentExercise.name}`}
                            className="press lv-fg-link"
                          >
                            <span>3D Guide</span>
                            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M6 3.5L10.5 8L6 12.5" />
                            </svg>
                          </button>
                        )}
                      </div>
                    )}
                    </div>
                  </div>

                  <div className="min-w-0">
                    {/* User-confirmed -10% stall reset card */}
                    {currentSlot.pendingResetWeight !== null && gym && (
                      <div role="region" aria-label="Weight reset suggestion" className="mt-3 rounded-[14px] border-[1.5px] border-line-strong bg-surface p-3.5">
                        <p className="t-strong">
                          Missed target {isTimedLift(currentExercise) ? 'time' : 'reps'} twice. Reset to {currentSlot.pendingResetWeight} {sessionUnit}?
                        </p>
                        <p className="mt-1 t-small text-muted">{currentSlot.reasonSummary}</p>
                        <div className="mt-3 flex gap-2">
                          <Button
                            variant="small"
                            disabled={busy}
                            onClick={() => void runMutation(() => resolveSessionReset(currentSlot.slotIndex, true, gym, sessionUnit))}
                          >
                            Apply reset
                          </Button>
                          <Button
                            variant="small"
                            disabled={busy}
                            onClick={() => void runMutation(() => resolveSessionReset(currentSlot.slotIndex, false, gym, sessionUnit))}
                          >
                            Keep weight
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Set timeline: the active set renders as the Total and Reps input cards */}
                    <SetTimeline
                      slot={currentSlot}
                      exercise={currentExercise}
                      gym={gym}
                      unit={sessionUnit}
                      sets={currentSlotSets}
                      activeSetId={activeSet?.id ?? null}
                      weightError={weightError}
                      onUpdateSet={handleUpdateSet}
                      onCompleteSet={handleLogSetById}
                      onAddSet={() => handleAddSet(currentSlot.slotIndex)}
                      onDeleteSet={handleDeleteSet}
                    />

                    {/* Quick actions below sets so the active set stays above the fold */}
                    <div role="group" aria-label="Exercise options" className="mt-3 flex gap-2 overflow-x-auto pb-0.5">
                      {currentSlot.restSeconds > 0 && (
                        <button type="button" onClick={handleStartManualRest} className="press lv-key shrink-0 px-3.5 t-small font-semibold">
                          Rest {Math.floor(currentSlot.restSeconds / 60)}:{String(currentSlot.restSeconds % 60).padStart(2, '0')}
                        </button>
                      )}
                      <button type="button" onClick={() => setHistoryOpen(true)} className="press lv-key shrink-0 px-3.5 t-small font-semibold">
                        History
                      </button>
                      <button type="button" onClick={() => setReplaceOpen(true)} className="press lv-key shrink-0 px-3.5 t-small font-semibold">
                        Replace
                      </button>
                      <button
                        type="button"
                        aria-pressed={offDayActive}
                        onClick={() => void runMutation(() => toggleSessionOffDay(currentSlot.slotIndex))}
                        className={`press lv-key shrink-0 px-3.5 t-small font-semibold ${offDayActive ? 'track-pill-active' : ''}`}
                      >
                        Off day
                      </button>
                    </div>

                    {/* Target-muscle anatomy card (compact on Form, full on Load; swaps setup -> execution cue during rest) */}
                    {muscleLabels && muscleLabels.summary && (() => {
                      const compact = stageView === 'form'
                      const cueText = restActive
                        ? (currentExercise.cues?.execution ?? currentExercise.cues?.setup ?? 'Tap for form cues and setup.')
                        : liftNote
                          ? `Note: ${liftNote}`
                          : (currentExercise.cues?.setup ?? 'Tap for form cues and setup.')
                      return (
                        <button
                          type="button"
                          data-testid="live-muscle-card"
                          data-compact={compact ? 'true' : 'false'}
                          onClick={() => setCuesOpen(true)}
                          aria-label={`Target muscles: ${muscleLabels.summary}.${liftNote ? ` Your note: ${liftNote}.` : ''} Open form cues`}
                          className={`press hover-surface mt-3 flex min-h-12 w-full items-center gap-3 rounded-[14px] border border-line bg-surface text-left ${
                            compact ? 'px-2.5 py-1.5' : 'px-2.5 py-2'
                          }`}
                        >
                          <span
                            className={`flex shrink-0 items-center gap-1 rounded-lg bg-canvas ${compact ? 'px-1.5 py-1' : 'px-2 py-1'}`}
                            aria-hidden="true"
                          >
                            <BodyMap figure={frontFigure} view="front" levels={muscleLevels} className={compact ? 'h-[52px] w-[26px]' : 'h-[88px] w-[44px]'} />
                            <BodyMap figure={backFigure} view="back" levels={muscleLevels} className={compact ? 'h-[52px] w-[26px]' : 'h-[88px] w-[44px]'} />
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate t-strong text-ink">{muscleLabels.primary || muscleLabels.secondary}</span>
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 16 16"
                                className="shrink-0 text-muted"
                                aria-hidden="true"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M6 3.5L10.5 8L6 12.5" />
                              </svg>
                            </span>
                            {!compact && muscleLabels.primary && muscleLabels.secondary && (
                              <span className="t-small leading-[17px] text-muted">Secondary: {muscleLabels.secondary}</span>
                            )}
                            <span
                              id={muscleCueId}
                              data-testid="live-muscle-cue"
                              className={`mt-0.5 break-words t-small text-muted ${compact ? 'line-clamp-1' : 'line-clamp-2'}`}
                            >
                              {cueText}
                            </span>
                          </span>
                        </button>
                      )
                    })()}

                    {/* Transparent "Why this weight?" rationale */}
                    <section className="mt-4 rounded-[14px] border border-line bg-surface p-3.5" aria-labelledby="why-weight-heading">
                      <h4 id="why-weight-heading" className="t-strong">
                        Why this weight?
                      </h4>
                      <p className="mt-1 t-small text-muted">{currentSlot.reasonSummary}</p>
                    </section>

                    <p className="mt-4 t-small text-muted">Stop immediately if you feel sharp joint or spine pain.</p>

                    {/* Quiet finish-early / discard controls away from the primary thumb CTA */}
                    <div className="mt-5 flex items-center justify-between gap-2 border-t border-line pt-4">
                      {allCompletedCount > 0 && (
                        <Button variant="secondary" onClick={handleFinish}>
                          {allDone ? 'Finish workout' : `Finish early (${allCompletedCount} logged)`}
                        </Button>
                      )}
                      {!confirmDiscard ? (
                        <Button variant="quiet" onClick={() => setConfirmDiscard(true)}>
                          Discard workout
                        </Button>
                      ) : (
                        <div className="flex w-full flex-col gap-2 rounded-xl border border-line-strong bg-surface p-3">
                          <p className="t-strong">Discard this workout? Logged sets in this session will not be saved.</p>
                          <div className="flex gap-2">
                            <Button variant="small" onClick={handleDiscard}>
                              Discard
                            </Button>
                            <Button variant="quiet" onClick={() => setConfirmDiscard(false)}>
                              Keep training
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {/* Without the bottom dock (no lifts yet) errors show here; otherwise just above the main button. */}
            {error && !(activeSession && slots.length > 0) && (
              <p role="alert" className="mt-3 rounded-xl border-[1.5px] border-ink bg-surface-2 px-3.5 py-2.5 t-small">
                {error}
              </p>
            )}
          </div>

          {/* Sticky bottom dock: timestamp-driven Rest Timer + 1-tap Log Set / Finish CTA */}
          {activeSession && slots.length > 0 && (
            <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] border-t border-line/60 bg-canvas px-6 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">
              <UndoToast item={undoItem} onDismiss={() => setUndoItem(null)} placement="dock" durationMs={5000} />
              <div className="dock-centered">
                <RestTimerDock
                  endAt={activeSession.restTimerEndAt}
                  durationSeconds={activeSession.restDurationSeconds ?? 0}
                  onAdjust={handleAdjustRest}
                  onSkip={handleSkipRest}
                  line={restEncouragement}
                  next={restNext}
                  coachAsset={restCoachAsset}
                  coachName={restCoachAsset ? COACH_NAMES[restCoachAsset.sex] : undefined}
                  showCoach={resolvedShowCoach}
                  stageView={stageView}
                  onToggleStage={
                    !showSummary && showStageForm ? () => setCurrentStageView(stageView === 'load' ? 'form' : 'load') : undefined
                  }
                  effortValue={rateableSet?.repsLeft ?? null}
                  onRateEffort={rateableSet ? (val) => handleRateEffort(rateableSet.id, val) : undefined}
                  restAlertsEnabled={
                    !(typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) &&
                    restPushEnabled &&
                    (typeof Notification === 'undefined' || Notification.permission !== 'denied')
                  }
                  restAlertsBusy={restAlertsBusy}
                  onToggleRestAlerts={
                    typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__
                      ? undefined
                      : () => void handleToggleRestAlerts()
                  }
                  restAlertsHint={
                    typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__ ? null : restEndAt ? restAlertsHint : null
                  }
                  onRestDone={
                    !(typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) && restPushEnabled
                      ? () => {
                          const mod = restPushModRef.current
                          if (mod) {
                            void mod.showLocalRestDoneFallback({ exerciseName: currentExerciseName, nextLabel: restNext })
                          } else {
                            void import('../lib/restPush')
                              .then((m) =>
                                m.showLocalRestDoneFallback({ exerciseName: currentExerciseName, nextLabel: restNext }),
                              )
                              .catch(() => {})
                          }
                        }
                      : undefined
                  }
                />
                {error && (
                  <div role="alert" className="mb-2 flex items-center gap-1 rounded-xl border-[1.5px] border-ink bg-surface-2 py-0.5 pr-0.5 pl-3.5 t-small">
                    <span className="min-w-0 flex-1 py-2">{error}</span>
                    <button
                      type="button"
                      aria-label="Dismiss error"
                      onClick={() => setError(null)}
                      className="press hover-surface grid size-12 shrink-0 place-items-center rounded-xl text-muted"
                    >
                      <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M5 5L15 15M15 5L5 15" />
                      </svg>
                    </button>
                  </div>
                )}
                <div className="lv-cta-row">
                  <button
                    type="button"
                    disabled={ctaMode === 'finish' && finishHold}
                    onClick={handleCta}
                    className="press btn-primary lv-log"
                  >
                    <span className="min-w-0 truncate">{ctaLabel}</span>
                    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <path d="M4 11H18M12.5 5.5L18 11L12.5 16.5" />
                    </svg>
                  </button>
                  {NativeVoiceSetControl && activeSet && !showSummary && currentExercise && (
                    <Suspense fallback={null}>
                      <NativeVoiceSetControl
                        set={activeSet}
                        exercise={currentExercise}
                        unit={sessionUnit}
                        busy={busy}
                        onConfirm={(patch) => handleVoiceConfirmSet(activeSet.id, patch)}
                      />
                    </Suspense>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </Sheet>

      <LiftDetailsSheet
        lift={cuesOpen && currentExercise ? currentExercise : null}
        onClose={() => setCuesOpen(false)}
        onEdit={() => {}}
        requireLegal={requireLegal}
        figure={figure}
        coachChoice={resolvedCoachChoice}
        coachStyle={resolvedCoachStyle}
        showCoach={resolvedShowCoach}
        onChangeCoachStyle={onChangeCoachStyle}
      />

      {showFormGuide && currentExercise && formGuideOpen && (
        <Suspense fallback={null}>
          <FormGuideSheet
            open={formGuideOpen}
            onClose={() => setFormGuideOpen(false)}
            liftId={currentExercise.id}
            liftName={currentExercise.name}
            lift={currentExercise}
            figure={figure}
            coachChoice={resolvedCoachChoice}
            coachStyle={resolvedCoachStyle}
            showCoach={resolvedShowCoach}
            onChangeCoachStyle={onChangeCoachStyle}
          />
        </Suspense>
      )}

      <HistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        exerciseId={currentExercise?.id ?? null}
        exerciseName={currentExercise?.name ?? ''}
        unit={sessionUnit}
        timed={isTimedLift(currentExercise)}
      />

      <ReplaceSheet
        open={replaceOpen}
        onClose={() => setReplaceOpen(false)}
        currentExercise={currentExercise}
        allLifts={lifts}
        gym={gym}
        canPersistRoutine={Boolean(activeSession?.routineId && activeSession.routineId !== 'adhoc_today')}
        onConfirm={(newId, persist) => {
          if (!currentSlot) return
          void warmWorkoutDemos([newId])
          void runMutation(() => replaceSessionSlot(currentSlot.slotIndex, newId, persist, gym, sessionUnit))
        }}
      />

      <SessionLiftsSheet
        open={liftsOverviewOpen}
        onClose={() => setLiftsOverviewOpen(false)}
        slots={orderedSlots}
        draftSets={draftSets}
        activeSlotIndex={currentSlot?.slotIndex ?? activeSlotIndex}
        liftById={liftById}
        supersetLabelBySlot={supersetLabelBySlot}
        unit={sessionUnit}
        onSelect={(slotIndex) => {
          if (slotIndex !== currentSlot?.slotIndex) {
            const targetPos = orderedSlots.findIndex((s) => s.slotIndex === slotIndex)
            if (targetPos >= 0 && targetPos !== activeIdx) {
              setLiftAnim({ slotIndex, dir: targetPos > activeIdx ? 'next' : 'prev' })
            }
            hapticSelection()
            void runMutation(() => setActiveSlot(slotIndex))
          }
        }}
        onEditLifts={() => setManageOpen(true)}
      />

      <ManageLiftsSheet
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        slots={slots}
        draftSets={draftSets}
        liftById={liftById}
        supersetLabelBySlot={supersetLabelBySlot}
        busy={busy}
        onMove={(from, to) => void runMutation(() => moveSessionSlot(from, to))}
        onRemove={(slotIdx) => void runMutation(() => removeSessionSlot(slotIdx))}
        onAddLift={openLiftPicker}
      />

      {pickerMounted && (
        <Suspense fallback={null}>
          <LiftLibrary
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            requireLegal={requireLegal}
            onPick={(lift) => {
              void warmWorkoutDemos([lift.id])
              void runMutation(() => addSessionSlot(lift.id, gym, sessionUnit))
            }}
          />
        </Suspense>
      )}

      {feedbackOpen !== null && (
        <Suspense fallback={null}>
          <StarSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
