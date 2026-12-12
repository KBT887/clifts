import { lazy, Suspense, useId, useMemo, useState } from 'react'
import { BodyMap } from '../../components/BodyMap'
import { Button } from '../../components/Button'
import { CoachFigure } from '../../components/CoachFigure'
import type { RequireLegal } from '../../components/Legal'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import type { UndoAction } from '../../components/UndoToast'
import { FIGURE_PAIR } from '../../data/bodyart'
import { liftCoachingFor } from '../../data/coaching'
import { demoFor } from '../../data/demos'
import type { MuscleId } from '../../data/muscles'
import { getSettings, updateSettings, useLive, type BodyFigure, type CoachChoice, type Exercise, type ProgressionRule } from '../../db'
import { deleteCustomLiftUndoable } from '../../db/undoDelete'
import { PROGRESSION_RULE_OPTIONS, PROGRESSION_RULES, ruleForLift, withLiftRule } from '../../lib/progressionRules'
import { DemoFrame } from './DemoFrame'
import { equipmentName, formatGuidance, muscleName } from './filter'
import { LiftNoteBlock } from './LiftNoteBlock'

const LiftDemo = lazy(() => import('./LiftDemo'))

export interface LiftDetailsSheetProps {
  lift: Exercise | null
  onClose: () => void
  onEdit: (lift: Exercise) => void
  requireLegal: RequireLegal
  /** Saved body figure choice; undefined while settings load. */
  figure: BodyFigure | undefined
  /** Optional coach preference; falls back to stored settings when omitted (e.g. LiftLibrary). */
  coachChoice?: CoachChoice
  showCoach?: boolean
  /** Called with an undo action after deleting a custom lift so the host screen can show UndoToast. */
  onDeleted?: (action: UndoAction) => void
}

function ProgressionRuleBlock({
  exerciseId,
  requireLegal,
}: {
  exerciseId: string
  requireLegal: RequireLegal
}) {
  const headingId = useId()
  const rules = useLive(() => getSettings().then((s) => s.progressionRules ?? {}, () => ({})), [])
  if (rules === undefined) return null
  const current = ruleForLift(rules, exerciseId)
  const meta = PROGRESSION_RULES.find((r) => r.value === current) ?? PROGRESSION_RULES[0]

  const onChange = (nextRule: ProgressionRule) => {
    if (nextRule === current) return
    requireLegal(() => {
      void (async () => {
        const fresh = await getSettings()
        await updateSettings({
          progressionRules: withLiftRule(fresh.progressionRules, exerciseId, nextRule),
        })
      })()
    })
  }

  return (
    <section className="rounded-xl border border-line bg-canvas p-3.5" aria-labelledby={headingId}>
      <h3 id={headingId} className="t-title">
        Progression rule
      </h3>
      <Segmented
        label="Progression rule"
        hideLabel
        value={current}
        options={PROGRESSION_RULE_OPTIONS}
        onChange={onChange}
        className="mt-2.5 [&_button]:px-1.5 [&_button]:text-[13.5px] [&_button]:leading-tight min-[420px]:[&_button]:text-[15px]"
        track="bg-surface"
      />
      <p data-testid="progression-rule-description" className="mt-2.5 t-small text-muted">
        {meta.description}
      </p>
    </section>
  )
}

