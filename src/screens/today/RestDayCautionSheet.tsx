import { useMemo } from 'react'
import { BodyMap } from '../../components/BodyMap'
import { Button } from '../../components/Button'
import { CoachAvatar } from '../../components/CoachAvatar'
import { Sheet } from '../../components/Sheet'
import { FIGURE_PAIR } from '../../data/bodyart'
import { muscleName } from '../../data/muscles'
import { getSettings, useLive, type BodyFigure, type CoachChoice, type CoachStyle, type Exercise, type GymProfile, type LoggedSet, type Routine } from '../../db'
import type { WorkoutTimeRow } from '../../db/sessionReads'
import { COACH_NAMES, coachAssetFor } from '../../lib/coach'
import { buildRestDayCaution } from '../../lib/freshness'
import { cleanHidden } from '../live/hiddenSwaps'
import { formatScheme } from './helpers'
import './restDayCaution.css'
import { cleanBodyFigure } from '../../lib/bodyFigure'

export interface RestDayCautionSheetProps {
  open: boolean
  onClose: () => void
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  showCoach: boolean
  isBeginner: boolean
  figure: BodyFigure | undefined
  fallbackRoutine: Routine | null
  gym: GymProfile | undefined
  lifts: readonly Exercise[]
  recentSets: readonly LoggedSet[]
  workouts: readonly WorkoutTimeRow[]
  hiddenIds?: ReadonlySet<string>
  now: Date
  onStartLightSession: (routine: Routine) => void
  onCustomizeFresh: () => void
  onStartAnyway: () => void
}

/**
 * Lazy-loaded pause-and-pivot sheet shown when tapping Start workout on a scheduled rest day.
 * Calls out recent muscles still recovering, shows exact zero-overlap exercises filtered to the
 * active gym, lists tailored cardio alternatives, and leaves a clean override escape hatch.
 */
