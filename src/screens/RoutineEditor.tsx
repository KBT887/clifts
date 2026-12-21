import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { listLifts, listRoutines, saveRoutine, useLive, type Exercise, type Routine, type RoutineSlot } from '../db'
import { deleteRoutineUndoable } from '../db/undoDelete'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'
import { UndoToast, type UndoAction, type UndoToastItem } from '../components/UndoToast'
import { DAY_NAMES } from '../lib/week'
import { primaryEquipmentId } from '../lib/liftEquipment'
import { cleanSupersets, pairActionForSlot, supersetLabels, togglePairWithNext } from '../lib/supersets'
import { isTimedLift } from '../lib/timed'
import { FULL_DAY_NAMES } from './routine/days'
import { SlotCard, type DraftSlot } from './routine/SlotCard'

const LiftLibrary = lazy(() => import('./LiftLibrary').then((m) => ({ default: m.LiftLibrary })))

export interface RoutineEditorProps {
  /** A routine id to edit, 'new' for an empty routine, null when closed. */
  routineId: string | 'new' | null
  onClose: () => void
  requireLegal: RequireLegal
  /** Called with an undo action right after an existing routine is deleted. */
  onDeleted?: (action: UndoAction) => void
  /** With 'new': start from this unsaved routine instead of an empty one. */
  draft?: { name: string; slots: readonly RoutineSlot[] }
}

type LoadResult<T> = { ok: true; data: T } | { ok: false; error: string }

let slotUidCounter = 0
const makeUid = () => `slot_${++slotUidCounter}`

function toDraftSlots(slots: readonly RoutineSlot[]): DraftSlot[] {
  return cleanSupersets([...slots].sort((a, b) => a.order - b.order)).map((s) => ({ ...s, uid: makeUid() }))
}

function serializeDraft(name: string, scheduleDays: readonly number[], slots: readonly RoutineSlot[]): string {
  return JSON.stringify({
    name,
    scheduleDays: [...scheduleDays].sort((a, b) => a - b),
    slots: cleanSupersets(slots).map((s) => ({
      exerciseId: s.exerciseId,
      targetSets: s.targetSets,
      repMin: s.repMin,
      repMax: s.repMax,
      restSeconds: s.restSeconds,
      incrementOverrideKg: s.incrementOverrideKg,
      supersetGroup: s.supersetGroup,
    })),
  })
}

interface RoutineFormProps {
  existingId: string | null
  initialName: string
  initialDays: readonly number[]
  initialSlots: readonly RoutineSlot[]
  otherRoutines: readonly Routine[]
  liftsById: ReadonlyMap<string, Exercise>
  onClose: () => void
  onDeleted?: (action: UndoAction) => void
  requireLegal: RequireLegal
  onOpenPicker: (onPick: (lift: Exercise) => void) => void
  registerCloseGuard: (fn: (() => void) | null) => void
  onAskDiscard: () => void
  onSlotUndo: (action: UndoAction) => void
  hasUndoToast: boolean
}