function CustomLiftActions({
  lift,
  onClose,
  onEdit,
  requireLegal,
  onDeleted,
}: {
  lift: Exercise
  onClose: () => void
  onEdit: (lift: Exercise) => void
  requireLegal: RequireLegal
  onDeleted?: (action: UndoAction) => void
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
          const undone = await deleteCustomLiftUndoable(targetId)
          if (undone) onDeleted?.({ label: 'Lift deleted.', undo: undone.undo })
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
          <p className="t-strong">
            Delete &ldquo;{lift.name}&rdquo;?{!onDeleted && ' This cannot be undone.'}
          </p>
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
export function LiftDetailsSheet({ lift, onClose, onEdit, requireLegal, figure, coachChoice, showCoach, onDeleted }: LiftDetailsSheetProps) {
  const [frontFigure, backFigure] = figure ? FIGURE_PAIR[figure] : []
  const storedCoach = useLive(
    () =>
      coachChoice !== undefined && showCoach !== undefined
        ? Promise.resolve({ coachChoice, showCoach })
        : getSettings().then(
            (s) => ({ coachChoice: s.coachChoice ?? ('both' as const), showCoach: s.showCoach !== false }),
            () => ({ coachChoice: 'both' as const, showCoach: true }),
          ),
    [coachChoice, showCoach],
  )
  const resolvedChoice = coachChoice ?? storedCoach?.coachChoice ?? 'both'
  const resolvedShowCoach = showCoach ?? storedCoach?.showCoach ?? true
  const levels = useMemo(() => {
    const m: Partial<Record<MuscleId, number>> = {}
    for (const id of lift?.secondaryMuscles ?? []) m[id] = 0.45
    for (const id of lift?.primaryMuscles ?? []) m[id] = 1
    return m
  }, [lift])
  const demo = lift && !lift.isCustom ? demoFor(lift.id) : undefined
  const coaching = lift ? liftCoachingFor(lift) : undefined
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

          {demo && (
            <Suspense fallback={<DemoFrame src={demo} />}>
              <LiftDemo key={lift.id} src={demo} />
            </Suspense>
          )}

          <dl className="flex flex-col gap-2.5 rounded-xl bg-canvas p-3.5">
            <div className="flex gap-3.5">
              <div className="flex shrink-0 gap-1" aria-hidden="true">
                <BodyMap figure={frontFigure} view="front" levels={levels} className="h-[132px] w-[66px]" />
                <BodyMap figure={backFigure} view="back" levels={levels} className="h-[132px] w-[66px]" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                <div className="flex flex-col gap-0.5">
                  <dt className="t-small text-muted">Primary muscles</dt>
                  <dd className="t-strong">{lift.primaryMuscles.map(muscleName).join(', ')}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="t-small text-muted">Secondary muscles</dt>
                  <dd className="t-body">
                    {lift.secondaryMuscles.length > 0 ? lift.secondaryMuscles.map(muscleName).join(', ') : 'None'}
                  </dd>
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1 border-t border-line pt-2.5">
              <dt className="t-small text-muted">Equipment</dt>
              <dd className="t-body">
                {lift.requiredEquipment.length > 0 ? (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {lift.requiredEquipment.map((id) => (
                      <li key={id} className="flex items-center gap-2">
                        <EquipmentIcon id={id} size={30} />
                        {equipmentName(id)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  'No equipment'
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 border-t border-line pt-2.5">
              <dt className="t-small text-muted">Default guidance</dt>
              <dd className="t-body">{formatGuidance(lift)}</dd>
            </div>
          </dl>

          {lift.cues && (
            <div className="flex items-start gap-3.5">
              {resolvedShowCoach && (
                <CoachFigure choice={resolvedChoice} pose="form" testId="cues-coach" className="h-[124px] w-[86px]" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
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
            </div>
          )}

          <ProgressionRuleBlock key={`rule-${lift.id}`} exerciseId={lift.id} requireLegal={requireLegal} />

          <LiftNoteBlock key={lift.id} exerciseId={lift.id} />

          {coaching && (
            <section className="rounded-xl border border-line bg-canvas p-3.5" aria-labelledby="researched-coaching-title">
              <h3 id="researched-coaching-title" className="t-title">Make it work for you</h3>
              <h4 className="mt-2.5 t-strong">Refine your reps</h4>
              <p className="mt-0.5 t-body text-muted">{coaching.refine}</p>
              <h4 className="mt-2.5 t-strong">Easier or more comfortable</h4>
              <p className="mt-0.5 t-body text-muted">{coaching.adapt}</p>
            </section>
          )}

          {lift.isCustom && (
            <CustomLiftActions key={lift.id} lift={lift} onClose={onClose} onEdit={onEdit} requireLegal={requireLegal} onDeleted={onDeleted} />
          )}

          <p className="border-t border-line pt-3 t-small text-muted">
            Stop immediately if you feel sharp joint or spine pain.
          </p>
        </div>
      )}
    </Sheet>
  )
}
