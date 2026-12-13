import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '../components/Button'
import { EquipmentIcon } from '../components/EquipmentIcon'
import type { RequireLegal } from '../components/Legal'
import { LiftForm } from '../components/LiftForm'
import { MusclePicker } from '../components/MusclePicker'
import { Sheet } from '../components/Sheet'
import { UndoToast, type UndoAction, type UndoToastItem } from '../components/UndoToast'
import { availableEquipment } from '../data/equipment'
import type { MuscleId } from '../data/muscles'
import { getActiveGymProfile, getSettings, listLifts, useLive, type Exercise } from '../db'
import { primaryEquipmentId } from '../lib/liftEquipment'
import {
  equipmentKindLabel,
  filterLifts,
  liftCountLabel,
  missingEquipmentLabel,
  muscleName,
} from './library/filter'
import { LiftDetailsSheet } from './library/LiftDetailsSheet'

export interface LiftLibraryProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** Picking mode (routine editor): a row tap calls this instead of opening the lift's details. */
  onPick?: (lift: Exercise) => void
  /** Muscles already ticked in the filter when the library opens. */
  initialMuscles?: readonly MuscleId[]
}

/** Full-screen lift list: search, muscle filter, "only what this gym has", lift details with cues, and custom lift create, edit, delete. */
export function LiftLibrary({ open, onClose, requireLegal, onPick, initialMuscles }: LiftLibraryProps) {
  const searchId = useId()
  const lifts = useLive(() => listLifts().catch(() => []))
  const activeGym = useLive(() => getActiveGymProfile().catch(() => undefined))
  const figure = useLive(() => getSettings().then((s) => s.bodyFigure ?? 'mixed', () => 'mixed' as const))

  const [query, setQuery] = useState('')
  const [selectedMuscles, setSelectedMuscles] = useState<MuscleId[]>(() => [...(initialMuscles ?? [])])
  const [musclesOpen, setMusclesOpen] = useState(false)
  const [onlyGym, setOnlyGym] = useState(true)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingLift, setEditingLift] = useState<Exercise | null>(null)
  const [undo, setUndo] = useState<UndoToastItem | null>(null)
  const nextUndoId = useRef(0)
  const showUndo = useCallback((action: UndoAction) => {
    setUndo({ id: ++nextUndoId.current, ...action })
  }, [])
  const dismissUndo = useCallback(() => setUndo(null), [])

  const prevOpen = useRef(open)
  useEffect(() => {
    if (open && !prevOpen.current) {
      setQuery('')
      setSelectedMuscles([...(initialMuscles ?? [])])
      setMusclesOpen(false)
      setOnlyGym(true)
      setDetailId(null)
      setFormOpen(false)
      setEditingLift(null)
      setUndo(null)
    } else if (!open && prevOpen.current) {
      setUndo(null)
    }
    prevOpen.current = open
  }, [open, initialMuscles])

  const available = useMemo(
    () => (activeGym ? availableEquipment(activeGym.equipmentIds) : null),
    [activeGym],
  )

  const visible = useMemo(
    () =>
      lifts
        ? filterLifts(lifts, {
            query,
            muscles: selectedMuscles,
            onlyGym,
            available,
          })
        : [],
    [lifts, query, selectedMuscles, onlyGym, available],
  )

  const detailLift = useMemo(
    () => (detailId && lifts ? lifts.find((l) => l.id === detailId) ?? null : null),
    [detailId, lifts],
  )

  const toggleMuscle = (muscle: MuscleId) => {
    setSelectedMuscles((prev) =>
      prev.includes(muscle) ? prev.filter((m) => m !== muscle) : [...prev, muscle],
    )
  }

  const clearFilters = () => {
    setQuery('')
    setSelectedMuscles([])
    setOnlyGym(false)
  }

  const openCreate = () => {
    setEditingLift(null)
    setFormOpen(true)
  }

  const openEdit = (lift: Exercise) => {
    setEditingLift(lift)
    setFormOpen(true)
  }

  const hasFilters = query.trim().length > 0 || selectedMuscles.length > 0 || (onlyGym && activeGym !== undefined)

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Lifts" full>
        <div className="sticky top-0 z-10 -mx-6 border-b border-line bg-canvas px-6 pt-2 pb-3">
          <div className="relative flex items-center">
            <label htmlFor={searchId} className="sr-only">
              Search lifts
            </label>
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none absolute left-3.5 text-muted"
            >
              <circle cx="9" cy="9" r="6" />
              <path d="M13.5 13.5L17.5 17.5" />
            </svg>
            <input
              id={searchId}
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search lifts"
              autoComplete="off"
              className="h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface pl-10 pr-12 t-body text-ink placeholder:text-muted"
            />
            {query.length > 0 && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="hover-dim absolute right-0 grid size-12 place-items-center rounded-xl text-muted"
              >
                <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M5 5L15 15M15 5L5 15" />
                </svg>
              </button>
            )}
          </div>

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              aria-expanded={musclesOpen}
              aria-pressed={musclesOpen}
              onClick={() => setMusclesOpen((v) => !v)}
              className={`press inline-flex min-h-12 flex-1 items-center justify-between gap-2 rounded-xl border-[1.5px] px-3.5 t-strong ${
                musclesOpen
                  ? 'border-ink bg-ink text-on-ink'
                  : selectedMuscles.length > 0
                    ? 'border-ink bg-surface-2 text-ink'
                    : 'hover-surface border-line-strong bg-surface text-ink'
              }`}
            >
              <span>{selectedMuscles.length > 0 ? `Muscles (${selectedMuscles.length})` : 'Muscles'}</span>
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`shrink-0 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${musclesOpen ? 'rotate-180' : ''}`}
              >
                <path d="M4 6L8 10L12 6" />
              </svg>
            </button>

            <Button variant="small" className="shrink-0" onClick={openCreate}>
              New lift
            </Button>
          </div>
        </div>

        {musclesOpen && (
          <div className="mt-3 border-b border-line pb-4">
            <div className="mb-2 flex min-h-12 items-center justify-between gap-2">
              <span className="t-small text-muted">
                {selectedMuscles.length > 0
                  ? selectedMuscles.map(muscleName).join(', ')
                  : 'Filter by primary muscle'}
              </span>
              {selectedMuscles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedMuscles([])}
                  className="press hover-dim -mr-2 min-h-12 shrink-0 px-2 t-strong"
                >
                  Clear
                </button>
              )}
            </div>
            <MusclePicker selected={selectedMuscles} onToggle={toggleMuscle} figure={figure} />
          </div>
        )}

        {activeGym && (
          <button
            type="button"
            aria-pressed={onlyGym}
            onClick={() => setOnlyGym((v) => !v)}
            className="press hover-surface mt-3 flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2 text-left"
          >
            <span className="min-w-0 t-body">Only lifts {activeGym.name} can do</span>
            <span
              aria-hidden="true"
              className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 ${
                onlyGym ? 'bg-ink' : 'border border-line-strong bg-surface-2'
              }`}
            >
              <span
                className={`block size-5 rounded-full transition-transform duration-150 ease-[var(--ease-out)] motion-reduce:transition-none ${
                  onlyGym ? 'translate-x-5 bg-on-ink' : 'translate-x-0 bg-muted'
                }`}
              />
            </span>
          </button>
        )}

        {lifts === undefined ? (
          <p className="py-8 text-center t-body text-muted">Loading lifts...</p>
        ) : (
          <>
            <div className="mt-3 flex items-center justify-between pb-2">
              <p className="t-small text-muted" aria-live="polite">
                {liftCountLabel(visible.length)}
              </p>
              {(query.trim().length > 0 || selectedMuscles.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    setSelectedMuscles([])
                  }}
                  className="press hover-dim -my-3 -mr-2 min-h-12 px-2 t-small font-semibold text-muted"
                >
                  Clear filters
                </button>
              )}
            </div>

            {visible.length === 0 ? (
              <div className="mt-2 rounded-xl border border-line bg-surface p-5 text-center">
                {hasFilters ? (
                  <>
                    <p className="t-body text-muted">No lifts match.</p>
                    <Button variant="secondary" className="mt-3" onClick={clearFilters}>
                      Clear the filters
                    </Button>
                  </>
                ) : (
                  <p className="t-body text-muted">No lifts available.</p>
                )}
              </div>
            ) : (
              <ul className={`border-t border-line ${undo ? 'pb-24' : 'pb-4'}`}>
                {visible.map((lift) => {
                  const missing = available ? missingEquipmentLabel(lift, available) : null
                  const dimmed = !onlyGym && missing !== null
                  const firstMuscle = lift.primaryMuscles[0] ? muscleName(lift.primaryMuscles[0]) : ''
                  const meta = firstMuscle
                    ? `${firstMuscle} · ${equipmentKindLabel(lift.equipment)}`
                    : equipmentKindLabel(lift.equipment)
                  const equipId = primaryEquipmentId(lift)
                  const leadingIcon = (
                    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center">
                      {equipId ? (
                        <EquipmentIcon id={equipId} size={32} />
                      ) : (
                        <span className="h-[2px] w-3.5 rounded-full bg-line-strong" />
                      )}
                    </span>
                  )

                  if (onPick) {
                    return (
                      <li key={lift.id} className="flex items-center gap-2 border-b border-line">
                        <button
                          type="button"
                          onClick={() => {
                            onPick(lift)
                            onClose()
                          }}
                          className={`press hover-surface -ml-2 flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2.5 text-left ${
                            dimmed ? 'opacity-55' : ''
                          }`}
                        >
                          {leadingIcon}
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="t-strong">{lift.name}</span>
                              {lift.isCustom && (
                                <span className="shrink-0 rounded-md border border-line-strong px-1.5 py-0.5 t-tab text-muted">
                                  Custom
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block t-small text-muted">{meta}</span>
                            {dimmed && missing && <span className="mt-0.5 block t-small text-muted">{missing}</span>}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailId(lift.id)}
                          aria-label={`Details for ${lift.name}`}
                          className="press hover-surface min-h-12 shrink-0 rounded-xl border border-line-strong px-3 t-small font-semibold"
                        >
                          Details
                        </button>
                      </li>
                    )
                  }

                  return (
                    <li key={lift.id} className="border-b border-line">
                      <button
                        type="button"
                        onClick={() => setDetailId(lift.id)}
                        className={`press hover-surface -mx-2 flex min-h-14 w-[calc(100%+16px)] items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left ${
                          dimmed ? 'opacity-55' : ''
                        }`}
                      >
                        {leadingIcon}
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="t-strong">{lift.name}</span>
                            {lift.isCustom && (
                              <span className="shrink-0 rounded-md border border-line-strong px-1.5 py-0.5 t-tab text-muted">
                                Custom
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block t-small text-muted">{meta}</span>
                          {dimmed && missing && <span className="mt-0.5 block t-small text-muted">{missing}</span>}
                        </span>
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="shrink-0 text-muted"
                        >
                          <path d="M6 4L10 8L6 12" />
                        </svg>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
        <UndoToast item={open ? undo : null} onDismiss={dismissUndo} placement="sheet" />
      </Sheet>

      <LiftDetailsSheet
        lift={detailLift}
        onClose={() => setDetailId(null)}
        onEdit={openEdit}
        onDeleted={showUndo}
        requireLegal={requireLegal}
        figure={figure}
      />

      <LiftForm
        open={formOpen}
        onClose={() => {
          setFormOpen(false)
          setEditingLift(null)
        }}
        requireLegal={requireLegal}
        lift={editingLift}
      />
    </>
  )
}
