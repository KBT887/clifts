import { CoachAvatar } from '../../components/CoachAvatar'
import { CoachVoiceCard } from '../../components/CoachVoiceCard'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import { COACHING_GUIDES } from '../../data/coaching'
import { formatTargetMuscles, muscleName } from '../../data/muscles'
import type { CoachChoice, CoachStyle, Exercise } from '../../db'
import { COACH_NAMES, coachAssetFor, coachStyleLabel } from '../../lib/coach'
import { primaryEquipmentId } from '../../lib/liftEquipment'
import { TUNING_OPTIONS, type DaysPerWeek, type MatchedPlan, type ScheduleTuning, type TuningKey } from '../../lib/matcher'
import { DAY_NAMES } from '../../lib/week'
import { formatScheme, formatSwap, liftById as builtIn, type GoalIntent } from './steps'

export interface PlanPreviewProps {
  plan: MatchedPlan | null
  variations?: ReadonlyMap<string, Exercise>
  daysPerWeek: DaysPerWeek
  gymName: string
  tuning: ScheduleTuning
  onToggleTuning: (key: TuningKey) => void
  firstName?: string
  goalIntent?: GoalIntent | null
  coachChoice?: CoachChoice
  coachStyle?: CoachStyle
  showCoach?: boolean
  allowSpacingReorder?: boolean
  onToggleSpacingReorder?: () => void
}

const VISIBLE_TUNING_OPTIONS = TUNING_OPTIONS.filter((opt) => opt.id !== 'beginner')

const SHORT_TUNING_LABELS: Partial<Record<TuningKey, string>> = {
  shortSessions: '40 min or less',
  backToBackOrShifting: 'Back-to-back days',
  busyStretch: 'Busy stretch',
}

