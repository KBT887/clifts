import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { assignDay, getSettings, listLifts, listRoutines, updateSettings, useLive, type Routine, type TrainingBlock } from '../db'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'
import { UndoToast, type UndoAction, type UndoToastItem } from '../components/UndoToast'
import { dayIndex } from '../lib/week'
import { TrainingBlockCard } from './planner/TrainingBlockCard'
import { weeklyPlan } from './planner/weeklyPlan'
import { FULL_DAY_NAMES, formatScheduleDays } from './routine/days'

const RoutineEditor = lazy(() => import('./RoutineEditor').then((m) => ({ default: m.RoutineEditor })))
const PlanCatalogSheet = lazy(() => import('./planner/PlanCatalogSheet').then((m) => ({ default: m.PlanCatalogSheet })))

export interface PlannerProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** Opens the 4-step plan builder to build a new plan. */
  onOpenBuild: () => void
  trainingBlock?: TrainingBlock | null
  onChangeTrainingBlock?: (next: TrainingBlock | null) => void
}

type LoadResult<T> = { ok: true; data: T } | { ok: false; error: string }

function Chevron() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted">
      <path d="M6 4L10 8L6 12" />
    </svg>
  )
}

function ShareWeek({ routines }: { routines: Routine[] }) {
  const lifts = useLive(listLifts)
  const paper = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState<'copied' | 'manual' | null>(null)
  if (!lifts) return null
  const days = weeklyPlan(routines, lifts)
  const text = days.map(day => day.join('\n')).join('\n\n')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }
  function print() {
    const doc = paper.current!.contentDocument!
    doc.title = "C’ Lifts weekly plan"
    doc.body.style.cssText = 'font: 11pt/1.45 system-ui; overflow-wrap: anywhere'
    const title = doc.createElement('h1')
    title.textContent = doc.title
    doc.body.replaceChildren(title)
    for (const [heading, ...lines] of days) {
      const section = doc.createElement('section')
      section.style.cssText = 'break-inside: avoid; white-space: pre-line; margin: 12pt 0'
      const day = doc.createElement('strong')
      day.textContent = heading
      section.append(day, '\n' + lines.join('\n'))
      doc.body.append(section)
    }
    paper.current!.contentWindow!.print()
  }
  return (
    <div className="mt-3">
      <div className="flex gap-2">
        <Button variant="secondary" onClick={copy}>Copy week</Button>
        <Button variant="secondary" onClick={print}>Print week</Button>
      </div>
      {status === 'copied' && <p role="status" className="mt-2 t-small">Week copied.</p>}
      {status === 'manual' && <textarea aria-label="Select and copy your week" readOnly className="mt-2 w-full bg-surface" rows={8}
        value={text} onFocus={e => e.currentTarget.select()} />}
      <iframe ref={paper} title="Printable week" hidden />
    </div>
  )
}

