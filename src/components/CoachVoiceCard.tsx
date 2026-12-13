import type { ReactNode } from 'react'
import type { CoachBriefingBeat } from '../lib/coach'

export interface CoachVoiceCardProps {
  /** 'sheet' uses bg-canvas inside <dialog> sheets; 'canvas' uses bg-surface on main screens. */
  surface?: 'sheet' | 'canvas'
  avatar?: ReactNode
  speaker: string
  subtitle?: string
  styleLabel?: string
  onStyleClick?: () => void
  styleAriaLabel?: string
  headerAction?: ReactNode
  lead: ReactNode
  /** Change this key when style or speaker changes to trigger the 180 ms opacity crossfade. */
  leadKey?: string
  leadTestId?: string
  beats?: readonly CoachBriefingBeat[]
  children?: ReactNode
  testId?: string
  ariaLabelledBy?: string
  headingId?: string
  className?: string
}

/**
 * Option 1: Editorial Briefing ("Coach's Note").
 * Calm full-width briefing container with circular bust, speaker header, optional style pill,
 * 2.5 px vertical ink voice-rail, and optional 01/02/03 numbered spoken beats.
 */
export function CoachVoiceCard({
  surface = 'canvas',
  avatar,
  speaker,
  subtitle,
  styleLabel,
  onStyleClick,
  styleAriaLabel,
  headerAction,
  lead,
  leadKey,
  leadTestId,
  beats,
  children,
  testId,
  ariaLabelledBy,
  headingId,
  className = '',
}: CoachVoiceCardProps) {
  const cardBg = surface === 'sheet' ? 'bg-canvas' : 'bg-surface'
  const pillBg = surface === 'sheet' ? 'bg-surface' : 'bg-canvas'

  return (
    <section
      data-testid={testId}
      aria-labelledby={ariaLabelledBy}
      className={`coach-voice-in flex flex-col gap-3 rounded-[14px] border border-line ${cardBg} px-4 py-3.5 ${className}`}
    >
      <div className="flex items-center gap-3">
        {avatar}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p id={headingId} className="truncate t-strong leading-tight text-ink">
                {speaker}
              </p>
              {subtitle && <p className="mt-0.5 truncate t-small leading-tight text-muted">{subtitle}</p>}
            </div>
            {headerAction ? (
              <div className="shrink-0">{headerAction}</div>
            ) : styleLabel ? (
              onStyleClick ? (
                <button
                  type="button"
                  onClick={onStyleClick}
                  aria-label={styleAriaLabel ?? `Coaching style: ${styleLabel}`}
                  data-testid="coach-style-pill"
                  className={`press hover-surface inline-flex min-h-9 shrink-0 items-center rounded-full border border-line ${pillBg} px-3 text-[12px] font-semibold whitespace-nowrap text-muted`}
                >
                  {styleLabel}
                </button>
              ) : (
                <span
                  data-testid="coach-style-pill"
                  className={`inline-flex shrink-0 items-center rounded-full border border-line ${pillBg} px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap text-muted`}
                >
                  {styleLabel}
                </span>
              )
            ) : null}
          </div>
        </div>
      </div>

      <div key={leadKey} className="coach-voice-fade border-t border-line pt-3">
        <div className="border-l-[2.5px] border-ink pl-3">
          {typeof lead === 'string' ? (
            <p data-testid={leadTestId} className="text-[15.5px] leading-[22px] font-semibold text-ink">
              {lead}
            </p>
          ) : (
            <div data-testid={leadTestId}>{lead}</div>
          )}
        </div>

        {beats && beats.length > 0 && (
          <ol className="coach-beats mt-3 flex flex-col gap-2.5">
            {beats.map((beat) => (
              <li
                key={beat.num}
                className={`coach-beat-in grid grid-cols-[22px_1fr] items-start gap-2 ${
                  beat.num === '03' ? 'border-t border-line pt-2.5' : ''
                }`}
              >
                <span className="pt-0.5 text-[11.5px] leading-5 font-extrabold tracking-tight text-muted" style={{ fontStretch: '125%' }}>
                  {beat.num}
                </span>
                <div className="min-w-0">
                  <h3 className="text-[11.5px] leading-4 font-bold tracking-[0.05em] text-muted uppercase">{beat.label}</h3>
                  <p className="mt-0.5 t-body text-ink">{beat.text}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {children}
    </section>
  )
}