export function RestDayCautionSheet({
  open,
  onClose,
  coachChoice,
  coachStyle,
  showCoach,
  isBeginner,
  figure,
  fallbackRoutine,
  gym,
  lifts,
  recentSets,
  workouts,
  hiddenIds,
  now,
  onStartLightSession,
  onCustomizeFresh,
  onStartAnyway,
}: RestDayCautionSheetProps) {
  const restAsset = coachAssetFor(coachChoice, 'rest', now)
  const [frontFigure, backFigure] = FIGURE_PAIR[cleanBodyFigure(figure)]
  const liftById = useMemo(() => new Map(lifts.map((l) => [l.id, l])), [lifts])
  const hiddenSwapLifts = useLive(
    () => (hiddenIds ? Promise.resolve([]) : getSettings().then((s) => cleanHidden(s.hiddenSwapLifts)).catch(() => [] as string[])),
    [hiddenIds],
  )
  const activeHiddenIds = useMemo(
    () => hiddenIds ?? new Set(hiddenSwapLifts ?? []),
    [hiddenIds, hiddenSwapLifts],
  )

  const caution = useMemo(
    () =>
      buildRestDayCaution({
        fallbackRoutine,
        recentSets,
        workouts,
        lifts,
        gym,
        hiddenIds: activeHiddenIds,
        now,
        coachSex: restAsset.sex,
        coachStyle,
        isBeginner,
      }),
    [fallbackRoutine, recentSets, workouts, lifts, gym, activeHiddenIds, now, restAsset.sex, coachStyle, isBeginner],
  )

  const handleStartLight = () => {
    if (!caution.lightSession) return
    onClose()
    onStartLightSession(caution.lightSession.routine)
  }

  return (
    <Sheet open={open} onClose={onClose} title="Rest day check">
      <div data-testid="rest-day-caution-sheet" className="mt-3 flex flex-col gap-3.5 pb-2">
        <section className="caution-card rounded-2xl p-4" aria-labelledby="rest-caution-headline">
          <div className="flex items-start gap-3">
            <div className="rest-caution-badge shrink-0" data-testid="rest-caution-emblem" aria-hidden="true">
              <span className="rest-caution-halo" />
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                <line x1="12" y1="9" x2="12" y2="13.5" />
                <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <p className="t-tab font-bold uppercase tracking-wide text-[var(--caution-ink)]">
                {caution.severity === 'gentle' ? 'Rest day reminder' : 'Recovery pause'}
              </p>
              <h3 id="rest-caution-headline" className="mt-0.5 t-title text-ink">
                {caution.headline}
              </h3>
            </div>
            {showCoach && <CoachAvatar asset={restAsset} size={44} />}
          </div>

          <p className="mt-3 t-body text-ink">
            {showCoach ? `${COACH_NAMES[restAsset.sex]}: ` : ''}
            {caution.summary}
          </p>
          <p className="mt-1.5 t-small text-muted">{caution.riskNote}</p>

          {caution.recoveringMuscles.length > 0 && (
            <div
              data-testid="rest-caution-muscles"
              className="mt-3 flex items-center gap-3.5 border-t border-[var(--caution-border)] pt-3"
            >
              <div className="flex shrink-0 items-center gap-1.5">
                <BodyMap figure={frontFigure} view="front" levels={caution.recoveringLevels} className="h-[96px] w-[48px]" />
                <BodyMap figure={backFigure} view="back" levels={caution.recoveringLevels} className="h-[96px] w-[48px]" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="t-tab font-semibold text-muted uppercase">Still rebuilding</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Muscles still rebuilding">
                  {caution.recoveringMuscles.slice(0, 4).map((m) => (
                    <li
                      key={m}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--caution-border)] bg-canvas px-2.5 py-1 t-small text-ink"
                    >
                      <span aria-hidden="true" className="rest-caution-dot shrink-0" />
                      <span>{muscleName(m)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>

        {caution.lightSession && (
          <section
            data-testid="rest-caution-light-card"
            aria-labelledby="rest-light-alt-title"
            className="rounded-2xl border border-line bg-canvas p-4"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h4 id="rest-light-alt-title" className="t-strong text-ink">
                Or do this light gym session
              </h4>
              <span className="shrink-0 whitespace-nowrap t-small font-semibold text-muted tabular-nums">
                ~{caution.lightSession.minutes} min
              </span>
            </div>
            <p className="mt-0.5 t-small text-ink">{caution.lightSession.targetLabel}</p>
            <p className="mt-1 t-small text-muted">{caution.lightSession.reason}</p>

            <ol className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface px-3.5" aria-label="Safe rest day exercises">
              {caution.lightSession.routine.slots.map((slot) => {
                const lift = liftById.get(slot.exerciseId)
                return (
                  <li key={`${slot.order}-${slot.exerciseId}`} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate t-strong text-ink">{lift?.name ?? slot.exerciseId}</p>
                      {lift?.primaryMuscles[0] && (
                        <p className="t-small text-muted">{muscleName(lift.primaryMuscles[0])}</p>
                      )}
                    </div>
                    <p className="shrink-0 t-strong text-ink tabular-nums">{formatScheme(slot)}</p>
                  </li>
                )
              })}
            </ol>

            <Button data-testid="rest-caution-start-light" onClick={handleStartLight} className="mt-3">
              Start light session
            </Button>
          </section>
        )}

        <section
          data-testid="rest-caution-cardio-card"
          aria-labelledby="rest-cardio-alt-title"
          className="rounded-2xl border border-line bg-canvas p-4"
        >
          <h4 id="rest-cardio-alt-title" className="t-strong text-ink">
            Gym cardio instead
          </h4>
          <p className="mt-1 t-small text-muted">{caution.cardioNote}</p>

          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface px-3.5" aria-label="Gym cardio options">
            {caution.cardioOptions.map((opt) => (
              <li key={opt.id} className="py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="t-strong text-ink">{opt.title}</span>
                  <span className="shrink-0 whitespace-nowrap t-small font-semibold text-ink tabular-nums">{opt.duration}</span>
                </div>
                <p className="mt-0.5 t-small text-muted">{opt.detail}</p>
              </li>
            ))}
          </ul>

          <Button
            variant="secondary"
            data-testid="rest-caution-keep-rest"
            onClick={onClose}
            className="mt-3"
          >
            Keep today as rest
          </Button>
        </section>

        <div className="flex flex-col gap-1 border-t border-line pt-2 text-center">
          <button
            type="button"
            data-testid="rest-caution-customize"
            onClick={onCustomizeFresh}
            className="press hover-dim min-h-11 rounded-xl px-3 t-strong text-ink"
          >
            Customize fresh workout
          </button>
          <p className="t-small text-muted">{caution.anywayNote}</p>
          <button
            type="button"
            data-testid="rest-caution-lift-anyway"
            onClick={onStartAnyway}
            className="press hover-dim min-h-11 rounded-xl px-3 t-small font-semibold text-muted"
          >
            Lift {caution.fallbackRoutineName} anyway
          </button>
        </div>
      </div>
    </Sheet>
  )
}
