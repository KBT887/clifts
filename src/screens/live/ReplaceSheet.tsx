import { useMemo, useState } from 'react'
import { Button } from '../../components/Button'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import { Sheet } from '../../components/Sheet'
import { availableEquipment, canDo } from '../../data/equipment'
import type { Exercise, GymProfile } from '../../db'
import { primaryEquipmentId } from '../../lib/liftEquipment'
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

  const candidates = useMemo(() => {
    return allLifts
      .filter((l) => {
        if (currentExercise && l.id === currentExercise.id) return false
        if (avail && !canDo(l, avail)) return false
        if (!showAll && primary && l.primaryMuscles[0] !== primary) return false
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [allLifts, currentExercise, avail, primary, showAll])

  const handleClose = () => {
    setPicked(null)
    setShowAll(false)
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
              {candidates.map((lift) => {
                const equipId = primaryEquipmentId(lift)
                return (
                  <li key={lift.id}>
                    <button
                      type="button"
                      onClick={() => setPicked(lift)}
                      className="press hover-surface -mx-2 flex min-h-14 w-[calc(100%+16px)] items-center gap-3 rounded-xl px-2 py-2 text-left"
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
                          {lift.primaryMuscles[0] ? `${muscleName(lift.primaryMuscles[0])} · ` : ''}
                          {equipmentKindLabel(lift.equipment)}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </Sheet>
  )
}
