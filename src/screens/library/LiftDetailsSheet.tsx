import { useState } from 'react'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { Sheet } from '../../components/Sheet'
import { deleteCustomLift, type Exercise } from '../../db'
import { equipmentName, formatGuidance, muscleName } from './filter'

export interface LiftDetailsSheetProps {
  lift: Exercise | null
  onClose: () => void
  onEdit: (lift: Exercise) => void
  requireLegal: RequireLegal
}

function CustomLiftActions({
  lift,
  onClose,
  onEdit,
  requireLegal,
}: {
  lift: Exercise
  onClose: () => void
  onEdit: (lift: Exercise) => void
  requireLegal: RequireLegal
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const handleDelete = () => {
    if (deleting) return
    const targetId = lift.id
    setDeleteError(null)
    requireLegal(() => {
      void (async () => {
        setDeleting(true)
        try {
          await deleteCustomLift(targetId)
          onClose()
        } catch (err) {
          setDeleteError(err instanceof Error ? err.message : 'Could not delete the lift.')
        } finally {
          setDeleting(false)
        }
      })()
    })
  }

  return (
    <div className="border-t border-line pt-4">
      {deleteError && (
        <p role="alert" className="mb-3 rounded-xl border-[1.5px] border-ink bg-surface-2 px-3.5 py-2.5 t-strong text-ink">
          {deleteError}
        </p>
      )}

      {!confirmDelete ? (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => onEdit(lift)}>
            Edit
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setDeleteError(null)
              setConfirmDelete(true)
            }}
          >
            Delete
          </Button>
        </div>
      ) : (
        <div className="rounded-xl border-[1.5px] border-line-strong bg-canvas p-3.5">
          <p className="t-strong">Delete &ldquo;{lift.name}&rdquo;? This cannot be undone.</p>
          <div className="mt-3 flex flex-col gap-2">
            <Button disabled={deleting} onClick={handleDelete}>
              {deleting ? 'Deleting...' : 'Delete lift'}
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
    </div>
  )
}

/** Bottom sheet with lift muscles, equipment, default guidance, form cues and custom lift actions. */
export function LiftDetailsSheet({ lift, onClose, onEdit, requireLegal }: LiftDetailsSheetProps) {
  return (
    <Sheet open={lift !== null} onClose={onClose} title={lift?.name ?? ''}>
      {lift && (
        <div className="mt-3 flex flex-col gap-4">
          {lift.isCustom && (
            <div>
              <span className="inline-flex items-center rounded-md border border-line-strong px-2 py-0.5 t-small font-semibold text-muted">
                Custom lift
              </span>
            </div>
          )}

          <dl className="flex flex-col gap-2.5 rounded-xl bg-canvas p-3.5">
            <div className="flex flex-col gap-0.5">
              <dt className="t-small text-muted">Primary muscles</dt>
              <dd className="t-strong">{lift.primaryMuscles.map(muscleName).join(', ')}</dd>
            </div>
            <div className="flex flex-col gap-0.5 border-t border-line pt-2.5">
              <dt className="t-small text-muted">Secondary muscles</dt>
              <dd className="t-body">
                {lift.secondaryMuscles.length > 0 ? lift.secondaryMuscles.map(muscleName).join(', ') : 'None'}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 border-t border-line pt-2.5">
              <dt className="t-small text-muted">Equipment</dt>
              <dd className="t-body">
                {lift.requiredEquipment.length > 0 ? lift.requiredEquipment.map(equipmentName).join(', ') : 'No equipment'}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 border-t border-line pt-2.5">
              <dt className="t-small text-muted">Default guidance</dt>
              <dd className="t-body">{formatGuidance(lift)}</dd>
            </div>
          </dl>

          {lift.cues && (
            <div className="flex flex-col gap-3">
              <div>
                <h3 className="t-strong">Setup</h3>
                <p className="mt-0.5 t-body text-muted">{lift.cues.setup}</p>
              </div>
              <div>
                <h3 className="t-strong">Execution</h3>
                <p className="mt-0.5 t-body text-muted">{lift.cues.execution}</p>
              </div>
              <div>
                <h3 className="t-strong">Common mistake</h3>
                <p className="mt-0.5 t-body text-muted">{lift.cues.mistake}</p>
              </div>
            </div>
          )}

          {lift.isCustom && (
            <CustomLiftActions key={lift.id} lift={lift} onClose={onClose} onEdit={onEdit} requireLegal={requireLegal} />
          )}

          <p className="border-t border-line pt-3 t-small text-muted">
            Stop immediately if you feel sharp joint or spine pain.
          </p>
        </div>
      )}
    </Sheet>
  )
}
