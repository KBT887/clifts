import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/Button'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import type { RequireLegal } from '../../components/Legal'
import { Sheet } from '../../components/Sheet'
import { UndoToast, type UndoAction, type UndoToastItem } from '../../components/UndoToast'
import { EQUIPMENT, EQUIPMENT_CATEGORIES, type EquipmentId } from '../../data/equipment'
import { deleteGymProfile, updateGymProfile, type GymProfile, type UnitSystem } from '../../db'
import { BarbellWeightsPanel, DumbbellWeightsPanel } from './WeightEditor'

type EquipmentFilter = 'most_used' | 'all' | 'selected'

const FILTER_OPTIONS: [EquipmentFilter, string][] = [
  ['most_used', 'Most used'],
  ['all', 'All'],
  ['selected', 'Selected'],
]

function barbellSummary(profile: GymProfile, unit: UnitSystem): string {
  const bar = unit === 'lb' ? profile.barWeightLb : profile.barWeightKg
  const count = (unit === 'lb' ? profile.platesLb : profile.platesKg).length
  return `${bar} ${unit} bar · ${count} ${count === 1 ? 'plate' : 'plates'}`
}

function dumbbellSummary(profile: GymProfile, unit: UnitSystem): string {
  const list = unit === 'lb' ? profile.dumbbellWeightsLb : profile.dumbbellWeightsKg
  if (list.length === 0) return `No ${unit} sizes`
  if (list.length === 1) return `${list[0]} ${unit} · 1 size`
  return `${list[0]}–${list[list.length - 1]} ${unit} · ${list.length} sizes`
}

