import { useState, type CSSProperties } from 'react'
import { updateLoggedSet } from '../../db/history'
import { deleteLoggedSetUndoable } from '../../db/undoDelete'
import type { Exercise, LoggedSet, SetType } from '../../db'
import { Button } from '../../components/Button'
import type { UndoAction } from '../../components/UndoToast'
import { cleanRepsLeft, EFFORT_OPTIONS, formatRepsLeft, type RepsLeft } from '../../lib/effort'
import { RECORD_LABEL, type RecordKind } from '../../lib/setRecords'
import { formatSetScore, isTimedLift } from '../../lib/timed'
import { REP_STEP, stepScore } from './setStep'
import { displayWeightIn, type Unit } from '../../lib/units'

const TYPES: readonly [SetType, string][] = [['warmup', 'Warm-up'], ['working', 'Working'], ['drop', 'Drop'], ['failure', 'Failure']]
const typeName = (t: SetType) => TYPES.find(([v]) => v === t)?.[1] ?? t

/** One logged set. Tap Edit for elevated Studio Glass inline editor; deleting asks first. */
export function SetRow({
  set,
  label,
  unit,
  lift,
  record,
  onDeleted,
}: {
  set: LoggedSet
  label: string
  unit: Unit
  /** The lift this set belongs to: timed holds read and edit in seconds. Absent when the lift was deleted. */
  lift?: Pick<Exercise, 'trackingMode' | 'equipment' | 'loadMode'>
  record?: RecordKind
  onDeleted: (action: UndoAction) => void
}) {
  const shown = displayWeightIn(set, unit)
  const timed = isTimedLift(lift)
  const scoreName = timed ? 'Seconds' : 'Reps'
  const scoreMax = REP_STEP[timed ? 'seconds' : 'reps'].max
  const [editing, setEditing] = useState(false)
  const [weight, setWeight] = useState(shown)
  const [reps, setReps] = useState(set.reps)
  const [weightTick, setWeightTick] = useState({ prev: shown, dir: 0, n: 0 })
  if (weightTick.prev !== weight) setWeightTick({ prev: weight, dir: weight > weightTick.prev ? 1 : -1, n: weightTick.n + 1 })
  const [repsTick, setRepsTick] = useState({ prev: set.reps, dir: 0, n: 0 })
  if (repsTick.prev !== reps) setRepsTick({ prev: reps, dir: reps > repsTick.prev ? 1 : -1, n: repsTick.n + 1 })
  const [type, setType] = useState(set.setType)
  const [repsLeft, setRepsLeft] = useState<RepsLeft | null>(() => cleanRepsLeft(set.repsLeft))
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const effortText = set.setType !== 'warmup' ? formatRepsLeft(set.repsLeft) : null
  const weightStep = unit === 'lb' ? 5 : 2.5

  if (!editing) {
    return (
      <li className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-2">
        <span className="min-w-0 t-body">
          <span className="t-num-m">{timed ? formatSetScore(shown, unit, set.reps, true, lift) : `${shown} ${unit} x ${set.reps}`}</span>
          <span className="text-muted"> · {label}{(set.setType === 'drop' || set.setType === 'failure') && ` · ${typeName(set.setType)}`}</span>
          {effortText && (
            <span
              data-testid="log-effort-chip"
              className="effort-badge ml-2 inline-flex h-5 items-center rounded-full px-2 align-middle text-[0.6875rem] font-semibold leading-none whitespace-nowrap"
            >
              {effortText}
            </span>
          )}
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
        <Button
          variant="small"
          className="shrink-0"
          aria-label={`Edit ${label.toLowerCase()}`}
          onClick={() => {
            setWeight(shown)
            setReps(set.reps)
            setWeightTick({ prev: shown, dir: 0, n: 0 })
            setRepsTick({ prev: set.reps, dir: 0, n: 0 })
            setType(set.setType)
            setRepsLeft(cleanRepsLeft(set.repsLeft))
            setConfirming(false)
            setEditing(true)
          }}
        >
          Edit
        </Button>
      </li>
    )
  }

  const save = async () => {
    const nextEffort = type === 'warmup' ? null : repsLeft
    const prevEffort = cleanRepsLeft(set.repsLeft)
    // Untouched weight keeps its exact stored value; only a changed one is re-stored in the display unit.
    await updateLoggedSet(set.id, {
      ...(weight !== shown && { weight: { value: weight, unit } }),
      reps,
      setType: type,
      ...(nextEffort !== prevEffort && { repsLeft: nextEffort }),
    })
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

  const stepWeightBy = (delta: number) => {
    setWeight((prev) => Math.round(Math.min(2000, Math.max(0, prev + delta)) * 100) / 100)
  }

  const typeIndex = TYPES.findIndex(([v]) => v === type)

  return (
    <li className="border-b border-line py-3" aria-label={`Editing ${label.toLowerCase()}`}>
      <div data-testid="set-editor-card" className="set-editor-card rounded-2xl p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="easy-ink text-[0.6875rem] font-bold uppercase tracking-[0.08em]">
            Editing {label}
          </span>
          <span className="text-[0.6875rem] font-medium text-muted tabular-nums">
            {weightStep} {unit} steps
          </span>
        </div>

        {/* Labeled machined WEIGHT & REPS steppers */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2">
          <div>
            <span className="block text-[0.625rem] font-semibold uppercase tracking-[0.06em] text-muted">
              Weight ({unit.toUpperCase()})
            </span>
            <div className="recessed-track mt-1.5 flex items-center justify-between rounded-xl p-1">
              <button
                type="button"
                onClick={() => stepWeightBy(-weightStep)}
                disabled={weight <= 0}
                aria-label={`Decrease weight (${unit})`}
                className="press stepper-cap grid size-11 shrink-0 place-items-center rounded-lg disabled:opacity-35"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M3.5 8H12.5" />
                </svg>
              </button>
              <span
                className="min-w-0 flex-1 overflow-hidden px-1 text-center t-num-m tabular-nums select-none"
                aria-label={`Weight (${unit}): ${weight}`}
              >
                <span key={weightTick.n} className={`block ${weightTick.dir > 0 ? 'tick-up' : weightTick.dir < 0 ? 'tick-down' : ''}`}>
                  {weight}
                </span>
              </span>
              <button
                type="button"
                onClick={() => stepWeightBy(weightStep)}
                disabled={weight >= 2000}
                aria-label={`Increase weight (${unit})`}
                className="press stepper-cap grid size-11 shrink-0 place-items-center rounded-lg disabled:opacity-35"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M8 3.5V12.5M3.5 8H12.5" />
                </svg>
              </button>
            </div>
          </div>

          <div>
            <span className="block text-[0.625rem] font-semibold uppercase tracking-[0.06em] text-muted">
              {scoreName}{timed ? ' (s)' : ''}
            </span>
            <div className="recessed-track mt-1.5 flex items-center justify-between rounded-xl p-1">
              <button
                type="button"
                onClick={() => setReps((r) => stepScore(r, -1, timed))}
                disabled={reps <= 1}
                aria-label={`Decrease ${scoreName.toLowerCase()}`}
                className="press stepper-cap grid size-11 shrink-0 place-items-center rounded-lg disabled:opacity-35"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M3.5 8H12.5" />
                </svg>
              </button>
              <span
                className="min-w-0 flex-1 overflow-hidden px-1 text-center t-num-m tabular-nums select-none"
                aria-label={`${scoreName}: ${reps}`}
              >
                <span key={repsTick.n} className={`block ${repsTick.dir > 0 ? 'tick-up' : repsTick.dir < 0 ? 'tick-down' : ''}`}>
                  {reps}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setReps((r) => stepScore(r, 1, timed))}
                disabled={reps >= scoreMax}
                aria-label={`Increase ${scoreName.toLowerCase()}`}
                className="press stepper-cap grid size-11 shrink-0 place-items-center rounded-lg disabled:opacity-35"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M8 3.5V12.5M3.5 8H12.5" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Recessed set-type segmented track */}
        <div
          role="group"
          aria-label="Set type"
          className="recessed-track relative mt-3 grid grid-cols-4 gap-1 rounded-xl p-1"
        >
          {typeIndex >= 0 && (
            <span
              aria-hidden="true"
              className="seg-thumb track-pill-active pointer-events-none absolute inset-y-1 left-1 rounded-[9px]"
              style={{ '--n': TYPES.length, '--i': typeIndex } as CSSProperties}
            />
          )}
          {TYPES.map(([v, text]) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === type}
              onClick={() => setType(v)}
              className={`press seg-label relative min-h-11 rounded-[9px] px-1 text-[0.75rem] font-semibold whitespace-nowrap ${
                v === type ? 'text-on-ink font-bold' : 'hover-dim text-muted'
              }`}
            >
              {text}
            </button>
          ))}
        </div>

        {/* Matching recessed Reps left machined trough */}
        {type !== 'warmup' && (
          <div className="mt-3 flex items-center justify-between gap-2.5">
            <span className="shrink-0 t-small font-medium text-muted">Reps left</span>
            <div
              role="group"
              aria-label="Reps left"
              className="effort-trough grid max-w-[236px] flex-1 grid-cols-4 gap-[3px] rounded-xl p-[3px]"
            >
              {EFFORT_OPTIONS.map((opt) => {
                const selected = repsLeft === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRepsLeft(selected ? null : opt.value)}
                    className={`press effort-seg min-h-11 rounded-[9px] px-1 t-small tabular-nums ${
                      selected ? 'effort-seg-active font-bold' : 'font-semibold'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Hairline divider + Delete / Cancel / Save button hierarchy */}
        <div className="mt-3.5 border-t border-line/60 pt-3.5">
          {confirming ? (
            <div role="alertdialog" aria-label="Delete set">
              <p className="t-body">Delete this set?</p>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="press glass-pill inline-flex min-h-11 items-center justify-center rounded-full px-3 t-small font-semibold"
                >
                  Keep
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void remove()}
                  className="press btn-destructive-muted inline-flex min-h-11 items-center justify-center rounded-full px-3 t-small font-semibold disabled:opacity-40"
                >
                  Delete set
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-[1fr_1fr_1.35fr] gap-2">
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="press btn-destructive-muted inline-flex min-h-11 items-center justify-center rounded-full px-3 text-[0.8125rem] font-semibold"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="press glass-pill inline-flex min-h-11 items-center justify-center rounded-full px-3 text-[0.8125rem] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                className="press btn-primary inline-flex min-h-11 items-center justify-center rounded-full px-4 text-[0.8125rem] font-bold"
              >
                Save
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  )
}
