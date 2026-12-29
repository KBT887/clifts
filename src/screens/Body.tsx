import { lazy, Suspense, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { getSettings, listLifts, listLoggedSetsSince, listRoutines, updateSettings, useLive } from '../db'
import { BodyMap } from '../components/BodyMap'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { MusclePicker } from '../components/MusclePicker'
import { muscleLevels } from '../components/volumeLevels'
import { Segmented } from '../components/Segmented'
import { BodyLockGate } from '../components/UpdateBanner'
import { BODY_FIGURE_OPTIONS, FIGURE_PAIR } from '../data/bodyart'
import type { MuscleId } from '../data/muscles'
import { weeklyVolume } from '../lib/volume'
import { weekStart } from '../lib/week'
import { FRESHNESS_WINDOW_HOURS } from '../lib/freshness'
import { Freshness } from './body/Freshness'
import { Measurements } from './body/Measurements'
import { cleanBodyFigure } from '../lib/bodyFigure'

const MuscleGuide = lazy(() => import('./body/MuscleGuide').catch(() => ({
  default: () => <p role="status" className="mt-4 t-body">Connect to download the guide, then reopen the app.</p>,
})))
const LiftLibrary = lazy(() => import('./LiftLibrary').then((m) => ({ default: m.LiftLibrary })))

const weekLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const LEGEND_STEPS = [0.15, 0.36, 0.58, 0.79, 1] as const
// Two figures plus the gap must fit in the 24px page padding on 320px screens: each shrinks, 1:2, below 150px of width.
const HERO_SIZE = 'aspect-[1/2] w-[min(150px,calc((100vw-4.5rem)/2))] md:h-[400px] md:w-[200px]'
const VIEWS = [['muscles', 'Muscles'], ['measurements', 'Measurements'], ['guide', '3D guide']] as const
type View = (typeof VIEWS)[number][0]

/** Body view switch: a tab list with arrow, Home and End keys, drawn like the Segmented control. */
function ViewTabs({ value, onChange, idBase }: { value: View; onChange: (v: View) => void; idBase: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const index = VIEWS.findIndex(([v]) => v === value)
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: VIEWS.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    const i = (to + VIEWS.length) % VIEWS.length
    onChange(VIEWS[i][0])
    refs.current[i]?.focus()
  }
  return (
    <div role="tablist" aria-label="Body view" onKeyDown={onKeyDown} className="relative mt-4 grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-surface p-1">
      <span aria-hidden="true" className="seg-thumb pointer-events-none absolute inset-y-1 left-1 rounded-[9px] bg-ink" style={{ '--n': VIEWS.length, '--i': index } as CSSProperties} />
      {VIEWS.map(([v, text], i) => (
        <button
          key={v}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="tab"
          style={{ fontSize: 'clamp(11px, 3.55vw, 16px)' }}
          id={`${idBase}-${v}`}
          aria-selected={v === value}
          aria-controls={`${idBase}-panel`}
          tabIndex={v === value ? 0 : -1}
          onClick={() => onChange(v)}
          className={`press seg-label relative min-h-12 rounded-[9px] t-strong ${v === value ? 'text-on-ink' : 'hover-dim text-muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Body tab: gated by optional device biometric/PIN lock before any measurements or progress photos mount. */
export function Body({ requireLegal }: { requireLegal: RequireLegal }) {
  return (
    <BodyLockGate>
      {(canLock, onLock) => <BodyContent requireLegal={requireLegal} canLock={canLock} onLock={onLock} />}
    </BodyLockGate>
  )
}

/** Body tab content: front and back silhouettes shaded by this week's working sets, measurements, and progress photos. */
function BodyContent({ requireLegal, canLock, onLock }: { requireLegal: RequireLegal; canLock: boolean; onLock: () => void }) {
  const [monday] = useState(() => weekStart())
  const [selected, setSelected] = useState<MuscleId[]>([])
  const [liftsOpen, setLiftsOpen] = useState(false)
  const [liftsMounted, setLiftsMounted] = useState(false)
  const [view, setView] = useState<View>('muscles')
  const tabsId = useId()

  // Fall back to empty lists while loading, when storage is blocked, or if routines are still a stub.
  const routines = useLive(() => listRoutines().catch(() => []), [])
  const lifts = useLive(() => listLifts().catch(() => []), [])
  // On a Monday the freshness window (72 h) reaches back before the week starts, so read from whichever is earlier.
  const [now] = useState(() => new Date())
  const sinceIso = new Date(Math.min(monday.getTime(), now.getTime() - FRESHNESS_WINDOW_HOURS * 3_600_000)).toISOString()
  const loggedSets = useLive(() => listLoggedSetsSince(sinceIso).catch(() => []), [sinceIso])
  const figure = useLive(() => getSettings().then((s) => s.bodyFigure ?? 'mixed', () => 'mixed' as const))
  const [frontFigure, backFigure] = figure ? FIGURE_PAIR[cleanBodyFigure(figure)] : []

  const volume = useMemo(
    () => weeklyVolume(routines ?? [], lifts ?? [], loggedSets ?? [], monday),
    [routines, lifts, loggedSets, monday],
  )
  const hasPlan = volume.some((v) => v.target > 0)
  const levels = useMemo(
    () => muscleLevels(volume) as Partial<Record<MuscleId, number>>,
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
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h1 className="t-display">Body</h1>
        <div className="flex items-center gap-2">
          {view === 'muscles' && <span className="t-body text-muted">Week of {weekLabel.format(monday)}</span>}
          {canLock && (
            <Button variant="small" onClick={onLock} data-testid="body-lock-now">
              Lock
            </Button>
          )}
        </div>
      </header>

      <ViewTabs value={view} onChange={setView} idBase={tabsId} />

      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${view}`}>
        {view === 'measurements' ? (
          <Measurements requireLegal={requireLegal} />
        ) : view === 'guide' ? (
          <Suspense fallback={<p role="status">Loading exercises...</p>}>
            <MuscleGuide lifts={lifts ?? []} figure={figure} requireLegal={requireLegal} />
          </Suspense>
        ) : (
        <div className="pane-2 mt-4">
          <div className="pane-sticky min-w-0">
            <div className="flex justify-center gap-3 min-[400px]:gap-6 md:gap-10">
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
              <span>{hasPlan ? 'Weekly target' : 'Most sets'}</span>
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
          </div>

          <div className="min-w-0">
            <Freshness sets={loggedSets ?? []} lifts={lifts ?? []} now={now} />

            <section className="mt-6" aria-labelledby="muscles-title">
              <div className="flex items-baseline justify-between gap-2">
                <h2 id="muscles-title" className="t-title">
                  Muscles
                </h2>
                <span className="t-small text-muted">Sets / target</span>
              </div>
              <p className="mt-1 t-small text-muted">
                {hasPlan ? 'Tap muscles to filter lifts.' : 'Tap muscles to filter lifts. Build a plan to see weekly targets.'}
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
          </div>
        </div>
        )}
      </div>

      {liftsMounted && (
        <Suspense fallback={null}>
          <LiftLibrary open={liftsOpen} onClose={() => setLiftsOpen(false)} initialMuscles={selected} requireLegal={requireLegal} />
        </Suspense>
      )}
    </div>
  )
}
