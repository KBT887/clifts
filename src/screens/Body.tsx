import { lazy, Suspense, useMemo, useState } from 'react'
import { getSettings, listLifts, listLoggedSetsSince, listRoutines, updateSettings, useLive } from '../db'
import { BodyMap } from '../components/BodyMap'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { MusclePicker } from '../components/MusclePicker'
import { Segmented } from '../components/Segmented'
import { BODY_FIGURE_OPTIONS, FIGURE_PAIR } from '../data/bodyart'
import type { MuscleId } from '../data/muscles'
import { weeklyVolume } from '../lib/volume'
import { weekStart } from '../lib/week'

const LiftLibrary = lazy(() => import('./LiftLibrary').then((m) => ({ default: m.LiftLibrary })))

const weekLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const LEGEND_STEPS = [0.15, 0.36, 0.58, 0.79, 1] as const
const HERO_SIZE = 'h-[300px] w-[150px] md:h-[400px] md:w-[200px]'

/** Body tab: front and back silhouettes shaded by this week's working sets, and the muscle picker that filters the lift library. */
export function Body({ requireLegal }: { requireLegal: RequireLegal }) {
  const [monday] = useState(() => weekStart())
  const mondayIso = monday.toISOString()
  const [selected, setSelected] = useState<MuscleId[]>([])
  const [liftsOpen, setLiftsOpen] = useState(false)
  const [liftsMounted, setLiftsMounted] = useState(false)

  // Fall back to empty lists while loading, when storage is blocked, or if routines are still a stub.
  const routines = useLive(() => listRoutines().catch(() => []), [])
  const lifts = useLive(() => listLifts().catch(() => []), [])
  const loggedSets = useLive(() => listLoggedSetsSince(mondayIso).catch(() => []), [mondayIso])
  const figure = useLive(() => getSettings().then((s) => s.bodyFigure ?? 'mixed', () => 'mixed' as const))
  const [frontFigure, backFigure] = figure ? FIGURE_PAIR[figure] : []

  const volume = useMemo(
    () => weeklyVolume(routines ?? [], lifts ?? [], loggedSets ?? [], monday),
    [routines, lifts, loggedSets, monday],
  )
  const hasPlan = volume.some((v) => v.target > 0)
  const levels = useMemo(
    () => Object.fromEntries(volume.map((v) => [v.muscle, v.target > 0 ? Math.min(v.done / v.target, 1) : 0])) as Partial<Record<MuscleId, number>>,
    [volume],
  )

  const toggle = (muscle: MuscleId) => {
    setSelected((prev) => (prev.includes(muscle) ? prev.filter((m) => m !== muscle) : [...prev, muscle]))
  }

  const buttonLabel =
    selected.length === 0
      ? 'Pick muscles to see lifts'
      : `Show lifts for ${selected.length} ${selected.length === 1 ? 'muscle' : 'muscles'}`

  return (
    <div className="px-6 pt-4 pb-8">
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="t-display">Body</h1>
        <span className="t-body text-muted">Week of {weekLabel.format(monday)}</span>
      </header>

      <div className="mt-4 flex justify-center gap-6 md:gap-10">
        <figure className="flex flex-col items-center">
          <BodyMap figure={frontFigure} view="front" levels={levels} selected={selected} onToggle={toggle} className={HERO_SIZE} />
          <figcaption className="mt-1 t-small text-muted">Front</figcaption>
        </figure>
        <figure className="flex flex-col items-center">
          <BodyMap figure={backFigure} view="back" levels={levels} selected={selected} onToggle={toggle} className={HERO_SIZE} />
          <figcaption className="mt-1 t-small text-muted">Back</figcaption>
        </figure>
      </div>

      <div className="mt-3 flex items-center justify-center gap-2 t-small text-muted">
        <span>No sets</span>
        <span className="flex gap-0.5" aria-hidden="true">
          {LEGEND_STEPS.map((opacity) => (
            <span key={opacity} className="h-2.5 w-4 rounded-[2px] bg-ink" style={{ opacity }} />
          ))}
        </span>
        <span>Weekly target</span>
      </div>

      <Segmented
        label="Muscle map figure"
        hideLabel
        className="mt-4"
        track="bg-surface"
        value={figure ?? 'mixed'}
        options={BODY_FIGURE_OPTIONS}
        onChange={(bodyFigure) => void updateSettings({ bodyFigure })}
      />

      <section className="mt-6" aria-labelledby="muscles-title">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="muscles-title" className="t-title">
            Muscles
          </h2>
          <span className="t-small text-muted">Sets / target</span>
        </div>
        <p className="mt-1 t-small text-muted">
          {hasPlan ? 'Tap muscles to filter lifts.' : 'Weekly sets appear once a plan is built.'}
        </p>
        <div className="mt-3">
          <MusclePicker selected={selected} onToggle={toggle} volume={volume} figure={figure} />
        </div>
      </section>

      <div className="mt-6">
        <Button
          disabled={selected.length === 0}
          onClick={() => {
            setLiftsMounted(true)
            setLiftsOpen(true)
          }}
        >
          {buttonLabel}
        </Button>
      </div>

      {liftsMounted && (
        <Suspense fallback={null}>
          <LiftLibrary open={liftsOpen} onClose={() => setLiftsOpen(false)} initialMuscles={selected} requireLegal={requireLegal} />
        </Suspense>
      )}
    </div>
  )
}
