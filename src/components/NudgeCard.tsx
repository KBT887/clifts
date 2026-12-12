import { useState } from 'react'
import { Button } from './Button'
import { rulesLine, TOPIC_LABEL, type Nudge } from '../lib/nudges'

export interface NudgeCardProps {
  nudge: Nudge
  onStart: () => void
  onDismiss: () => void
}

/**
 * One note, once, and only when it has something true to say. Two one-tap exits, and the
 * explanation is folded away so the note stays smaller than the workout it is about.
 */
export function NudgeCard({ nudge, onStart, onDismiss }: NudgeCardProps) {
  const [why, setWhy] = useState(false)
  return (
    <section aria-labelledby="nudge-title" data-testid="nudge-card" className="mt-4 rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="t-small font-semibold uppercase tracking-[0.08em] text-muted">{TOPIC_LABEL[nudge.topic]}</p>
          <h2 id="nudge-title" className="mt-0.5 t-title">
            {nudge.title}
          </h2>
        </div>
        <Button variant="small" className="shrink-0" onClick={onStart} aria-label="Start today's workout">
          Start
        </Button>
      </div>
      <p className="mt-1.5 t-small text-muted">{nudge.body}</p>
      <div className="mt-0.5 flex items-center justify-between gap-3">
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