export function GymEditor({
  profile,
  unit,
  open,
  onClose,
  requireLegal,
}: {
  profile: GymProfile | undefined
  unit: UnitSystem
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
}) {
  const nameInputId = useId()
  const searchInputId = useId()
  const bodyRef = useRef<HTMLDivElement>(null)
  const discardRef = useRef<HTMLDivElement>(null)
  const nextUndoId = useRef(0)

  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [nameError, setNameError] = useState<string | null>(null)
  const [nameSaved, setNameSaved] = useState(false)
  const [nameBusy, setNameBusy] = useState(false)

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<EquipmentFilter>('all')
  const [equipError, setEquipError] = useState<string | null>(null)

  const [barbellOpen, setBarbellOpen] = useState(false)
  const [dumbbellsOpen, setDumbbellsOpen] = useState(false)
  const [barDirty, setBarDirty] = useState(false)
  const [discardPrompt, setDiscardPrompt] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [undo, setUndo] = useState<UndoToastItem | null>(null)

  const showUndo = useCallback((action: UndoAction) => {
    setUndo({ id: ++nextUndoId.current, ...action })
  }, [])
  const dismissUndo = useCallback(() => setUndo(null), [])

  const resetLocalState = () => {
    setNameDraft(null)
    setNameError(null)
    setNameSaved(false)
    setSearch('')
    setFilter('all')
    setEquipError(null)
    setBarbellOpen(false)
    setDumbbellsOpen(false)
    setBarDirty(false)
    setDiscardPrompt(false)
    setConfirmDelete(false)
    setDeleteError(null)
    setUndo(null)
  }

  const checkedSet = useMemo(() => new Set(profile?.equipmentIds ?? []), [profile?.equipmentIds])

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase()
    return EQUIPMENT_CATEGORIES.map((cat) => {
      const items = EQUIPMENT.filter((item) => {
        if (item.category !== cat.id) return false
        if (filter === 'most_used' && !item.mostUsed) return false
        if (filter === 'selected' && !checkedSet.has(item.id)) return false
        if (q && !item.name.toLowerCase().includes(q)) return false
        return true
      })
      return { ...cat, items }
    }).filter((g) => g.items.length > 0)
  }, [search, filter, checkedSet])

  const displayName = nameDraft ?? profile?.name ?? ''
  const nameDirty = profile !== undefined && nameDraft !== null && nameDraft.trim() !== profile.name
  const hasUnsavedText = nameDirty || barDirty

  const finishClose = () => {
    resetLocalState()
    onClose()
  }

  // Prevent native Escape from closing the <dialog> while unsaved edits require confirmation.
  useEffect(() => {
    if (!open || !profile || !hasUnsavedText) return
    const dialog = bodyRef.current?.closest('dialog')
    if (!dialog) return
    const onCancel = (e: Event) => {
      e.preventDefault()
      setDiscardPrompt(true)
    }
    dialog.addEventListener('cancel', onCancel)
    return () => dialog.removeEventListener('cancel', onCancel)
  }, [open, profile, hasUnsavedText])

  // Ensure the dialog stays open and scroll/focus the discard prompt into view when triggered.
  useEffect(() => {
    if (!discardPrompt) return
    const dialog = bodyRef.current?.closest('dialog')
    if (dialog && !dialog.open) dialog.showModal()
    if (dialog) dialog.scrollTop = 0
    discardRef.current?.scrollIntoView?.({ block: 'nearest' })
    discardRef.current?.focus()
  }, [discardPrompt])

  // Unsaved edits are only ever thrown away by the explicit "Discard" button (finishClose).
  // Escape, the backdrop and edge swipes keep the sheet open and (re)show the prompt.
  const requestClose = () => {
    if (hasUnsavedText) {
      const dialog = bodyRef.current?.closest('dialog')
      if (dialog && !dialog.open) dialog.showModal()
      setDiscardPrompt(true)
      discardRef.current?.focus()
      return
    }
    finishClose()
  }

  const keepEditing = () => {
    setDiscardPrompt(false)
    const dialog = bodyRef.current?.closest('dialog')
    if (dialog && !dialog.open) dialog.showModal()
  }

  const handleNameSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!profile) return
    setNameError(null)
    setNameSaved(false)
    requireLegal(() => {
      setNameBusy(true)
      void updateGymProfile(profile.id, { name: displayName })
        .then(() => {
          setNameDraft(null)
          setNameSaved(true)
          setDiscardPrompt(false)
        })
        .catch((err: unknown) => {
          setNameError(err instanceof Error ? err.message : 'Could not save gym name.')
        })
        .finally(() => setNameBusy(false))
    })
  }

  const toggleEquipment = (id: EquipmentId) => {
    if (!profile) return
    setEquipError(null)
    const nextIds = checkedSet.has(id) ? profile.equipmentIds.filter((x) => x !== id) : [...profile.equipmentIds, id]
    requireLegal(() => {
      void updateGymProfile(profile.id, { equipmentIds: nextIds }).catch((err: unknown) => {
        setEquipError(err instanceof Error ? err.message : 'Could not update equipment.')
      })
    })
  }

  const handleDelete = () => {
    if (!profile) return
    setDeleteError(null)
    requireLegal(() => {
      setDeleteBusy(true)
      void deleteGymProfile(profile.id)
        .then(() => {
          finishClose()
        })
        .catch((err: unknown) => {
          setDeleteError(err instanceof Error ? err.message : 'Could not delete gym.')
        })
        .finally(() => setDeleteBusy(false))
    })
  }

  return (
    <Sheet full open={open && profile !== undefined} onClose={requestClose} title={profile?.name ?? 'Edit gym'}>
      {profile && (
        <div ref={bodyRef} className={undo ? 'pt-2 pb-24' : 'pt-2 pb-6'}>
          {discardPrompt && (
            <div
              ref={discardRef}
              tabIndex={-1}
              role="alert"
              data-testid="gym-discard-prompt"
              className="mb-4 rounded-xl border-[1.5px] border-line-strong bg-surface p-4 outline-none"
            >
              <p className="t-strong">You have unsaved edits to the gym name or bar weight.</p>
              <div className="mt-3 flex flex-col gap-2">
                <Button variant="secondary" onClick={finishClose}>
                  Discard and close
                </Button>
                <Button variant="quiet" onClick={keepEditing}>
                  Keep editing
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={handleNameSubmit}>
            <label htmlFor={nameInputId} className="block t-strong">
              Gym name
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id={nameInputId}
                type="text"
                maxLength={30}
                value={displayName}
                onChange={(e) => {
                  setNameDraft(e.target.value)
                  if (nameError) setNameError(null)
                  if (nameSaved) setNameSaved(false)
                }}
                autoComplete="off"
                className="h-12 min-w-0 flex-1 rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body"
              />
              <Button type="submit" variant="small" disabled={!nameDirty || nameBusy}>
                Save
              </Button>
            </div>
            {nameSaved && (
              <p role="status" className="mt-1.5 t-small text-muted">
                Name saved.
              </p>
            )}
            {nameError && (
              <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                {nameError}
              </p>
            )}
          </form>

          <section className="mt-5 border-t border-line pt-4">
            <button
              type="button"
              role="switch"
              aria-checked={profile.autoWarmupSets}
              onClick={() => {
                setEquipError(null)
                requireLegal(() => {
                  void updateGymProfile(profile.id, { autoWarmupSets: !profile.autoWarmupSets }).catch((err: unknown) => {
                    setEquipError(err instanceof Error ? err.message : 'Could not update warm-up setting.')
                  })
                })
              }}
              className="press hover-surface flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left"
            >
              <span className="min-w-0">
                <span className="block t-strong">Auto warm-up sets</span>
                <span className="block t-small text-muted">
                  Adds 50% × 5 and 75% × 3 ramp sets on compounds at 95 lb / 45 kg or above.
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 ${
                  profile.autoWarmupSets ? 'bg-ink' : 'border border-line-strong bg-surface-2'
                }`}
              >
                <span
                  className={`block size-5 rounded-full transition-transform duration-150 ease-[var(--ease-out)] motion-reduce:transition-none ${
                    profile.autoWarmupSets ? 'translate-x-5 bg-on-ink' : 'translate-x-0 bg-muted'
                  }`}
                />
              </span>
            </button>
          </section>

          <section className="mt-6 border-t border-line pt-5" aria-labelledby="equipment-heading">
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="equipment-heading" className="t-title">
                Equipment
              </h3>
              <span className="t-small text-muted">
                {checkedSet.size} of {EQUIPMENT.length} checked
              </span>
            </div>

            <div className="relative mt-3">
              <label htmlFor={searchInputId} className="sr-only">
                Search equipment
              </label>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20L16.2 16.2" />
              </svg>
              <input
                id={searchInputId}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search equipment"
                autoComplete="off"
                className="h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface pl-10 pr-12 t-body"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="hover-dim absolute top-0 right-0 grid size-12 place-items-center rounded-xl text-muted"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M4 4L12 12M12 4L4 12" />
                  </svg>
                </button>
              )}
            </div>

            <div role="group" aria-label="Filter equipment" className="mt-3 grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-line bg-surface p-1">
              {FILTER_OPTIONS.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={v === filter}
                  onClick={() => setFilter(v)}
                  className={`press min-h-12 rounded-[9px] t-strong ${v === filter ? 'bg-ink text-on-ink' : 'hover-dim text-muted'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {equipError && (
              <p role="alert" className="mt-3 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                {equipError}
              </p>
            )}

            {groups.length === 0 ? (
              <p className="mt-6 t-body text-muted">
                {search.trim()
                  ? `No equipment matches "${search.trim()}".`
                  : filter === 'selected'
                    ? 'No equipment checked yet.'
                    : 'No equipment to show.'}
              </p>
            ) : (
              <div className="mt-5 flex flex-col gap-6">
                {groups.map((group) => (
                  <div key={group.id}>
                    <h4 className="mb-2 t-strong text-muted">{group.name}</h4>
                    <ul className="divide-y divide-line border-t border-line">
                      {group.items.map((item) => {
                        const checked = checkedSet.has(item.id)
                        const isBarbell = item.id === 'barbell'
                        const isDumbbells = item.id === 'dumbbells'
                        return (
                          <li key={item.id} className="py-1">
                            <label className="hover-surface flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2 py-1">
                              <span className={`shrink-0 transition-opacity duration-150 ${checked ? 'opacity-100' : 'opacity-65'}`}>
                                <EquipmentIcon id={item.id} size={40} />
                              </span>
                              <span className={`min-w-0 flex-1 t-body ${checked ? 'font-semibold text-ink' : 'text-ink'}`}>
                                {item.name}
                              </span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleEquipment(item.id)}
                                className="size-[22px] shrink-0 accent-[var(--text-ink)]"
                              />
                            </label>

                            {isBarbell && (
                              <div className="pb-2 pl-2 pr-2">
                                <button
                                  type="button"
                                  aria-expanded={barbellOpen}
                                  aria-controls="barbell-weights-editor"
                                  aria-label="Edit weights for barbell"
                                  onClick={() => {
                                    setBarbellOpen((v) => {
                                      if (v) setBarDirty(false)
                                      return !v
                                    })
                                  }}
                                  className="press hover-surface flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 text-left"
                                >
                                  <span className="min-w-0 truncate t-small text-muted">{barbellSummary(profile, unit)}</span>
                                  <span className="inline-flex shrink-0 items-center gap-1 t-strong">
                                    {barbellOpen ? 'Done' : 'Edit weights'}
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
                                      className={`transition-transform duration-200 ${barbellOpen ? 'rotate-180' : ''}`}
                                    >
                                      <path d="M4 6L8 10L12 6" />
                                    </svg>
                                  </span>
                                </button>
                                {barbellOpen && (
                                  <BarbellWeightsPanel
                                    key={`${profile.id}-${unit}`}
                                    profile={profile}
                                    unit={unit}
                                    requireLegal={requireLegal}
                                    onBarDirtyChange={setBarDirty}
                                    onUndo={showUndo}
                                  />
                                )}
                              </div>
                            )}

                            {isDumbbells && (
                              <div className="pb-2 pl-2 pr-2">
                                <button
                                  type="button"
                                  aria-expanded={dumbbellsOpen}
                                  aria-controls="dumbbell-weights-editor"
                                  aria-label="Edit weights for dumbbells"
                                  onClick={() => setDumbbellsOpen((v) => !v)}
                                  className="press hover-surface flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 text-left"
                                >
                                  <span className="min-w-0 truncate t-small text-muted">{dumbbellSummary(profile, unit)}</span>
                                  <span className="inline-flex shrink-0 items-center gap-1 t-strong">
                                    {dumbbellsOpen ? 'Done' : 'Edit weights'}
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
                                      className={`transition-transform duration-200 ${dumbbellsOpen ? 'rotate-180' : ''}`}
                                    >
                                      <path d="M4 6L8 10L12 6" />
                                    </svg>
                                  </span>
                                </button>
                                {dumbbellsOpen && (
                                  <DumbbellWeightsPanel
                                    key={`${profile.id}-${unit}`}
                                    profile={profile}
                                    unit={unit}
                                    requireLegal={requireLegal}
                                    onUndo={showUndo}
                                  />
                                )}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="mt-8 border-t border-line pt-5">
            {!confirmDelete ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setDeleteError(null)
                  setConfirmDelete(true)
                }}
              >
                Delete this gym
              </Button>
            ) : (
              <div className="rounded-xl border-[1.5px] border-line-strong bg-surface p-4">
                <p className="t-strong">Delete &ldquo;{profile.name}&rdquo;?</p>
                <p className="mt-1 t-small text-muted">This removes the gym profile and its saved equipment from this device.</p>
                {deleteError && (
                  <p role="alert" className="mt-3 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                    {deleteError}
                  </p>
                )}
                <div className="mt-3 flex flex-col gap-2">
                  <Button disabled={deleteBusy} onClick={handleDelete}>
                    Delete gym
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() => {
                      setConfirmDelete(false)
                      setDeleteError(null)
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
      <UndoToast item={open && profile !== undefined ? undo : null} onDismiss={dismissUndo} placement="sheet" />
    </Sheet>
  )
}
