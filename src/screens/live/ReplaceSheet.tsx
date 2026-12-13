import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import { Sheet } from '../../components/Sheet'
import { availableEquipment, canDo } from '../../data/equipment'
import type { Exercise, GymProfile } from '../../db'
import { primaryEquipmentId } from '../../lib/liftEquipment'
import { rankSimilar } from '../../lib/similarLifts'
import { useHiddenSwaps } from './hiddenSwaps'
import { equipmentKindLabel, muscleName } from '../library/filter'

export interface ReplaceSheetProps {
  open: boolean
  onClose: () => void
  currentExercise: Exercise | undefined
  allLifts: readonly Exercise[]
  gym: GymProfile | undefined
  canPersistRoutine: boolean
  onConfirm: (exerciseId: string, persistToRoutine: boolean) => void
}

/**
 * 1-tap mid-session lift swap matching the same primaryMuscles[0] and active Gym Profile equipment.
 * Deviation tap budget (spec §11.4): Replace (1) -> pick lift (2) -> Just today / Update routine (3).
 */
export function ReplaceSheet({
  open,
  onClose,
  currentExercise,
  allLifts,
  gym,
  canPersistRoutine,
  onConfirm,
}: ReplaceSheetProps) {
  const [picked, setPicked] = useState<Exercise | null>(null)
  const [showAll, setShowAll] = useState(false)

  const primary = currentExercise?.primaryMuscles[0]
  const avail = useMemo(() => (gym ? availableEquipment(gym.equipmentIds) : null), [gym])

  const { hidden, hide, unhide } = useHiddenSwaps(open)
  const [hiddenOpen, setHiddenOpen] = useState(false)
  const focusId = useRef<string | null>(null)
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())
  const hiddenBtnRef = useRef<HTMLButtonElement>(null)

  const ranked = useMemo(() => {
    const pool = allLifts.filter((l) => {
      if (currentExercise && l.id === currentExercise.id) return false
      if (avail && !canDo(l, avail)) return false
      if (!showAll && primary && l.primaryMuscles[0] !== primary) return false
      return true
    })
    return rankSimilar(currentExercise, pool)
  }, [allLifts, currentExercise, avail, primary, showAll])

  const candidates = useMemo(() => ranked.filter((r) => !hidden.includes(r.lift.id)), [ranked, hidden])
  const hiddenLifts = useMemo(() => ranked.filter((r) => hidden.includes(r.lift.id)).map((r) => r.lift), [ranked, hidden])
  const hasClosest = candidates.length > 1 && candidates[0]!.score > candidates[1]!.score

  // After a hide the row is gone: move focus to the next row (or the one before it) so it never jumps to the top.
  useEffect(() => {
    if (focusId.current === null) return
    const el = rowRefs.current.get(focusId.current) ?? hiddenBtnRef.current
    focusId.current = null
    el?.focus()
  }, [candidates])

  const hideLift = (id: string) => {
    const i = candidates.findIndex((r) => r.lift.id === id)
    focusId.current = (candidates[i + 1] ?? candidates[i - 1])?.lift.id ?? ''
    hide(id)
  }

  const handleClose = () => {
    setPicked(null)
    setShowAll(false)
    setHiddenOpen(false)
    onClose()
  }

  return (
    <Sheet open={open} onClose={handleClose} title={picked ? `Swap to ${picked.name}` : 'Replace lift'}>
      {picked ? (
        <div className="mt-3 flex flex-col gap-2.5">
          <p className="t-body text-muted">
            Swap {currentExercise?.name ?? 'this lift'} for {picked.name} just for today, or update your saved routine too?
          </p>
          <Button
            onClick={() => {
              const id = picked.id
              handleClose()
              onConfirm(id, false)
            }}
          >
            Just today
          </Button>
          {canPersistRoutine && (
            <Button
              variant="secondary"
              onClick={() => {
                const id = picked.id
                handleClose()
                onConfirm(id, true)
              }}
            >
              Update routine too
            </Button>
          )}
          <Button variant="quiet" onClick={() => setPicked(null)}>
            Pick another lift
          </Button>
        </div>
      ) : (
        <div className="mt-2">
          <div className="flex items-center justify-between gap-2 pb-2">
            <p className="t-small text-muted">
              {showAll
                ? `All lifts ${gym?.name ?? 'this gym'} can do`
                : primary
                  ? `${muscleName(primary)} lifts ${gym?.name ?? 'this gym'} can do`
                  : 'Available lifts'}
            </p>
            {primary && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="press hover-dim -mr-2 min-h-12 shrink-0 px-2 t-small font-semibold text-ink"
              >
                {showAll ? `${muscleName(primary)} only` : 'Show all'}
              </button>
            )}
          </div>

          {candidates.length === 0 ? (
            <p className="py-4 t-body text-muted">No matching alternatives available in this gym.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {candidates.map(({ lift }, i) => {
                const equipId = primaryEquipmentId(lift)
                return (
                  <li key={lift.id} className="-mx-2 flex items-center">
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) rowRefs.current.set(lift.id, el)
                        else rowRefs.current.delete(lift.id)
                      }}
                      onClick={() => setPicked(lift)}
                      className="press hover-surface flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left"
                    >
                      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center">
                        {equipId ? (
                          <EquipmentIcon id={equipId} size={30} />
                        ) : (
                          <span className="h-[2px] w-3 rounded-full bg-line-strong" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate t-strong">{lift.name}</span>
                        <span className="block t-small text-muted">
                          {i === 0 && hasClosest && <span className="font-semibold text-ink">Closest match · </span>}
                          {lift.primaryMuscles[0] ? `${muscleName(lift.primaryMuscles[0])} · ` : ''}
                          {equipmentKindLabel(lift.equipment)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => hideLift(lift.id)}
                      aria-label={`Hide ${lift.name} from swaps`}
                      className="press hover-dim grid min-h-12 min-w-12 shrink-0 place-items-center px-2 t-small text-muted"
                    >
                      Hide
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {hiddenLifts.length > 0 && (
            <div className="mt-2 border-t border-line">
              <button
                ref={hiddenBtnRef}
                type="button"
                aria-expanded={hiddenOpen}
                onClick={() => setHiddenOpen((v) => !v)}
                className="press hover-dim -mx-2 flex min-h-12 w-[calc(100%+16px)] items-center justify-between px-2 t-small font-semibold text-muted"
              >
                Hidden from swaps ({hiddenLifts.length})
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform motion-reduce:transition-none duration-200 ease-[var(--ease-out)] ${hiddenOpen ? 'rotate-180' : ''}`}>
                  <path d="M4 6l4 4 4-4" />
                </svg>
              </button>
              {hiddenOpen && (
                <ul className="divide-y divide-line">
                  {hiddenLifts.map((lift) => (
                    <li key={lift.id} className="-mx-2 flex items-center px-2">
                      <span className="min-w-0 flex-1 truncate py-2 t-body text-muted">{lift.name}</span>
                      <button
                        type="button"
                        onClick={() => unhide(lift.id)}
                        aria-label={`Show ${lift.name} again in swaps`}
                        className="press hover-dim -mr-2 grid min-h-12 shrink-0 place-items-center px-2 t-small font-semibold text-ink"
                      >
                        Show again
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}
