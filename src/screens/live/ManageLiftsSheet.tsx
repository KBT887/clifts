import { useState } from 'react'
import { Button } from '../../components/Button'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import { Sheet } from '../../components/Sheet'
import type { DraftSet, Exercise, SessionSlot } from '../../db'
import { primaryEquipmentId } from '../../lib/liftEquipment'
import { formatTargetRange, isTimedLift } from '../../lib/timed'

export interface ManageLiftsSheetProps {
  open: boolean
  onClose: () => void
  slots: readonly SessionSlot[]
  draftSets: readonly DraftSet[]
  liftById: ReadonlyMap<string, Exercise>
  supersetLabelBySlot: ReadonlyMap<number, string>
  busy: boolean
  onMove: (fromIndex: number, toIndex: number) => void
  onRemove: (slotIndex: number) => void
  onAddLift: () => void
}

/** Mid-workout lift manager: reorder lifts, remove lifts (with 1-line confirm if sets are logged), or append a lift. */
export function ManageLiftsSheet({
  open,
  onClose,
  slots,
  draftSets,
  liftById,
  supersetLabelBySlot,
  busy,
  onMove,
  onRemove,
  onAddLift,
}: ManageLiftsSheetProps) {
  const [confirmSlotIndex, setConfirmSlotIndex] = useState<number | null>(null)
  const ordered = [...slots].sort((a, b) => a.slotIndex - b.slotIndex)

  const handleClose = () => {
    setConfirmSlotIndex(null)
    onClose()
  }

  return (
    <Sheet open={open} onClose={handleClose} title="Edit lifts">
      {ordered.length === 0 ? (
        <p className="mt-3 t-body text-muted">No lifts in this workout yet.</p>
      ) : (
        <ol className="mt-2 divide-y divide-line border-t border-line" aria-label="Workout lifts">
          {ordered.map((sl, index) => {
            const ex = liftById.get(sl.exerciseId)
            const name = ex?.name ?? sl.exerciseId
            const equipId = ex ? primaryEquipmentId(ex) : null
            const ssLabel = supersetLabelBySlot.get(sl.slotIndex)
            const slotSets = draftSets.filter((s) => s.slotIndex === sl.slotIndex)
            const completedCount = slotSets.filter((s) => s.completed).length
            const totalCount = slotSets.length
            const repsText = formatTargetRange(sl.repMin, sl.repMax, isTimedLift(ex))
            const meta =
              completedCount > 0
                ? `${completedCount} of ${totalCount} ${totalCount === 1 ? 'set' : 'sets'} logged`
                : `${sl.targetSets} × ${repsText}`
            const askingConfirm = confirmSlotIndex === sl.slotIndex && completedCount > 0

            return (
              <li key={sl.slotIndex} aria-label={name} className="py-1.5">
                <div className="flex items-center gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {ssLabel ? (
                      <span
                        data-testid="manage-superset-badge"
                        className="inline-flex h-5 shrink-0 items-center rounded-md bg-ink px-1.5 text-[11px] font-extrabold leading-none text-on-ink"
                      >
                        {ssLabel}
                      </span>
                    ) : (
                      <span className="w-5 shrink-0 text-center t-small text-muted tabular-nums">{index + 1}</span>
                    )}
                    {equipId && (
                      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center">
                        <EquipmentIcon id={equipId} size={26} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="t-strong leading-[20px]">{name}</p>
                      <p className="mt-0.5 truncate t-small text-muted tabular-nums">{meta}</p>
                    </div>
                  </div>
                  <div className="-mr-1.5 flex shrink-0 items-center">
                    <button
                      type="button"
                      disabled={busy || index === 0}
                      aria-label={`Move ${name} up`}
                      onClick={() => {
                        setConfirmSlotIndex(null)
                        onMove(index, index - 1)
                      }}
                      className="press hover-surface grid size-12 place-items-center rounded-xl disabled:opacity-30"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 14V4M4.5 8.5L9 4L13.5 8.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      disabled={busy || index === ordered.length - 1}
                      aria-label={`Move ${name} down`}
                      onClick={() => {
                        setConfirmSlotIndex(null)
                        onMove(index, index + 1)
                      }}
                      className="press hover-surface grid size-12 place-items-center rounded-xl disabled:opacity-30"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 4V14M4.5 9.5L9 14L13.5 9.5" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${name}`}
                      onClick={() => {
                        if (completedCount > 0) {
                          setConfirmSlotIndex(askingConfirm ? null : sl.slotIndex)
                        } else {
                          setConfirmSlotIndex(null)
                          onRemove(sl.slotIndex)
                        }
                      }}
                      className="press hover-surface grid size-12 place-items-center rounded-xl text-muted disabled:opacity-30"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M4.5 4.5L13.5 13.5M13.5 4.5L4.5 13.5" />
                      </svg>
                    </button>
                  </div>
                </div>

                {askingConfirm && (
                  <div
                    role="region"
                    aria-label={`Confirm remove ${name}`}
                    className="mt-1.5 mb-1 flex items-center justify-between gap-2 rounded-xl border border-line-strong bg-canvas px-3 py-1"
                  >
                    <p className="min-w-0 t-small">
                      Remove {completedCount} logged {completedCount === 1 ? 'set' : 'sets'}?
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmSlotIndex(null)
                          onRemove(sl.slotIndex)
                        }}
                        className="press hover-surface min-h-12 rounded-xl border border-line-strong bg-surface px-3 t-small font-semibold text-ink disabled:opacity-40"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmSlotIndex(null)}
                        className="press hover-surface min-h-12 rounded-xl px-2.5 t-small font-semibold text-muted"
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}

      <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] mt-4 border-t border-line bg-surface px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
        <Button
          disabled={busy}
          onClick={() => {
            setConfirmSlotIndex(null)
            onAddLift()
          }}
        >
          Add a lift
        </Button>
      </div>
    </Sheet>
  )
}
