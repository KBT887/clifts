import { useMemo, useState } from 'react'
import { Button } from '../../components/Button'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { muscleName } from '../../data/muscles'
import { getSettings, useLive, type Exercise, type GymProfile, type LoggedSet, type Routine } from '../../db'
import { cleanHidden } from '../live/hiddenSwaps'
import {
  BUILD_MINUTES,
  FOCUS_OPTIONS,
  TRIM_MINUTES,
  buildFreshWorkout,
  trimRoutineForTime,
  type BuildFocus,
  type BuildMinutes,
  type TrimMinutes,
} from '../../lib/buildToday'
import { buildFocusOverlapCaution } from '../../lib/freshness'
import { formatScheme } from './helpers'
import './restDayCaution.css'

export interface BuildTodaySheetProps {
  open: boolean
  onClose: () => void
  /** Today's planned routine (or displayed sample routine on first visit); null on a rest day. */
  plannedRoutine: Routine | null
  gym: GymProfile | undefined
  lifts: readonly Exercise[]
  recentSets: readonly LoggedSet[]
  now: Date
  hasActiveWorkout: boolean
  /** Optional starting tab when opened from a recovery-overlap prompt. */
  initialMode?: 'trim' | 'fresh'
  onStartWorkout: (routine: Routine) => void
}

const TRIM_OPTIONS: readonly [`${TrimMinutes}`, string][] = TRIM_MINUTES.map((m) => [`${m}`, `${m} min`])
const BUILD_OPTIONS: readonly [`${BuildMinutes}`, string][] = BUILD_MINUTES.map((m) => [`${m}`, `${m} min`])
const EMPTY_QUICK_WORKOUT: Routine = {
  id: 'adhoc_empty',
  name: 'Quick workout',
  isTemplate: false,
  scheduleDays: [],
  slots: [],
}

