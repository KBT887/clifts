import { useMemo, useState } from 'react'
import { APPAREL_PARTNER, getCoachKit, kitPrimaryUrl } from '../data/coachKits'
import type { CoachChoice, CoachStyle } from '../db'
import {
  COACH_CHOICE_OPTIONS,
  COACH_DISCLOSURE,
  COACH_NAMES,
  COACH_STYLE_OPTIONS,
  coachAssetFor,
  coachPreviewLine,
  weekCoachSchedule,
} from '../lib/coach'
import { Button } from './Button'
import { CoachFigure } from './CoachFigure'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'

export interface CoachSheetProps {
  open: boolean
  onClose: () => void
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  showCoach: boolean
  onChangeChoice: (choice: CoachChoice) => void
  onChangeStyle: (style: CoachStyle) => void
  onToggleShow: (show: boolean) => void
  onOpenAskCoach?: () => void
}

/**
 * Coach bottom sheet (Figma Frame 6 / 06c): Tess / Both / Theo picker, Show the coach switch,
 * Coaching style (Explain why | Encouraging | Straight) with live attributed preview and honest disclosure,
 * Today's kit with Gym Buddies Athleisure link (no tracking tags), and 7-day rotation strip.
 */
export function CoachSheet({
  open,
  onClose,
  coachChoice,
  coachStyle,
  showCoach,
  onChangeChoice,
  onChangeStyle,
  onToggleShow,
  onOpenAskCoach,
}: CoachSheetProps) {
  const [today] = useState(() => new Date())
  const current = useMemo(() => coachAssetFor(coachChoice, 'kit', today), [coachChoice, today])
  const kit = useMemo(() => getCoachKit(current.sex, current.kitNumber), [current.sex, current.kitNumber])
  const week = useMemo(() => weekCoachSchedule(coachChoice, today), [coachChoice, today])
  const hasRealArt = current.artUrl !== null
  const previewText = coachPreviewLine(current.sex, coachStyle)

  return (
    <Sheet open={open} onClose={onClose} title="Coach">
      {/* 3-card Coach picker: Tess / Both / Theo */}
      <div role="group" aria-label="Coach figure" className="mt-3 grid grid-cols-3 gap-2.5">
        {COACH_CHOICE_OPTIONS.map(([id, label]) => {
          const selected = coachChoice === id
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selected}
              onClick={() => onChangeChoice(id)}
              className={`press hover-surface flex min-h-12 flex-col items-center gap-1.5 rounded-xl border-[1.5px] bg-canvas p-1.5 pb-2 ${
                selected ? 'border-ink' : 'border-line'
              }`}
              style={selected ? { boxShadow: 'inset 0 0 0 1.5px var(--text-ink)' } : undefined}
            >
              {id === 'both' ? (
                <span aria-hidden="true" className="coach-tile flex h-[64px] w-full items-center justify-center rounded-lg px-0.5">
                  <CoachFigure asset={coachAssetFor('female', 'kit', today)} plain className="h-[58px] w-[38px]" />
                  <CoachFigure asset={coachAssetFor('male', 'kit', today)} plain className="h-[58px] w-[38px]" />
                </span>
              ) : (
                <CoachFigure asset={coachAssetFor(id, 'kit', today)} className="h-[64px] w-full rounded-lg border-0" />
              )}
              <span className={`t-small ${selected ? 'font-bold text-ink' : 'text-muted'}`}>{label}</span>
            </button>
          )
        })}
      </div>

      {/* Show the coach toggle */}
      <div className="mt-4 flex min-h-12 items-center justify-between gap-3 border-y border-line py-2.5">
        <span id="show-coach-label" className="t-strong">
          Show the coach
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={showCoach}
          aria-labelledby="show-coach-label"
          onClick={() => onToggleShow(!showCoach)}
          className={`press relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
            showCoach ? 'border-ink bg-ink' : 'border-line-strong bg-surface-2'
          }`}
        >
          <span
            aria-hidden="true"
            className={`block size-5 rounded-full transition-transform duration-200 ease-[var(--ease-out)] ${
              showCoach ? 'translate-x-[23px] bg-on-ink' : 'translate-x-[3px] bg-muted'
            }`}
          />
        </button>
      </div>

      {/* Coaching style + live attributed preview + honest disclosure */}
      <section className="mt-4 rounded-[14px] border border-line bg-canvas p-3.5" aria-labelledby="coaching-style-heading">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="coaching-style-heading" className="t-strong">
            Coaching style
          </h3>
          <span className="t-small text-muted">Changes delivery only</span>
        </div>

        <Segmented
          label="Coaching style"
          hideLabel
          value={coachStyle}
          options={COACH_STYLE_OPTIONS}
          onChange={onChangeStyle}
          track="bg-surface"
          className="mt-2.5 [&_button]:px-1.5 [&_button]:text-[13.5px] [&_button]:leading-tight min-[420px]:[&_button]:text-[15px]"
        />

        <div className="mt-3.5">
          <p className="text-[11px] font-bold tracking-[0.08em] text-muted uppercase">
            Preview · {COACH_NAMES[current.sex]}
          </p>
          <p
            key={`${current.sex}-${coachStyle}`}
            data-testid="coach-style-preview"
            className="coach-voice-fade mt-2 border-l-[2.5px] border-ink pl-3 t-body text-ink"
          >
            {previewText}
          </p>
        </div>

        <p data-testid="coach-disclosure" className="mt-3.5 border-t border-line pt-2.5 t-small text-muted">
          {COACH_DISCLOSURE}
        </p>
      </section>

      {onOpenAskCoach && showCoach && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas p-3.5">
          <div className="min-w-0">
            <p className="t-strong">Ask {COACH_NAMES[current.sex]} (offline)</p>
            <p className="t-small text-muted">On-device coaching built on your log.</p>
          </div>
          <Button variant="small" className="shrink-0" data-testid="coach-sheet-ask-btn" onClick={onOpenAskCoach}>
            Ask
          </Button>
        </div>
      )}

      {/* Today's kit + tappable product rows + visible gymbuddies.online credit (hidden when coach is off) */}
      {showCoach && (
        <section className="mt-4" aria-labelledby="todays-kit-heading">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="todays-kit-heading" className="t-strong">
              Today&apos;s kit
            </h3>
            <span className="t-small text-muted">Changes each day</span>
          </div>

          <ul className="mt-2.5 divide-y divide-line rounded-xl border border-line bg-canvas px-3.5">
            {kit.items.map((item) => (
              <li key={`${item.title}-${item.colour}`}>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="coach-sheet-kit-item"
                  className="press hover-dim flex min-h-11 items-center justify-between gap-3 py-2.5"
                >
                  <span className="min-w-0 flex-1 t-small font-semibold text-ink">{item.title}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 t-small text-muted">
                    <span>{item.colour}</span>
                    <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-3.5 shrink-0" aria-hidden="true">
                      <path d="M4.5 9.5L9.5 4.5M5.25 4.5H9.5V8.75" />
                    </svg>
                  </span>
                </a>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="block t-small text-muted">Kit by {APPAREL_PARTNER.brand}</span>
              <a
                href={APPAREL_PARTNER.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="coach-sheet-partner-link"
                className="press hover-dim inline-flex items-center gap-1 t-small font-semibold text-ink underline underline-offset-2"
              >
                <span>{APPAREL_PARTNER.domain}</span>
                <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-3 shrink-0" aria-hidden="true">
                  <path d="M4.5 9.5L9.5 4.5M5.25 4.5H9.5V8.75" />
                </svg>
              </a>
            </div>
            <a
              href={kitPrimaryUrl(kit)}
              target="_blank"
              rel="noopener noreferrer"
              className="press hover-surface inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-line-strong px-4 t-strong text-ink"
            >
              View kit
            </a>
          </div>
        </section>
      )}

      {/* 7-day weekly kit preview strip */}
      <section className="mt-5 border-t border-line pt-4" aria-labelledby="week-kits-heading">
        <h3 id="week-kits-heading" className="sr-only">
          This week&apos;s coach rotation
        </h3>
        <ol className="grid grid-cols-7 gap-1.5">
          {week.map((day) => (
            <li key={day.label} className="flex flex-col items-center gap-1">
              <span className={`t-tab ${day.isToday ? 'font-bold text-ink' : 'text-muted'}`}>{day.label}</span>
              <CoachFigure
                asset={day.asset}
                className={`h-[56px] w-full rounded-lg ${day.isToday ? 'border-[1.5px] border-ink' : ''}`}
              />
            </li>
          ))}
        </ol>
        {!hasRealArt && (
          <p className="mt-3 t-small text-muted">
            Stand-in studio silhouette shown while the redrawn coach art is being prepared.
          </p>
        )}
      </section>
    </Sheet>
  )
}
