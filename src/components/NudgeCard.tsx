import { useState } from 'react'
import type { CoachChoice, CoachStyle } from '../db'
import { COACH_NAMES, coachAssetFor, coachStyleLabel } from '../lib/coach'
import { rulesLine, TOPIC_LABEL, type Nudge } from '../lib/nudges'
import { Button } from './Button'
import { CoachAvatar } from './CoachAvatar'

export interface NudgeCardProps {
  nudge: Nudge
  onStart: () => void
  onDismiss: () => void
  coachChoice?: CoachChoice
  coachStyle?: CoachStyle
  showCoach?: boolean
  now?: Date
}

/**
 * One note, once, and only when it has something true to say. Two one-tap exits, and the
 * explanation is folded away so the note stays smaller than the workout it is about.
 */
export function NudgeCard({
  nudge,
  onStart,
  onDismiss,
  coachChoice = 'both',
  coachStyle = 'explain',
  showCoach = true,
  now,
}: NudgeCardProps) {
  const [why, setWhy] = useState(false)
  const asset = showCoach ? coachAssetFor(coachChoice, 'kit', now) : null

  return (
    <section
      aria-labelledby="nudge-title"
      data-testid="nudge-card"
      className="coach-voice-in mt-4 rounded-[14px] border border-line bg-surface px-4 py-3.5"
    >
      {asset ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <CoachAvatar asset={asset} size={36} />
              <div className="min-w-0">
                <p className="truncate t-strong leading-tight text-ink">{COACH_NAMES[asset.sex]}</p>
                <p className="mt-0.5 truncate t-small leading-tight text-muted">
                  {TOPIC_LABEL[nudge.topic]} · {coachStyleLabel(coachStyle)}
                </p>
              </div>
            </div>
            <Button variant="small" className="shrink-0" onClick={onStart} aria-label="Start today's workout">
              Start
            </Button>
          </div>
          <div className="mt-3 border-t border-line pt-3">
            <div className="border-l-[2.5px] border-ink pl-3">
              <h2 id="nudge-title" className="text-[15.5px] leading-[22px] font-semibold text-ink">
                {nudge.title}
              </h2>
              <p className="mt-1 t-small text-muted">{nudge.body}</p>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="t-small font-semibold tracking-[0.08em] text-muted uppercase">{TOPIC_LABEL[nudge.topic]}</p>
              <h2 id="nudge-title" className="mt-0.5 t-title">
                {nudge.title}
              </h2>
            </div>
            <Button variant="small" className="shrink-0" onClick={onStart} aria-label="Start today's workout">
              Start
            </Button>
          </div>
          <p className="mt-1.5 t-small text-muted">{nudge.body}</p>
        </>
      )}
      <div className="mt-1 flex items-center justify-between gap-3">
        <button type="button" onClick={onDismiss} className="press -ml-1 inline-flex min-h-11 items-center px-1 t-small text-muted">
          Not today
        </button>
        <button
          type="button"
          aria-expanded={why}
          onClick={() => setWhy(!why)}
          className="press -mr-1 inline-flex min-h-11 items-center px-1 t-small text-muted"
        >
          Why this note?
        </button>
      </div>
      {why && <p className="mt-1 border-t border-line pt-2 t-small text-muted">{rulesLine()}</p>}
    </section>
  )
}