/** Lazy-loaded bottom sheet for Features 14 & 15: trim today's plan when short on time, or build a fresh workout offline. */
export function BuildTodaySheet({
  open,
  onClose,
  plannedRoutine,
  gym,
  lifts,
  recentSets,
  now,
  hasActiveWorkout,
  initialMode = 'trim',
  onStartWorkout,
}: BuildTodaySheetProps) {
  const [mode, setMode] = useState<'trim' | 'fresh'>(initialMode)
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) setMode(initialMode)
  }
  const [trimMinutes, setTrimMinutes] = useState<TrimMinutes>(30)
  const [buildMinutes, setBuildMinutes] = useState<BuildMinutes>(30)
  const [focus, setFocus] = useState<BuildFocus>('fresh')

  const activeMode: 'trim' | 'fresh' = plannedRoutine ? mode : 'fresh'
  const liftById = useMemo(() => new Map(lifts.map((l) => [l.id, l])), [lifts])

  const originalSetsByOrder = useMemo(() => {
    if (!plannedRoutine) return new Map<string, number>()
    const map = new Map<string, number>()
    for (const s of plannedRoutine.slots) map.set(s.exerciseId, s.targetSets)
    return map
  }, [plannedRoutine])

  const trimmed = useMemo(
    () => (plannedRoutine ? trimRoutineForTime({ routine: plannedRoutine, minutes: trimMinutes, lifts }) : null),
    [plannedRoutine, trimMinutes, lifts],
  )

  const hiddenSwapLifts = useLive(() => getSettings().then((s) => cleanHidden(s.hiddenSwapLifts)).catch(() => [] as string[]), [])
  const hiddenIds = useMemo(() => new Set(hiddenSwapLifts ?? []), [hiddenSwapLifts])

  const built = useMemo(
    () => buildFreshWorkout({ minutes: buildMinutes, focus, gym, lifts, recentSets, now, hiddenIds }),
    [buildMinutes, focus, gym, lifts, recentSets, now, hiddenIds],
  )

  const focusOverlap = useMemo(
    () => (activeMode === 'fresh' && focus !== 'fresh' ? buildFocusOverlapCaution({ focus, recentSets, lifts, now }) : null),
    [activeMode, focus, recentSets, lifts, now],
  )

  const start = (routine: Routine) => {
    onClose()
    onStartWorkout(routine)
  }

  return (
    <Sheet open={open} onClose={onClose} title="Today's workout">
      {plannedRoutine && (
        <Segmented
          label="Workout mode"
          hideLabel
          value={activeMode}
          onChange={setMode}
          options={[
            ['trim', "Trim today's plan"],
            ['fresh', 'Build fresh'],
          ]}
          className="mt-2"
        />
      )}

      {activeMode === 'trim' && plannedRoutine && trimmed ? (
        <div className="mt-4">
          <Segmented
            label="Time available"
            value={`${trimMinutes}` as `${TrimMinutes}`}
            onChange={(v) => setTrimMinutes(Number(v) as TrimMinutes)}
            options={TRIM_OPTIONS}
            className="mt-0"
          />

          <section className="mt-4" aria-label="Trimmed workout preview">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="truncate t-strong">{plannedRoutine.name}</h3>
              <span className="shrink-0 t-small text-muted tabular-nums">~{trimmed.minutes} min</span>
            </div>
            <p className="mt-0.5 t-small text-muted">{trimmed.summary}</p>

            {trimmed.routine.slots.length > 0 ? (
              <ol className="mt-3 divide-y divide-line rounded-xl border border-line bg-canvas px-3.5" aria-label="Trimmed lifts">
                {trimmed.routine.slots.map((slot) => {
                  const lift = liftById.get(slot.exerciseId)
                  const origSets = originalSetsByOrder.get(slot.exerciseId)
                  const reduced = origSets !== undefined && slot.targetSets < origSets
                  return (
                    <li key={`${slot.order}-${slot.exerciseId}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate t-strong">{lift?.name ?? slot.exerciseId}</p>
                        {lift?.primaryMuscles[0] && (
                          <p className="t-small text-muted">{muscleName(lift.primaryMuscles[0])}</p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="t-strong tabular-nums">{formatScheme(slot)}</p>
                        {reduced && <p className="t-small text-muted tabular-nums">was {origSets} sets</p>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <div
                data-testid="build-today-empty"
                className="mt-3 rounded-xl border border-line bg-canvas px-4 py-4 t-small text-muted"
              >
                No lifts to trim in this routine. Switch to Build fresh or start an empty workout below.
              </div>
            )}

            {trimmed.droppedCount > 0 ? (
              <p className="mt-2.5 t-small text-muted">
                {trimmed.droppedCount} {trimmed.droppedCount === 1 ? 'lift' : 'lifts'} left out for time. Your saved routine stays unchanged.
              </p>
            ) : trimmed.trimmed ? (
              <p className="mt-2.5 t-small text-muted">Sets trimmed for today only. Your saved routine stays unchanged.</p>
            ) : null}
          </section>

          <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] mt-4 flex flex-col gap-1.5 border-t border-line bg-surface px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
            {hasActiveWorkout && (
              <p className="mb-0.5 t-small text-muted">Finish or discard your workout in progress first.</p>
            )}
            <Button
              disabled={hasActiveWorkout || trimmed.routine.slots.length === 0}
              onClick={() => start(trimmed.routine)}
            >
              Start trimmed workout
            </Button>
            <Button
              variant="quiet"
              disabled={hasActiveWorkout}
              className="disabled:opacity-40"
              onClick={() => start(EMPTY_QUICK_WORKOUT)}
            >
              Start empty workout
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <Segmented
            label="Time available"
            value={`${buildMinutes}` as `${BuildMinutes}`}
            onChange={(v) => setBuildMinutes(Number(v) as BuildMinutes)}
            options={BUILD_OPTIONS}
            className="mt-0"
          />

          <div className="mt-4">
            <p className="t-strong">Focus</p>
            <div role="group" aria-label="Focus" className="mt-2 grid grid-cols-3 gap-2">
              {FOCUS_OPTIONS.map((opt) => {
                const selected = focus === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFocus(opt.id)}
                    className={`press min-h-12 rounded-xl border px-2 t-small font-semibold ${
                      selected
                        ? 'border-ink bg-ink text-on-ink'
                        : 'hover-surface border-line bg-canvas text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            <p className="mt-2.5 t-small text-muted">{built.freshnessHint}</p>
            {focusOverlap && (
              <div
                data-testid="build-today-overlap-caution"
                className="caution-card mt-3 flex flex-col gap-2 rounded-xl px-3.5 py-2.5"
              >
                <p className="t-small font-medium text-ink">{focusOverlap.text}</p>
                <button
                  type="button"
                  data-testid="build-today-switch-fresh"
                  onClick={() => setFocus('fresh')}
                  className="press hover-dim -my-1 -ml-2 inline-flex min-h-11 items-center self-start rounded-lg px-2 t-small font-semibold text-[var(--caution-ink)]"
                >
                  Switch to Fresh muscles
                </button>
              </div>
            )}
          </div>

          <section className="mt-4" aria-label="Built workout preview">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="truncate t-strong">{built.routine.name}</h3>
              <span className="shrink-0 t-small text-muted">{gym?.name ?? 'Commercial Gym'}</span>
            </div>
            <p className="mt-0.5 t-small text-muted">{built.summary}</p>

            {built.routine.slots.length > 0 ? (
              <ol className="mt-3 divide-y divide-line rounded-xl border border-line bg-canvas px-3.5" aria-label="Built lifts">
                {built.routine.slots.map((slot) => {
                  const lift = liftById.get(slot.exerciseId)
                  return (
                    <li key={`${slot.order}-${slot.exerciseId}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate t-strong">{lift?.name ?? slot.exerciseId}</p>
                        {lift?.primaryMuscles[0] && (
                          <p className="t-small text-muted">{muscleName(lift.primaryMuscles[0])}</p>
                        )}
                      </div>
                      <p className="shrink-0 t-strong tabular-nums">{formatScheme(slot)}</p>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <div
                data-testid="build-today-empty"
                className="mt-3 rounded-xl border border-line bg-canvas px-4 py-4 t-small text-muted"
              >
                No lifts match this focus with your current gym equipment. Try another focus or start an empty workout below.
              </div>
            )}
          </section>

          <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] mt-4 flex flex-col gap-1.5 border-t border-line bg-surface px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
            {hasActiveWorkout && (
              <p className="mb-0.5 t-small text-muted">Finish or discard your workout in progress first.</p>
            )}
            <Button
              disabled={hasActiveWorkout || built.routine.slots.length === 0}
              onClick={() => start(built.routine)}
            >
              Start workout
            </Button>
            <Button
              variant="quiet"
              disabled={hasActiveWorkout}
              className="disabled:opacity-40"
              onClick={() => start(EMPTY_QUICK_WORKOUT)}
            >
              Start empty workout
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