function RoutineForm({
  existingId,
  initialName,
  initialDays,
  initialSlots,
  otherRoutines,
  liftsById,
  onClose,
  onDeleted,
  requireLegal,
  onOpenPicker,
  registerCloseGuard,
  onAskDiscard,
  onSlotUndo,
  hasUndoToast,
}: RoutineFormProps) {
  const nameId = useId()
  const daysHeadingId = useId()
  const liftsHeadingId = useId()

  const [name, setName] = useState(initialName)
  const [scheduleDays, setScheduleDays] = useState<number[]>(() => [...initialDays].sort((a, b) => a - b))
  const [slots, setSlots] = useState<DraftSlot[]>(() => toDraftSlots(initialSlots))
  const [baseline] = useState(() => serializeDraft(initialName, initialDays, initialSlots))

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isDirty = useMemo(() => serializeDraft(name, scheduleDays, slots) !== baseline, [name, scheduleDays, slots, baseline])

  useEffect(() => {
    registerCloseGuard(() => {
      if (isDirty) onAskDiscard()
      else onClose()
    })
    return () => registerCloseGuard(null)
  }, [isDirty, onAskDiscard, onClose, registerCloseGuard])

  const conflicts = useMemo(() => {
    const list: { day: number; owner: string }[] = []
    for (const day of scheduleDays) {
      const owner = otherRoutines.find((r) => r.scheduleDays.includes(day))
      if (owner) list.push({ day, owner: owner.name })
    }
    return list
  }, [scheduleDays, otherRoutines])

  const toggleDay = (day: number) => {
    setScheduleDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)))
  }

  const updateSlot = (uid: string, patch: Partial<RoutineSlot>) => {
    setSlots((prev) => prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s)))
  }

  const moveSlot = (index: number, delta: -1 | 1) => {
    setSlots((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return cleanSupersets(next)
    })
  }

  const removeSlot = (uid: string) => {
    const removedIndex = slots.findIndex((s) => s.uid === uid)
    if (removedIndex === -1) return
    const removed = slots[removedIndex]
    const group = removed.supersetGroup
    const partner = group !== undefined ? slots.find((s) => s.uid !== uid && s.supersetGroup === group) : undefined
    const liftName = liftsById.get(removed.exerciseId)?.name ?? 'Lift'
    setSlots((prev) => cleanSupersets(prev.filter((s) => s.uid !== uid)))
    onSlotUndo({
      label: `Removed ${liftName}.`,
      undo: async () => {
        setSlots((prev) => {
          if (prev.some((s) => s.uid === removed.uid)) return prev
          const next = [...prev]
          const insertAt = Math.min(removedIndex, next.length)
          next.splice(insertAt, 0, removed)
          if (partner && group !== undefined) {
            const restored = next.map((s) => (s.uid === partner.uid ? { ...s, supersetGroup: group } : s))
            return cleanSupersets(restored)
          }
          return cleanSupersets(next)
        })
        return true
      },
    })
  }

  const togglePair = (index: number) => {
    setSlots((prev) => togglePairWithNext(prev, index))
  }

  const slotLabels = useMemo(() => supersetLabels(slots), [slots])

  const openPicker = () => {
    onOpenPicker((lift) => {
      setSlots((prev) => {
        if (prev.length >= 20) return prev
        return [
          ...prev,
          {
            uid: makeUid(),
            exerciseId: lift.id,
            order: prev.length,
            targetSets: 3,
            repMin: lift.defaultRepRange.min,
            repMax: lift.defaultRepRange.max,
            restSeconds: lift.defaultRestSeconds,
          },
        ]
      })
    })
  }

  const doSave = async () => {
    setError(null)
    setSaving(true)
    try {
      await (await import('../db/boot')).bootSeed()
      const payloadSlots: RoutineSlot[] = cleanSupersets(slots).map((s, index) => {
        const slot: RoutineSlot = {
          exerciseId: s.exerciseId,
          order: index,
          targetSets: s.targetSets,
          repMin: s.repMin,
          repMax: s.repMax,
          restSeconds: s.restSeconds,
        }
        if (s.incrementOverrideKg !== undefined) slot.incrementOverrideKg = s.incrementOverrideKg
        if (s.supersetGroup !== undefined) slot.supersetGroup = s.supersetGroup
        return slot
      })
      await saveRoutine({
        ...(existingId !== null ? { id: existingId } : {}),
        name,
        scheduleDays,
        slots: payloadSlots,
      })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the routine.')
    } finally {
      setSaving(false)
    }
  }

  const doDelete = async () => {
    if (existingId === null) return
    setError(null)
    setSaving(true)
    try {
      const undone = await deleteRoutineUndoable(existingId)
      if (undone) onDeleted?.({ label: 'Routine deleted.', undo: undone.undo })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the routine.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={hasUndoToast ? 'pb-24' : 'pb-4'}>
      <div className="mt-4">
        <label htmlFor={nameId} className="t-strong">
          Routine name
        </label>
        <input
          id={nameId}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          placeholder="Push day"
          autoComplete="off"
          className="mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3.5 t-body"
        />
      </div>

      <section className="mt-6" aria-labelledby={daysHeadingId}>
        <h3 id={daysHeadingId} className="t-title">
          Training days
        </h3>
        <div role="group" aria-label="Training days" className="mt-2 grid grid-cols-7 divide-x divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {DAY_NAMES.map((label, day) => {
            const active = scheduleDays.includes(day)
            return (
              <button
                key={label}
                type="button"
                aria-pressed={active}
                onClick={() => toggleDay(day)}
                className={`press min-h-12 t-small font-semibold ${active ? 'bg-ink text-on-ink' : 'hover-surface text-muted'}`}
              >
                {label}
              </button>
            )
          })}
        </div>
        {conflicts.length > 0 && (
          <div className="mt-2 flex flex-col gap-1 t-small text-muted" role="status">
            {conflicts.map(({ day, owner }) => (
              <p key={day}>
                {FULL_DAY_NAMES[day]} is {owner} now. Saving moves it here.
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="mt-6" aria-labelledby={liftsHeadingId}>
        <div className="flex items-baseline justify-between gap-2">
          <h3 id={liftsHeadingId} className="t-title">
            Lifts
          </h3>
          <span className="t-small text-muted">
            {slots.length} {slots.length === 1 ? 'lift' : 'lifts'}
          </span>
        </div>

        {slots.length === 0 ? (
          <p className="mt-2 t-body text-muted">No lifts yet. Add lifts now, or save and fill it in later.</p>
        ) : (
          <ol className="mt-3 flex flex-col">
            {slots.map((slot, index) => {
              const lift = liftsById.get(slot.exerciseId)
              const nextSlot = slots[index + 1]
              const nextLift = nextSlot ? liftsById.get(nextSlot.exerciseId) : undefined
              return (
                <SlotCard
                  key={slot.uid}
                  slot={slot}
                  index={index}
                  total={slots.length}
                  name={lift?.name ?? 'Unknown lift'}
                  timed={isTimedLift(lift)}
                  equipmentId={primaryEquipmentId(lift)}
                  supersetLabel={slotLabels[index]}
                  pairAction={pairActionForSlot(slots, index)}
                  nextName={nextLift?.name}
                  onTogglePair={() => togglePair(index)}
                  onChange={(patch) => updateSlot(slot.uid, patch)}
                  onMoveUp={() => moveSlot(index, -1)}
                  onMoveDown={() => moveSlot(index, 1)}
                  onRemove={() => removeSlot(slot.uid)}
                />
              )
            })}
          </ol>
        )}

        <div className="mt-3">
          <Button variant="secondary" disabled={slots.length >= 20} onClick={openPicker}>
            Add a lift
          </Button>
          {slots.length >= 20 && <p className="mt-2 t-small text-muted">A routine can hold at most 20 lifts.</p>}
        </div>
      </section>

      <div className="mt-6 border-t border-line pt-5">
        {error && (
          <p role="alert" className="mb-3 rounded-xl border-[1.5px] border-line-strong bg-surface p-3 t-strong">
            {error}
          </p>
        )}
        <Button variant="primary" disabled={saving} onClick={() => requireLegal(() => void doSave())}>
          {saving ? 'Saving...' : 'Save routine'}
        </Button>

        {existingId !== null && (
          <div className="mt-3">
            {!confirmDelete ? (
              <Button variant="secondary" disabled={saving} onClick={() => setConfirmDelete(true)}>
                Delete routine
              </Button>
            ) : (
              <div className="rounded-xl border-[1.5px] border-line-strong bg-surface p-3.5">
                <p className="t-strong">Delete &ldquo;{initialName}&rdquo;?</p>
                <p className="mt-1 t-small text-muted">Its scheduled days become rest days. Logged workouts stay in your history.</p>
                <div className="mt-3 flex flex-col gap-2">
                  <Button variant="primary" disabled={saving} onClick={() => requireLegal(() => void doDelete())}>
                    {saving ? 'Deleting...' : 'Delete routine'}
                  </Button>
                  <Button variant="quiet" disabled={saving} onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** Full-screen editor for one routine: name, lifts (add, remove, reorder), sets, rep range, rest and training days. */
export function RoutineEditor({ routineId, onClose, onDeleted, requireLegal, draft }: RoutineEditorProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const closeGuardRef = useRef<(() => void) | null>(null)
  const pickHandlerRef = useRef<((lift: Exercise) => void) | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [slotUndo, setSlotUndo] = useState<UndoToastItem | null>(null)
  const nextUndoId = useRef(0)
  const showSlotUndo = useCallback((action: UndoAction) => {
    setSlotUndo({ id: ++nextUndoId.current, ...action })
  }, [])
  const dismissSlotUndo = useCallback(() => setSlotUndo(null), [])

  const routinesState = useLive<LoadResult<Routine[]>>(async () => {
    try {
      return { ok: true, data: await listRoutines() }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Could not load routines.' }
    }
  }, [])

  const liftsState = useLive<LoadResult<Exercise[]>>(async () => {
    try {
      return { ok: true, data: await listLifts() }
    } catch {
      return { ok: false, error: 'Could not load lifts.' }
    }
  }, [])

  const liftsById = useMemo(() => {
    const map = new Map<string, Exercise>()
    if (liftsState?.ok) {
      for (const lift of liftsState.data) map.set(lift.id, lift)
    }
    return map
  }, [liftsState])

  const otherRoutines = useMemo(
    () => (routinesState?.ok ? routinesState.data.filter((r) => r.id !== routineId) : []),
    [routinesState, routineId],
  )
  const existing = routineId && routineId !== 'new' && routinesState?.ok ? routinesState.data.find((r) => r.id === routineId) : undefined

  const finishClose = useCallback(() => {
    setPickerOpen(false)
    setConfirmDiscard(false)
    setSlotUndo(null)
    pickHandlerRef.current = null
    onClose()
  }, [onClose])

  const handleClose = () => {
    if (closeGuardRef.current) closeGuardRef.current()
    else finishClose()
  }

  const registerCloseGuard = useCallback((fn: (() => void) | null) => {
    closeGuardRef.current = fn
  }, [])

  const handleOpenPicker = useCallback((onPick: (lift: Exercise) => void) => {
    pickHandlerRef.current = onPick
    setPickerOpen(true)
  }, [])

  const handleAskDiscard = useCallback(() => {
    setConfirmDiscard(true)
  }, [])

  const keepEditing = () => {
    setConfirmDiscard(false)
    // Native Escape closes the parent <dialog> before firing onClose; reopen it if needed.
    const parentDialog = bodyRef.current?.closest('dialog')
    if (parentDialog && !parentDialog.open) parentDialog.showModal()
  }

  const title = routineId === 'new' ? 'New routine' : 'Edit routine'

  // Child dialogs stay siblings of the editor <Sheet> so their React onClose events never bubble into it.
  return (
    <>
      <Sheet open={routineId !== null} onClose={handleClose} title={title} full>
        <div ref={bodyRef}>
          {routineId === 'new' ? (
            <RoutineForm
              key="new"
              existingId={null}
              initialName={draft?.name ?? 'New routine'}
              initialDays={[]}
              initialSlots={draft?.slots ?? []}
              otherRoutines={otherRoutines}
              liftsById={liftsById}
              onClose={finishClose}
              requireLegal={requireLegal}
              onOpenPicker={handleOpenPicker}
              registerCloseGuard={registerCloseGuard}
              onAskDiscard={handleAskDiscard}
              onSlotUndo={showSlotUndo}
              hasUndoToast={slotUndo !== null}
            />
          ) : routineId !== null ? (
            routinesState === undefined ? (
              <p className="mt-4 t-body text-muted">Loading routine...</p>
            ) : !routinesState.ok ? (
              <div className="mt-4 flex flex-col gap-3">
                <p role="alert" className="t-body text-muted">
                  {routinesState.error}
                </p>
                <Button variant="secondary" onClick={finishClose}>
                  Close
                </Button>
              </div>
            ) : !existing ? (
              <div className="mt-4 flex flex-col gap-3">
                <p className="t-body text-muted">That routine could not be found.</p>
                <Button variant="secondary" onClick={finishClose}>
                  Close
                </Button>
              </div>
            ) : (
              <RoutineForm
                key={existing.id}
                existingId={existing.id}
                initialName={existing.name}
                initialDays={existing.scheduleDays}
                initialSlots={existing.slots}
                otherRoutines={otherRoutines}
                liftsById={liftsById}
                onClose={finishClose}
                onDeleted={onDeleted}
                requireLegal={requireLegal}
                onOpenPicker={handleOpenPicker}
                registerCloseGuard={registerCloseGuard}
                onAskDiscard={handleAskDiscard}
                onSlotUndo={showSlotUndo}
                hasUndoToast={slotUndo !== null}
              />
            )
          ) : null}
        </div>
        <UndoToast item={routineId !== null && !pickerOpen && !confirmDiscard ? slotUndo : null} onDismiss={dismissSlotUndo} placement="sheet" />
      </Sheet>

      {pickerOpen && (
        <Suspense fallback={null}>
          <LiftLibrary
            open={routineId !== null && pickerOpen}
            onPick={(lift) => {
              pickHandlerRef.current?.(lift)
              setPickerOpen(false)
            }}
            requireLegal={requireLegal}
            onClose={() => setPickerOpen(false)}
          />
        </Suspense>
      )}

      <Sheet open={routineId !== null && confirmDiscard} onClose={keepEditing} title="Discard changes?">
        <p className="mt-1 t-body text-muted">Your edits to this routine have not been saved.</p>
        <div className="mt-4 flex flex-col gap-2">
          <Button variant="primary" onClick={finishClose}>
            Discard changes
          </Button>
          <Button variant="quiet" onClick={keepEditing}>
            Keep editing
          </Button>
        </div>
      </Sheet>
    </>
  )
}