export function PlanPreview({
  plan,
  variations,
  daysPerWeek,
  gymName,
  tuning,
  onToggleTuning,
  firstName,
  goalIntent = null,
  coachChoice = 'both',
  coachStyle = 'explain',
  showCoach = true,
  allowSpacingReorder = true,
  onToggleSpacingReorder,
}: PlanPreviewProps) {
  if (!plan) {
    return (
      <div className="pt-4">
        <h3 className="t-num-l">Could not build plan</h3>
        <p role="alert" className="mt-3 t-body text-muted">
          The plan could not be built. Try again.
        </p>
      </div>
    )
  }

  const fineTune = plan.advice.fineTune
  const liftById = (id: string) => variations?.get(id) ?? builtIn(id)
  const visibleTuning = fineTune
    ? VISIBLE_TUNING_OPTIONS.filter((opt) => opt.id !== 'backToBackOrShifting')
    : VISIBLE_TUNING_OPTIONS
  const activeHints = visibleTuning.filter((opt) => Boolean(tuning[opt.id]))
  const [firstNote, ...moreNotes] = plan.advice.notes
  const previewAsset = coachAssetFor(coachChoice, 'ready')

  return (
    <div className="pt-2">
      <h3 className="t-num-l">{firstName ? `${firstName}, here's your plan.` : plan.templateName}</h3>
      <p className="mt-1.5 t-small text-muted">
        {daysPerWeek} days{firstName ? <> &middot; <span>{plan.templateName}</span></> : null}
        {gymName ? <> &middot; {gymName}</> : null} &middot; {plan.advice.sessionMinutes}
      </p>

      {showCoach ? (
        <CoachVoiceCard
          surface="canvas"
          className="mt-4"
          testId="plan-why-briefing"
          ariaLabelledBy="onboarding-why-title"
          headingId="onboarding-why-title"
          avatar={<CoachAvatar asset={previewAsset} size={44} />}
          speaker={COACH_NAMES[previewAsset.sex]}
          subtitle={fineTune ? 'Your routine, tuned' : 'Why this plan'}
          styleLabel={coachStyleLabel(coachStyle)}
          lead={fineTune ? fineTune.keptLine : plan.advice.why}
        >
          {fineTune && fineTune.adjustments.length > 0 && (
            <ul data-testid="plan-finetune-list" className="space-y-1.5 border-t border-line pt-2.5">
              {fineTune.adjustments.map((item) => (
                <li key={item} className="t-small text-muted">
                  {item}
                </li>
              ))}
            </ul>
          )}
          {goalIntent === 'lean' && (
            <p className="t-small text-muted" data-testid="plan-lean-note">
              Volume is trimmed for recovery while cutting; keep working weights steady and focus on longer trends rather than single weigh-ins.
            </p>
          )}
          {!fineTune && firstNote && <p className="t-small text-muted">{firstNote}</p>}
          {(fineTune ? plan.advice.notes.length > fineTune.adjustments.length : moreNotes.length > 0) && (
            <details className="border-t border-line">
              <summary className="press hover-dim flex min-h-12 cursor-pointer items-center t-strong">More about this plan</summary>
              <ul className="space-y-1.5 pb-1">
                {(fineTune ? plan.advice.notes.slice(fineTune.adjustments.length) : moreNotes).map((note) => (
                  <li key={note} className="t-small text-muted">
                    {note}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </CoachVoiceCard>
      ) : (
        <section className="satin-card mt-4 rounded-2xl border border-line bg-surface px-4 py-3.5" aria-labelledby="onboarding-why-title">
          <h4 id="onboarding-why-title" className="t-title">
            {fineTune ? 'Your routine, tuned' : 'Why this plan'}
          </h4>
          <p className="mt-1.5 t-body">{fineTune ? fineTune.keptLine : plan.advice.why}</p>
          {fineTune && fineTune.adjustments.length > 0 && (
            <ul data-testid="plan-finetune-list" className="mt-2 space-y-1.5 border-t border-line pt-2">
              {fineTune.adjustments.map((item) => (
                <li key={item} className="t-small text-muted">
                  {item}
                </li>
              ))}
            </ul>
          )}
          {!fineTune && firstNote && <p className="mt-1.5 t-small text-muted">{firstNote}</p>}
          {(fineTune ? plan.advice.notes.length > fineTune.adjustments.length : moreNotes.length > 0) && (
            <details className="mt-1 border-t border-line">
              <summary className="press hover-dim flex min-h-12 cursor-pointer items-center t-strong">More about this plan</summary>
              <ul className="space-y-1.5 pb-1">
                {(fineTune ? plan.advice.notes.slice(fineTune.adjustments.length) : moreNotes).map((note) => (
                  <li key={note} className="t-small text-muted">
                    {note}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <section className="mt-4" aria-labelledby="onboarding-tune-title">
        <h4 id="onboarding-tune-title" className="sr-only">
          Tune for your schedule (optional)
        </h4>
        <div role="group" aria-labelledby="onboarding-tune-title" className="flex flex-wrap gap-1.5">
          {visibleTuning.map((opt) => {
            const active = Boolean(tuning[opt.id])
            return (
              <button
                key={opt.id}
                type="button"
                aria-label={opt.label}
                aria-pressed={active}
                aria-describedby={active ? `tune-hint-${opt.id}` : 'onboarding-tune-help'}
                onClick={() => onToggleTuning(opt.id)}
                className={`press min-h-11 rounded-full px-3.5 py-2 t-small font-semibold ${
                  active ? 'onb-chip-selected' : 'glass-pill'
                }`}
              >
                {SHORT_TUNING_LABELS[opt.id] ?? opt.label}
              </button>
            )
          })}
          {fineTune?.hadOverlapConflict && onToggleSpacingReorder && (
            <button
              type="button"
              aria-pressed={!allowSpacingReorder}
              onClick={onToggleSpacingReorder}
              className={`press min-h-11 rounded-full px-3.5 py-2 t-small font-semibold ${
                !allowSpacingReorder ? 'onb-chip-selected' : 'glass-pill'
              }`}
            >
              Keep my exact day order
            </button>
          )}
        </div>
        {activeHints.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {activeHints.map((opt) => (
              <li key={opt.id} id={`tune-hint-${opt.id}`} className="t-small text-muted">
                {opt.hint}
              </li>
            ))}
          </ul>
        ) : (
          <p id="onboarding-tune-help" className="sr-only">
            Tap any option to adjust sets, rest, or split before saving.
          </p>
        )}
      </section>

      <div className="mt-4 flex flex-col gap-3">
        {plan.days.map((day) => {
          const weekday = DAY_NAMES[day.scheduleDay] ?? ''
          const slots = [...day.slots].sort((a, b) => a.order - b.order)
          const dayHasEquipment = slots.some((slot) => primaryEquipmentId(liftById(slot.exerciseId)) !== null)
          const dayMuscles: string[] = []
          for (const slot of slots) {
            const lift = liftById(slot.exerciseId)
            if (!lift) continue
            for (const m of lift.primaryMuscles) {
              const label = muscleName(m)
              if (!dayMuscles.includes(label)) dayMuscles.push(label)
            }
          }
          return (
            <section key={`${day.scheduleDay}-${day.name}`} className="satin-card rounded-2xl border border-line bg-surface px-4 py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <h4 className="t-title text-ink">{day.name}</h4>
                <span className="shrink-0 t-small text-muted">
                  {slots.length} {slots.length === 1 ? 'lift' : 'lifts'}
                  {weekday ? ` \u00b7 ${weekday}` : ''}
                </span>
              </div>
              {dayMuscles.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5" aria-hidden="true">
                  {dayMuscles.slice(0, 5).map((m) => (
                    <span key={m} className="glass-pill rounded-full px-2.5 py-0.5 text-xs leading-4 font-medium text-muted">
                      {m}
                    </span>
                  ))}
                </div>
              )}
              <ol className="mt-3 divide-y divide-line border-t border-line">
                {slots.map((slot) => {
                  const lift = liftById(slot.exerciseId)
                  const equipId = primaryEquipmentId(lift)
                  const muscles = lift ? formatTargetMuscles(lift.primaryMuscles, lift.secondaryMuscles) : null
                  return (
                    <li key={`${slot.order}-${slot.exerciseId}`} className="flex items-center justify-between gap-2.5 py-2.5 last:pb-0">
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        {dayHasEquipment && (
                          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center">
                            {equipId ? (
                              <EquipmentIcon id={equipId} size={28} />
                            ) : (
                              <span className="h-[2px] w-3 rounded-full bg-line-strong" />
                            )}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block t-body text-ink">{lift?.name ?? slot.exerciseId}</span>
                          {muscles?.summary && <span className="block t-small text-muted">{muscles.summary}</span>}
                        </span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap t-strong text-muted">{formatScheme(slot)}</span>
                    </li>
                  )
                })}
              </ol>
            </section>
          )
        })}
      </div>

      <details className="satin-card mt-4 rounded-2xl border border-line bg-surface px-4">
        <summary className="press hover-dim flex min-h-12 cursor-pointer items-center t-title">Coaching for your goals</summary>
        <div className="space-y-3 border-t border-line py-3">
          {COACHING_GUIDES.map((guide) => (
            <section key={guide.title}>
              <h4 className="t-strong">{guide.title}</h4>
              <p className="mt-0.5 t-small text-muted">{guide.body}</p>
            </section>
          ))}
        </div>
      </details>

      {plan.swaps.length > 0 && (
        <details className="satin-card mt-3 rounded-2xl border border-line bg-surface px-4">
          <summary className="press hover-dim flex min-h-12 cursor-pointer items-center t-title">
            {plan.swaps.length} {plan.swaps.length === 1 ? 'lift' : 'lifts'} matched to your gym
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {plan.swaps.map((swap, index) => (
              <li key={`${swap.dayName}-${swap.wantedId}-${swap.gotId ?? 'out'}-${index}`} className="py-2.5">
                <p className="t-body">{formatSwap(swap)}</p>
                {swap.dayName && <p className="t-small text-muted">{swap.dayName}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
