import { useMemo, useState } from 'react'
import '../../styles/v32-progress.css'
import {
  createTrainingBlock,
  getBlockStatus,
  type BlockLength,
  type TrainingBlock,
} from '../../lib/trainingBlock'

const LENGTHS: readonly BlockLength[] = [4, 5, 6]

export interface TrainingBlockCardProps {
  trainingBlock: TrainingBlock | null
  onChange: (next: TrainingBlock | null) => void
  now?: Date
}

/** Studio Glass satin card inside Week plan for starting, adjusting, or ending a multi-week training block. */
export function TrainingBlockCard({ trainingBlock, onChange, now }: TrainingBlockCardProps) {
  const [mountNow] = useState(() => new Date())
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [prevBlock, setPrevBlock] = useState(trainingBlock)
  if (trainingBlock !== prevBlock) {
    setPrevBlock(trainingBlock)
    if (!trainingBlock && confirmEnd) setConfirmEnd(false)
  }
  const refNow = now ?? mountNow
  const status = useMemo(() => getBlockStatus(trainingBlock, refNow), [trainingBlock, refNow])

  if (!status || !trainingBlock) {
    return (
      <section
        aria-labelledby="training-block-heading"
        data-testid="training-block-card"
        className="satin-card mt-4 rounded-2xl border border-line bg-surface p-4"
      >
        <h3 id="training-block-heading" className="t-tab uppercase tracking-[0.08em] text-muted">
          Training block
        </h3>
        <p className="mt-1.5 t-small text-muted">
          Run 4 to 6 week blocks with an automatic easy week to stay fresh.
        </p>
        <div className="mt-3.5 grid grid-cols-3 gap-2">
          {LENGTHS.map((len) => (
            <button
              key={len}
              type="button"
              onClick={() => onChange(createTrainingBlock(len, now ?? new Date()))}
              className="press block-tile flex min-h-[68px] flex-col items-center justify-center rounded-xl px-2 py-2.5 text-center"
            >
              <span className="text-[15px] leading-[20px] font-bold text-ink">{len} weeks</span>
              <span className="mt-0.5 text-[11px] leading-[14px] text-muted">
                {len - 1} <span className="easy-ink font-semibold">+ 1 easy</span>
              </span>
            </button>
          ))}
        </div>
      </section>
    )
  }

  const weeks = Array.from({ length: status.lengthWeeks }, (_, i) => i + 1)

  const handleLengthChange = (len: BlockLength) => {
    if (len === trainingBlock.lengthWeeks) return
    onChange({ ...trainingBlock, lengthWeeks: len })
  }

  const handleEasyAction = () => {
    if (status.isEasyWeek) {
      if (status.isPlannedEasyWeek) {
        onChange({ ...trainingBlock, easyWeekOverride: 'skip', overrideWeekIso: status.currentWeekIso })
      } else {
        onChange({ lengthWeeks: trainingBlock.lengthWeeks, startWeekIso: trainingBlock.startWeekIso })
      }
      return
    }
    if (status.override === 'skip') {
      onChange({ lengthWeeks: trainingBlock.lengthWeeks, startWeekIso: trainingBlock.startWeekIso })
      return
    }
    onChange({ ...trainingBlock, easyWeekOverride: 'now', overrideWeekIso: status.currentWeekIso })
  }

  const actionLabel = status.isEasyWeek
    ? 'Skip easy week'
    : status.override === 'skip'
      ? 'Return to easy week'
      : 'Take easy week now'

  return (
    <section
      aria-labelledby="training-block-heading"
      data-testid="training-block-card"
      className="satin-card mt-4 rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="t-tab uppercase tracking-[0.08em] text-muted">Training block</p>
        <span
          data-testid="training-block-status"
          className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold leading-none whitespace-nowrap ${
            status.isEasyWeek ? 'easy-pill' : 'glass-pill'
          }`}
        >
          {status.isEasyWeek && (
            <span className="size-1.5 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
          )}
          {status.isEasyWeek ? 'Easy week' : 'Build'}
        </span>
      </div>
      <h3 id="training-block-heading" className="mt-1.5 t-title text-[18px] leading-[23px]">
        Block {status.cycle} · Week {status.weekNumber} of {status.lengthWeeks}
      </h3>

      {/* Sculpted recessed week wells */}
      <ol
        aria-label="Block weeks"
        className="mt-3.5 grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${status.lengthWeeks}, minmax(0, 1fr))` }}
      >
        {weeks.map((wk) => {
          const isCurrent = wk === status.weekNumber
          const isLast = wk === status.lengthWeeks
          const isPast = wk < status.weekNumber
          const wellClass = isCurrent
            ? status.isEasyWeek
              ? 'block-week-easy text-ink'
              : 'block-week-active'
            : isLast
              ? 'block-week-easy-planned text-ink'
              : 'block-week text-ink'
          return (
            <li
              key={wk}
              aria-current={isCurrent ? 'step' : undefined}
              className={`flex h-[54px] flex-col items-center justify-center rounded-xl px-1 text-center ${wellClass}`}
            >
              <span className="text-[13px] font-bold leading-none tabular-nums">W{wk}</span>
              <span className="mt-1.5 flex items-center gap-1 text-[10px] font-semibold leading-none">
                {isCurrent && status.isEasyWeek ? (
                  <span className="easy-ink">Easy</span>
                ) : isLast && !isCurrent ? (
                  <>
                    <span className="size-1.5 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
                    <span className="easy-ink">Easy</span>
                  </>
                ) : isCurrent ? (
                  <span className="opacity-80">Now</span>
                ) : (
                  <span className="text-muted">{isPast ? 'Done' : 'Build'}</span>
                )}
              </span>
            </li>
          )
        })}
      </ol>

      {/* Recessed block length capsule track */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <span className="t-small text-muted">Block length</span>
        <div
          role="group"
          aria-label="Block length"
          className="recessed-track inline-flex items-center gap-0.5 rounded-full p-1"
        >
          {LENGTHS.map((len) => {
            const active = len === trainingBlock.lengthWeeks
            return (
              <button
                key={len}
                type="button"
                aria-pressed={active}
                onClick={() => handleLengthChange(len)}
                className={`press min-h-11 min-w-11 rounded-full px-3 t-small font-semibold whitespace-nowrap ${
                  active ? 'track-pill-active font-bold' : 'text-muted hover-dim'
                }`}
              >
                {len} wk
              </button>
            )
          })}
        </div>
      </div>

      {/* Hairline divider + balanced smoked-glass pill & confirmed End block */}
      <div className="mt-3.5 border-t border-line/70 pt-3.5">
        {!confirmEnd ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleEasyAction}
              className="press glass-pill inline-flex min-h-11 items-center justify-center rounded-xl px-4 t-small font-semibold whitespace-nowrap"
            >
              {actionLabel}
            </button>
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              className="press hover-dim inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-3 t-small font-medium text-muted"
            >
              End block
            </button>
          </div>
        ) : (
          <div
            role="alert"
            data-testid="training-block-end-confirm"
            className="rounded-xl border-[1.5px] border-line-strong bg-canvas p-3"
          >
            <p className="t-strong text-ink">End this training block?</p>
            <p className="mt-0.5 t-small text-muted">Past logged workouts stay.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmEnd(false)
                  onChange(null)
                }}
                className="press btn-destructive-muted inline-flex min-h-11 flex-1 items-center justify-center rounded-xl px-3 t-small font-semibold"
              >
                End block
              </button>
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                className="press hover-surface inline-flex min-h-11 flex-1 items-center justify-center rounded-xl px-3 t-small font-semibold text-muted"
              >
                Keep block
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
