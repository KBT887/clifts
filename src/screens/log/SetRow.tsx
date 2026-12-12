import { useState } from 'react'
import { updateLoggedSet } from '../../db/history'
import { deleteLoggedSetUndoable } from '../../db/undoDelete'
import type { LoggedSet, SetType } from '../../db'
import { Button } from '../../components/Button'
import { Segmented } from '../../components/Segmented'
import { Stepper } from '../../components/Stepper'
import type { UndoAction } from '../../components/UndoToast'
import { RECORD_LABEL, type RecordKind } from '../../lib/setRecords'
import { displayWeightIn, type Unit } from '../../lib/units'

const TYPES: readonly [SetType, string][] = [['warmup', 'Warm-up'], ['working', 'Working'], ['drop', 'Drop'], ['failure', 'Failure']]
const typeName = (t: SetType) => TYPES.find(([v]) => v === t)?.[1] ?? t

/** One logged set. Tap Edit for Stepper controls; deleting asks first. */
export function SetRow({
  set,
  label,
  unit,
  record,
  onDeleted,
}: {
  set: LoggedSet
  label: string
  unit: Unit
  record?: RecordKind
  onDeleted: (action: UndoAction) => void
}) {
  const shown = displayWeightIn(set, unit)
  const [editing, setEditing] = useState(false)
  const [weight, setWeight] = useState(shown)
  const [reps, setReps] = useState(set.reps)
  const [type, setType] = useState(set.setType)
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  if (!editing) {
    return (
      <li className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-2">
        <span className="min-w-0 t-body">
          <span className="t-num-m">{shown} {unit} x {set.reps}</span>
          <span className="text-muted"> · {label}{(set.setType === 'drop' || set.setType === 'failure') && ` · ${typeName(set.setType)}`}</span>
          {record && (
            <span
              role="img"
              aria-label={`Record: ${RECORD_LABEL[record].toLowerCase()}`}
              className="record-tag ml-2 inline-block rounded-md px-1.5 align-middle t-small font-semibold leading-[18px] whitespace-nowrap text-ink shadow-[inset_0_0_0_1px_var(--text-ink)]"
            >
              {RECORD_LABEL[record]}
            </span>
          )}
        </span>
        <Button variant="small" className="shrink-0" aria-label={`Edit ${label.toLowerCase()}`} onClick={() => { setWeight(shown); setReps(set.reps); setType(set.setType); setEditing(true) }}>
          Edit
        </Button>
      </li>
    )
  }

  const save = async () => {
    // Untouched weight keeps its exact stored value; only a changed one is re-stored in the display unit.
    await updateLoggedSet(set.id, { ...(weight !== shown && { weight: { value: weight, unit } }), reps, setType: type })
    setEditing(false)
  }

  const remove = async () => {
    if (deleting) return
    setDeleting(true)
    try {
      const undone = await deleteLoggedSetUndoable(set.id)
      if (undone) onDeleted({ label: 'Set deleted.', undo: undone.undo })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <li className="border-b border-line py-3" aria-label={`Editing ${label.toLowerCase()}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Stepper label={`Weight (${unit})`} value={weight} min={0} max={2000} step={2.5} onChange={setWeight} />
        <Stepper label="Reps" value={reps} min={1} max={100} onChange={setReps} />
      </div>
      <Segmented label="Set type" hideLabel className="mt-3" value={type} options={TYPES} onChange={setType} />
      {confirming ? (
        <div role="alertdialog" aria-label="Delete set" className="mt-3">
          <p className="t-body">Delete this set?</p>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Button variant="small" onClick={() => setConfirming(false)}>Keep</Button>
            <Button variant="small" disabled={deleting} onClick={() => void remove()}>Delete set</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-3">
          <Button variant="small" onClick={() => setEditing(false)}>Cancel</Button>
          <Button variant="small" onClick={() => setConfirming(true)}>Delete</Button>
          <Button onClick={() => void save()} className="h-12!">Save</Button>
        </div>
      )}
    </li>
  )
}