/** Week planner: Monday to Sunday with the routine on each day, plus the list of routines to edit or add. */
export function Planner({ open, onClose, requireLegal, onOpenBuild, trainingBlock, onChangeTrainingBlock }: PlannerProps) {
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [pickingDay, setPickingDay] = useState<number | null>(null)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [catalogMounted, setCatalogMounted] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [assignError, setAssignError] = useState<string | null>(null)
  const [undo, setUndo] = useState<UndoToastItem | null>(null)
  const nextUndoId = useRef(0)
  const showUndo = useCallback((action: UndoAction) => {
    setUndo({ id: ++nextUndoId.current, ...action })
  }, [])
  const dismissUndo = useCallback(() => setUndo(null), [])

  const prevOpen = useRef(open)
  useEffect(() => {
    if (!open && prevOpen.current) setUndo(null)
    prevOpen.current = open
  }, [open])

  const routinesState = useLive<LoadResult<Routine[]>>(async () => {
    try {
      return { ok: true, data: await listRoutines() }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Could not load your routines.' }
    }
  }, [])

  const storedBlock = useLive(() => getSettings().then((s) => s.trainingBlock ?? null, () => null), [])
  const resolvedBlock = trainingBlock !== undefined ? trainingBlock : (storedBlock ?? null)
  const handleBlockChange = (next: TrainingBlock | null) => {
    const prevBlock = resolvedBlock
    const apply = (value: TrainingBlock | null) => {
      if (onChangeTrainingBlock) onChangeTrainingBlock(value)
      else return updateSettings({ trainingBlock: value })
    }
    void apply(next)
    if (next === null && prevBlock) {
      showUndo({
        label: 'Training block ended.',
        undo: async () => {
          await apply(prevBlock)
          return true
        },
      })
    }
  }

  const today = dayIndex()
  const routines = routinesState?.ok ? routinesState.data : []
  const pickedRoutine = pickingDay !== null ? routines.find((r) => r.scheduleDays.includes(pickingDay)) ?? null : null

  const handleClose = () => {
    setPickingDay(null)
    setEditingId(null)
    setCatalogOpen(false)
    setAssignError(null)
    setUndo(null)
    onClose()
  }

  const openCatalog = () => {
    setCatalogMounted(true)
    setCatalogOpen(true)
  }

  const handleAssign = async (day: number, routineId: string | null) => {
    setAssignError(null)
    setAssigning(true)
    try {
      await assignDay(day, routineId)
      setPickingDay(null)
    } catch (e) {
      setAssignError(e instanceof Error ? e.message : 'Could not update that day.')
    } finally {
      setAssigning(false)
    }
  }

  return (
    <>
      <Sheet open={open} onClose={handleClose} title="Week plan" full>
        <div className={undo ? 'pb-24' : 'pb-4'}>
          {routinesState === undefined ? (
            <p className="mt-4 t-body text-muted">Loading your week plan...</p>
          ) : !routinesState.ok ? (
            <p role="alert" className="mt-4 t-body text-muted">
              {routinesState.error}
            </p>
          ) : routines.length === 0 ? (
            <div className="mt-4 flex flex-col gap-3">
              <p className="t-body text-muted">No routines yet. Match a starter plan to your week, or build one from scratch.</p>
              <Button variant="primary" onClick={onOpenBuild}>
                Build a plan with the matcher
              </Button>
              <Button variant="secondary" onClick={openCatalog}>
                Browse ready-made plans
              </Button>
              <Button variant="secondary" onClick={() => setEditingId('new')}>
                New routine
              </Button>
            </div>
          ) : (
            <>
              <TrainingBlockCard trainingBlock={resolvedBlock} onChange={handleBlockChange} />

              <ul aria-label="Monday to Sunday schedule" className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {FULL_DAY_NAMES.map((dayName, day) => {
                  const assigned = routines.find((r) => r.scheduleDays.includes(day)) ?? null
                  const isToday = day === today
                  return (
                    <li key={dayName}>
                      <button
                        type="button"
                        onClick={() => {
                          setAssignError(null)
                          setPickingDay(day)
                        }}
                        className="press hover-surface flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left"
                      >
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="t-strong">{dayName}</span>
                          {isToday && <span className="rounded-full bg-ink px-2 py-0.5 t-tab text-on-ink">Today</span>}
                        </span>
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={`truncate ${assigned ? 't-strong text-ink' : 't-body text-muted'}`}>
                            {assigned ? assigned.name : 'Rest'}
                          </span>
                          <Chevron />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>

              {open && <ShareWeek routines={routines} />}

              <section className="mt-6" aria-labelledby="planner-routines-heading">
                <h3 id="planner-routines-heading" className="t-title">
                  Routines
                </h3>
                <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                  {routines.map((routine) => (
                    <li key={routine.id}>
                      <button
                        type="button"
                        onClick={() => setEditingId(routine.id)}
                        className="press hover-surface flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate t-strong">{routine.name}</span>
                          <span className="mt-0.5 block t-small text-muted">
                            {routine.slots.length} {routine.slots.length === 1 ? 'lift' : 'lifts'} · {formatScheduleDays(routine.scheduleDays)}
                          </span>
                        </span>
                        <Chevron />
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 flex flex-col gap-2">
                  <Button variant="primary" onClick={() => setEditingId('new')}>
                    New routine
                  </Button>
                  <Button variant="secondary" onClick={onOpenBuild}>
                    Build a plan with the matcher
                  </Button>
                  <Button variant="secondary" onClick={openCatalog}>
                    Browse ready-made plans
                  </Button>
                </div>
              </section>
            </>
          )}
        </div>
        <UndoToast item={open && editingId === null ? undo : null} onDismiss={dismissUndo} placement="sheet" />
      </Sheet>

      <Sheet
        open={open && pickingDay !== null}
        onClose={() => {
          setAssignError(null)
          setPickingDay(null)
        }}
        title={pickingDay !== null ? FULL_DAY_NAMES[pickingDay] : ''}
      >
        {pickingDay !== null && (
          <div className="mt-3 flex flex-col gap-2">
            {assignError && (
              <p role="alert" className="rounded-xl border-[1.5px] border-line-strong bg-canvas p-3 t-strong">
                {assignError}
              </p>
            )}
            {routines.map((routine) => {
              const selected = pickedRoutine?.id === routine.id
              return (
                <button
                  key={routine.id}
                  type="button"
                  disabled={assigning}
                  aria-pressed={selected}
                  onClick={() => {
                    const day = pickingDay
                    requireLegal(() => void handleAssign(day, routine.id))
                  }}
                  className={`press flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border-[1.5px] px-4 py-2.5 text-left disabled:opacity-40 ${
                    selected ? 'border-ink bg-ink text-on-ink' : 'border-line bg-canvas text-ink hover-surface'
                  }`}
                >
                  <span className="truncate t-strong">{routine.name}</span>
                  <span className={`shrink-0 t-small ${selected ? 'text-on-ink/80' : 'text-muted'}`}>
                    {routine.slots.length} {routine.slots.length === 1 ? 'lift' : 'lifts'}
                  </span>
                </button>
              )
            })}
            <button
              type="button"
              disabled={assigning}
              aria-pressed={pickedRoutine === null}
              onClick={() => {
                const day = pickingDay
                requireLegal(() => void handleAssign(day, null))
              }}
              className={`press flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border-[1.5px] px-4 py-2.5 text-left disabled:opacity-40 ${
                pickedRoutine === null ? 'border-ink bg-ink text-on-ink' : 'border-line bg-canvas text-ink hover-surface'
              }`}
            >
              <span className="t-strong">Rest day</span>
            </button>
          </div>
        )}
      </Sheet>

      {editingId !== null && (
        <Suspense fallback={null}>
          <RoutineEditor
            routineId={open ? editingId : null}
            onClose={() => setEditingId(null)}
            onDeleted={showUndo}
            requireLegal={requireLegal}
          />
        </Suspense>
      )}

      {catalogMounted && (
        <Suspense fallback={null}>
          <PlanCatalogSheet
            open={open && catalogOpen}
            onClose={() => setCatalogOpen(false)}
            requireLegal={requireLegal}
            existingRoutineCount={routines.length}
          />
        </Suspense>
      )}
    </>
  )
}
