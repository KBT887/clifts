import { lazy, Suspense, useId, useMemo, useState } from 'react'
import { BodyMap } from '../../components/BodyMap'
import { Button } from '../../components/Button'
import { CoachAvatar } from '../../components/CoachAvatar'
import { CoachVoiceCard } from '../../components/CoachVoiceCard'
import type { RequireLegal } from '../../components/Legal'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import type { UndoAction } from '../../components/UndoToast'
import { FIGURE_PAIR } from '../../data/bodyart'
import { liftCoachingFor } from '../../data/coaching'
import { demoDisclosureText, demoFor } from '../../data/demos'
import type { MuscleId } from '../../data/muscles'
import { getSettings, updateSettings, useLive, type BodyFigure, type CoachChoice, type CoachStyle, type Exercise, type ProgressionRule } from '../../db'
import { deleteCustomLiftUndoable } from '../../db/undoDelete'
import { COACH_NAMES, coachAssetFor, coachLiftBriefing, coachStyleLabel, nextCoachStyle, resolveCoachStyle } from '../../lib/coach'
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
  coachStyle?: CoachStyle
  showCoach?: boolean
  onChangeCoachStyle?: (style: CoachStyle) => void
  /** Called when the user asks Theo or Tess about this lift (opens on-device AskCoachSheet). */
  onAskCoach?: (exerciseId: string) => void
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
export function LiftDetailsSheet({
  lift,
  onClose,
  onEdit,
  requireLegal,
  figure,
  coachChoice,
  coachStyle,
  showCoach,
  onChangeCoachStyle,
  onAskCoach,
  onDeleted,
}: LiftDetailsSheetProps) {
  const [frontFigure, backFigure] = figure ? FIGURE_PAIR[figure] : []
  const cuesId = useId()
  const storedCoach = useLive(
    () =>
      coachChoice !== undefined && showCoach !== undefined && coachStyle !== undefined
        ? Promise.resolve({ coachChoice, coachStyle, showCoach })
        : getSettings().then(
            (s) => ({
              coachChoice: s.coachChoice ?? ('both' as const),
              coachStyle: resolveCoachStyle(s),
              showCoach: s.showCoach !== false,
            }),
            () => ({ coachChoice: 'both' as const, coachStyle: 'explain' as const, showCoach: true }),
          ),
    [coachChoice, coachStyle, showCoach],
  )
  const resolvedChoice = coachChoice ?? storedCoach?.coachChoice ?? 'both'
  const resolvedStyle = coachStyle ?? storedCoach?.coachStyle ?? 'explain'
  const resolvedShowCoach = showCoach ?? storedCoach?.showCoach ?? true
  const handleCycleStyle = () => {
    const next = nextCoachStyle(resolvedStyle)
    if (onChangeCoachStyle) {
      onChangeCoachStyle(next)
    } else {
      void updateSettings({ coachStyle: next })
    }
  }
  const levels = useMemo(() => {
    const m: Partial<Record<MuscleId, number>> = {}
    for (const id of lift?.secondaryMuscles ?? []) m[id] = 0.45
    for (const id of lift?.primaryMuscles ?? []) m[id] = 1
    return m
  }, [lift])
  const demo = lift && !lift.isCustom ? demoFor(lift.id) : undefined
  const coaching = lift ? liftCoachingFor(lift) : undefined
  const cuesAsset = useMemo(() => coachAssetFor(resolvedChoice, 'form'), [resolvedChoice])
  const briefing = useMemo(
    () => (lift && resolvedShowCoach ? coachLiftBriefing(lift, cuesAsset.sex, resolvedStyle) : null),
    [lift, resolvedShowCoach, cuesAsset.sex, resolvedStyle],
  )
  return (
    <Sheet open={lift !== null} onClose={onClose} title={lift?.name ?? ''}>
      {lift && (
        <div className="mt-3 flex flex-col gap-3.5">
          {lift.isCustom && (
            <div>
              <span className="inline-flex items-center rounded-md border border-line-strong px-2 py-0.5 t-small font-semibold text-muted">
                Custom lift
              </span>
            </div>
          )}

          {demo && (
            <Suspense
              fallback={
                <div>
                  <DemoFrame src={demo} />
                  <p data-testid="demo-disclosure" className="mt-1.5 t-small text-muted">
                    {demoDisclosureText(demo.coach)}
                  </p>
                </div>
              }
            >
              <LiftDemo
                key={lift.id}
                src={demo}
                liftName={lift.name}
                describedById={lift.cues ? cuesId : undefined}
                active={lift !== null}
                cacheFirst
                forceWarm
              />
            </Suspense>
          )}

          {lift.cues && (
            <div id={cuesId}>
              {resolvedShowCoach && briefing ? (
                <CoachVoiceCard
                  surface="sheet"
                  testId="lift-voice-card"
                  avatar={<CoachAvatar asset={cuesAsset} size={44} testId="cues-coach" />}
                  speaker={COACH_NAMES[cuesAsset.sex]}
                  subtitle="Form cues"
                  styleLabel={coachStyleLabel(resolvedStyle)}
                  styleAriaLabel={`Coaching style: ${coachStyleLabel(resolvedStyle)}. Tap to switch`}
                  onStyleClick={handleCycleStyle}
                  lead={briefing.lead}
                  leadKey={`${cuesAsset.sex}-${resolvedStyle}`}
                  leadTestId="lift-voice-lead"
                  beats={briefing.beats}
                />
              ) : (
                <div className="flex flex-col gap-3 rounded-xl border border-line bg-canvas p-3.5" data-testid="lift-plain-cues">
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
            </div>
          )}

          <p className="t-small text-muted">Stop immediately if you feel sharp joint or spine pain.</p>

          {resolvedShowCoach && onAskCoach && (
            <Button
              variant="secondary"
              data-testid="lift-details-ask-coach"
              onClick={() => onAskCoach(lift.id)}
            >
              Ask {COACH_NAMES[cuesAsset.sex]} about this lift
            </Button>
          )}

          <ProgressionRuleBlock key={`rule-${lift.id}`} exerciseId={lift.id} requireLegal={requireLegal} />

          <LiftNoteBlock key={lift.id} exerciseId={lift.id} />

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
        </div>
      )}
    </Sheet>
  )
}
