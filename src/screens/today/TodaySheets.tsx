import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import type { Exercise, GymProfile, LoggedSet, Routine } from '../../db/schema'
import type { WorkoutTimeRow } from '../../db/sessionReads'
import type { BodyFigure, Settings } from '../../db/settings'
import type { RequireLegal } from '../../components/Legal'
import type { UndoAction, UndoToastItem } from '../../components/UndoToast'
import { SAMPLE_TODAY as T } from '../../data/sample'
import { resolveCoachStyle } from '../../lib/coachStyle'

const LiftDetailsSheet = lazy(() => import('../library/LiftDetailsSheet').then((m) => ({ default: m.LiftDetailsSheet })))
const LiftForm = lazy(() => import('../../components/LiftForm').then((m) => ({ default: m.LiftForm })))
const UndoToast = lazy(() => import('../../components/UndoToast').then((m) => ({ default: m.UndoToast })))
const CoachSheet = lazy(() => import('../../components/CoachSheet').then((m) => ({ default: m.CoachSheet })))
const BuildTodaySheet = lazy(() => import('./BuildTodaySheet').then((m) => ({ default: m.BuildTodaySheet })))
const RestDayCautionSheet = lazy(() => import('./RestDayCautionSheet').then((m) => ({ default: m.RestDayCautionSheet })))

/** Mounts a sheet the first time it opens and keeps it mounted afterwards, so its close animation can play. */
function useMountedOnce(open: boolean): boolean {
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  return mounted || open
}

export interface TodaySheetsProps {
  settings: Settings
  onChangeSettings: (patch: Partial<Settings>) => void
  requireLegal: RequireLegal
  now: Date
  figure: BodyFigure | undefined
  gym: GymProfile | undefined
  lifts: readonly Exercise[]
  recentSets: readonly LoggedSet[]
  workouts: readonly WorkoutTimeRow[]
  isBeginner: boolean
  hasActiveWorkout: boolean
  detailsLift: Exercise | null
  onCloseDetails: () => void
  coachOpen: boolean
  onCloseCoach: () => void
  hasPlan: boolean
  currentRoutine: Routine | null
  /** null until Build today is first opened. */
  buildToday: { open: boolean; mode: 'trim' | 'fresh' } | null
  onCloseBuildToday: () => void
  onStartAdhocWorkout: (routine: Routine) => void
  restCautionOpen: boolean
  restCautionFallbackRoutine: Routine | null
  onCloseRestCaution: () => void
  onRestCautionCustomizeFresh: () => void
  onRestCautionStartAnyway: () => void
}

/**
 * Today's on-demand sheets (lift details, lift edit + undo, coach, build today, rest-day caution).
 * Lazy so none of this wiring sits in the startup bundle: Today mounts it on the first tap that opens a sheet.
 */
export function TodaySheets(p: TodaySheetsProps) {
  const coachChoice = p.settings.coachChoice ?? 'both'
  const coachStyle = resolveCoachStyle(p.settings)
  const showCoach = p.settings.showCoach !== false
  const detailsMounted = useMountedOnce(p.detailsLift !== null)
  const coachMounted = useMountedOnce(p.coachOpen)
  const restCautionMounted = useMountedOnce(p.restCautionOpen)

  const [editingLift, setEditingLift] = useState<Exercise | null>(null)
  const [liftFormOpen, setLiftFormOpen] = useState(false)
  const liftFormMounted = useMountedOnce(liftFormOpen)
  const [undo, setUndo] = useState<UndoToastItem | null>(null)
  const undoMounted = useMountedOnce(undo !== null)
  const nextUndoId = useRef(0)
  const showUndo = useCallback((action: UndoAction) => setUndo({ id: ++nextUndoId.current, ...action }), [])
  const dismissUndo = useCallback(() => setUndo(null), [])
  const openEditLift = useCallback((lift: Exercise) => {
    setEditingLift(lift)
    setLiftFormOpen(true)
  }, [])

  return (
    <>
      {detailsMounted && (
        <Suspense fallback={null}>
          <LiftDetailsSheet
            lift={p.detailsLift}
            onClose={p.onCloseDetails}
            onEdit={openEditLift}
            onDeleted={showUndo}
            requireLegal={p.requireLegal}
            figure={p.figure}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            onChangeCoachStyle={(nextStyle) => p.onChangeSettings({ coachStyle: nextStyle })}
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
            requireLegal={p.requireLegal}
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
            open={p.coachOpen}
            onClose={p.onCloseCoach}
            date={p.now}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            onChangeChoice={(nextChoice) => p.onChangeSettings({ coachChoice: nextChoice })}
            onChangeStyle={(nextStyle) => p.onChangeSettings({ coachStyle: nextStyle })}
            onToggleShow={(nextShow) => p.onChangeSettings({ showCoach: nextShow })}
          />
        </Suspense>
      )}

      {p.buildToday && (
        <Suspense fallback={null}>
          <BuildTodaySheet
            open={p.buildToday.open}
            onClose={p.onCloseBuildToday}
            plannedRoutine={
              p.hasPlan
                ? p.currentRoutine
                : {
                    id: 'sample_today',
                    name: T.title,
                    isTemplate: false,
                    scheduleDays: [],
                    slots: T.lifts.map((l, order) => ({ ...l, order })),
                  }
            }
            gym={p.gym}
            lifts={p.lifts}
            recentSets={p.recentSets}
            now={p.now}
            hasActiveWorkout={p.hasActiveWorkout}
            initialMode={p.buildToday.mode}
            onStartWorkout={p.onStartAdhocWorkout}
          />
        </Suspense>
      )}

      {restCautionMounted && (
        <Suspense fallback={null}>
          <RestDayCautionSheet
            open={p.restCautionOpen}
            onClose={p.onCloseRestCaution}
            coachChoice={coachChoice}
            coachStyle={coachStyle}
            showCoach={showCoach}
            isBeginner={p.isBeginner}
            figure={p.figure}
            fallbackRoutine={p.restCautionFallbackRoutine}
            gym={p.gym}
            lifts={p.lifts}
            recentSets={p.recentSets}
            workouts={p.workouts}
            now={p.now}
            onStartLightSession={p.onStartAdhocWorkout}
            onCustomizeFresh={p.onRestCautionCustomizeFresh}
            onStartAnyway={p.onRestCautionStartAnyway}
          />
        </Suspense>
      )}
    </>
  )
}
