import { lazy, Suspense, useId, useMemo, useState } from 'react'
import '../../styles/v32-progress.css'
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
import { demoDisclosureText, demoFor, hasFormGuide } from '../../data/demos'
import { useFormGuide, type FormGuideSelection } from '../../data/formGuides'
import type { MuscleId } from '../../data/muscles'
import { getSettings, updateSettings, useLive, type BodyFigure, type CoachChoice, type CoachStyle, type Exercise, type ProgressionRule } from '../../db'
import { deleteCustomLiftUndoable } from '../../db/undoDelete'
import { COACH_NAMES, coachAssetFor, coachLiftBriefing, coachStyleLabel, nextCoachStyle, resolveCoachStyle } from '../../lib/coach'
import { PROGRESSION_RULE_OPTIONS, PROGRESSION_RULES, ruleForLift, withLiftRule } from '../../lib/progressionRules'
import { DemoFrame } from './DemoFrame'
import { equipmentName, formatGuidance, muscleName } from './filter'
import { LiftNoteBlock } from './LiftNoteBlock'
import { SafeFormGuideSheet } from './SafeFormGuideSheet'
import { cleanBodyFigure } from '../../lib/bodyFigure'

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
    <section className="v32-block" aria-labelledby={headingId}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="t-title">
          Progression rule
        </h3>
        <span className="v32p-meta text-right">{meta.label}</span>
      </div>
      <Segmented
        label="Progression rule"
        hideLabel
        value={current}
        options={PROGRESSION_RULE_OPTIONS}
        onChange={onChange}
        className="mt-3 [&_button]:px-1.5 [&_button]:text-[13.5px] [&_button]:leading-tight min-[420px]:[&_button]:text-[15px]"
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
        <div className="v32-block rounded-xl border-[1.5px] border-line-strong p-3.5">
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
  onDeleted,
}: LiftDetailsSheetProps) {
  const [frontFigure, backFigure] = figure ? FIGURE_PAIR[cleanBodyFigure(figure)] : []
  const cuesId = useId()
  const [guideOpenState, setGuideOpenState] = useState<{ liftId: string; sel: FormGuideSelection } | null>(null)
  const guideOpen = Boolean(lift && guideOpenState?.liftId === lift.id)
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
  const showFormGuide = Boolean(lift && !lift.isCustom && hasFormGuide(lift.id))
  const formGuide = useFormGuide(lift?.id, showFormGuide)
  const coaching = lift ? liftCoachingFor(lift) : undefined
  const cuesAsset = useMemo(() => coachAssetFor(resolvedChoice, 'form'), [resolvedChoice])
  const briefing = useMemo(
    () => (lift && resolvedShowCoach ? coachLiftBriefing(lift, cuesAsset.sex, resolvedStyle) : null),
    [lift, resolvedShowCoach, cuesAsset.sex, resolvedStyle],
  )
  return (
    <>
    <Sheet open={lift !== null} onClose={onClose} title={lift?.name ?? ''}>
      {lift && (
        <div className="v32-details mt-3 flex flex-col gap-4">
          <p className="t-body text-muted" data-testid="lift-muscle-line">{lift.primaryMuscles.map(muscleName).join(' / ')}</p>
          {lift.isCustom && (
            <div>
              <span className="v32-chip">
                Custom lift
              </span>
            </div>
          )}

          {demo && (
            <Suspense
              fallback={
                <div>
                  <DemoFrame src={demo} frameClassName={demo.coach === 'anatomy' ? 'fg-demo-hero' : ''} />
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
                active={lift !== null && !guideOpen}
                cacheFirst
                forceWarm
                frameClassName={demo.coach === 'anatomy' ? 'fg-demo-hero' : ''}
                overlay={
                  showFormGuide ? (
                    <button
                      type="button"
                      data-testid="open-form-guide-btn"
                      onClick={() => setGuideOpenState({ liftId: lift.id, sel: 'overview' })}
                      aria-label={`Open full-screen 3D Form Guide for ${lift.name}`}
                      className="press fg-stage-expand"
                    >
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9" />
                      </svg>
                      <span>Full screen · 360°</span>
                    </button>
                  ) : undefined
                }
              />
            </Suspense>
          )}

          {formGuide && (
            <div className="fg-sheet-strip" data-no-edge-swipe role="group" aria-label="3D form checkpoints">
              {formGuide.checkpoints.map((cp) => (
                <button
                  key={cp.id}
                  type="button"
                  data-testid={`sheet-cp-${cp.id}`}
                  onClick={() => setGuideOpenState({ liftId: lift.id, sel: cp.id })}
                  className="press fg-sheet-tile"
                >
                  <span className="fg-sheet-thumb">
                    <img src={cp.correctImage} alt="" decoding="async" draggable={false} />
                    <span className="fg-thumb-dot fg-thumb-dot-ok" aria-hidden="true" />
                  </span>
                  <span className="fg-sheet-label">{cp.label}</span>
                </button>
              ))}
            </div>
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
                <div className="v32-block flex flex-col gap-3" data-testid="lift-plain-cues">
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

          <p className="t-small text-muted v32-stop">Stop immediately if you feel sharp joint or spine pain.</p>

          <ProgressionRuleBlock key={`rule-${lift.id}`} exerciseId={lift.id} requireLegal={requireLegal} />

          <LiftNoteBlock key={`note-${lift.id}`} exerciseId={lift.id} />

          <dl className="v32-block flex flex-col gap-2.5">
            <div className="flex gap-3.5">
              <div className="flex shrink-0 gap-1" aria-hidden="true">
                <BodyMap figure={frontFigure} view="front" levels={levels} className="h-[132px] w-[66px]" />
                <BodyMap figure={backFigure} view="back" levels={levels} className="h-[132px] w-[66px]" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                <div className="flex flex-col gap-0.5">
                  <dt className="v32p-meta">Primary muscles</dt>
                  <dd className="t-strong">{lift.primaryMuscles.map(muscleName).join(', ')}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="v32p-meta">Secondary muscles</dt>
                  <dd className="t-body">
                    {lift.secondaryMuscles.length > 0 ? lift.secondaryMuscles.map(muscleName).join(', ') : 'None'}
                  </dd>
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1 border-t border-line pt-2.5">
              <dt className="v32p-meta">Equipment</dt>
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
              <dt className="v32p-meta">Default guidance</dt>
              <dd className="t-body">{formatGuidance(lift)}</dd>
            </div>
          </dl>

          {coaching && (
            <section className="v32-block" aria-labelledby="researched-coaching-title">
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
      {/* A sibling of the Lift Details <Sheet>, not a child: inside its <dialog>, the guide's swipes and close
          events would bubble into the sheet's drag and edge-swipe dismiss. */}
      {lift && showFormGuide && guideOpen && (
        <SafeFormGuideSheet
          open={guideOpen}
          onClose={() => setGuideOpenState(null)}
          liftId={lift.id}
          liftName={lift.name}
          lift={lift}
          figure={figure}
          initialCheckpoint={guideOpenState?.sel ?? 'overview'}
          coachChoice={resolvedChoice}
          coachStyle={resolvedStyle}
          showCoach={resolvedShowCoach}
          onChangeCoachStyle={handleCycleStyle}
        />
      )}
    </>
  )
}
