import type { CoachChoice, CoachStyle, Routine } from '../../db'
import { COACH_NAMES, coachAssetFor, coachRestDayBriefing, coachStyleLabel } from '../../lib/coach'
import { CoachAvatar } from '../../components/CoachAvatar'
import { TodayKitCredit } from '../../components/CoachKitCredit'
import { CoachVoiceCard } from '../../components/CoachVoiceCard'

export interface RestDayBriefingProps {
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  showCoach: boolean
  now: Date
  next: { routine: Routine; dayName: string } | null
  onOpenCoach: () => void
  onOpenPlan: () => void
}

/** Calm Recovery Briefing card for Rest Day on Today (lazy-loaded so training-day entry stays lean). */
export function RestDayBriefing({
  coachChoice,
  coachStyle,
  showCoach,
  now,
  next,
  onOpenCoach,
  onOpenPlan,
}: RestDayBriefingProps) {
  if (!showCoach) {
    if (!next) return null
    return (
      <div className="rounded-[14px] border border-line bg-surface px-4 py-3">
        <p className="t-strong">Next up · {next.dayName}</p>
        <p className="mt-0.5 t-small text-muted">
          {next.routine.name} · {next.routine.slots.length} {next.routine.slots.length === 1 ? 'lift' : 'lifts'}
        </p>
      </div>
    )
  }

  const restAsset = coachAssetFor(coachChoice, 'rest', now)

  return (
    <CoachVoiceCard
      surface="canvas"
      testId="rest-day-briefing"
      avatar={
        <CoachAvatar
          asset={restAsset}
          size={48}
          onClick={onOpenCoach}
          ariaLabel={`${COACH_NAMES[restAsset.sex]}, your coach. Open Coach`}
          testId="today-coach"
        />
      }
      speaker={COACH_NAMES[restAsset.sex]}
      subtitle="Recovery note"
      styleLabel={coachStyleLabel(coachStyle)}
      styleAriaLabel={`Coaching style: ${coachStyleLabel(coachStyle)}. Open Coach`}
      onStyleClick={onOpenCoach}
      lead={coachRestDayBriefing(restAsset.sex, coachStyle, next?.routine.name, next?.dayName)}
      leadKey={`${restAsset.sex}-${coachStyle}`}
    >
      {next && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-canvas text-muted" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2.5" y="3.5" width="13" height="12" rx="2" />
                <path d="M5.5 2v3M12.5 2v3M2.5 7.5h13" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate t-small font-semibold text-ink">Next up · {next.dayName}</p>
              <p className="truncate t-small text-muted">
                {next.routine.name} · {next.routine.slots.length} {next.routine.slots.length === 1 ? 'lift' : 'lifts'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPlan}
            className="press hover-dim inline-flex min-h-11 shrink-0 items-center px-1 t-small font-semibold text-muted"
          >
            Plan
          </button>
        </div>
      )}
      <div className="border-t border-line pt-2.5">
        <TodayKitCredit choice={coachChoice} asset={restAsset} date={now} />
      </div>
    </CoachVoiceCard>
  )
}
