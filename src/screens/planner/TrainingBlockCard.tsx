import { useMemo, useState } from 'react'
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
  const refNow = now ?? mountNow
  const status = useMemo(() => getBlockStatus(trainingBlock, refNow), [trainingBlock, refNow])

  if (!status || !trainingBlock) {
    return (
      <section
        aria-labelledby="training-block-heading"
        data-testid="training-block-card"
        className="satin-card mt-4 rounded-xl border border-line bg-surface p-4"
      >
        <h3 id="training-block-heading" className="t-title">
          Training block
        </h3>
        <p className="mt-1 t-small text-muted">
          Run 4 to 6 week blocks with an automatic easy week to stay fresh.
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {LENGTHS.map((len) => (
            <button
              key={len}
              type="button"
              onClick={() => onChange(createTrainingBlock(len, now ?? new Date()))}
              className="press glass-pill flex min-h-14 flex-col items-center justify-center rounded-xl px-2 py-2 text-center"
            >
              <span className="t-strong">{len} weeks</span>
              <span className="text-[11px] leading-[14px] text-muted">{len - 1} + 1 easy</span>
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
      className="satin-card mt-4 rounded-xl border border-line bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="t-tab uppercase tracking-wide text-muted">Training block</p>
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
      <h3 id="training-block-heading" className="mt-1 t-title">
        Block {status.cycle} · Week {status.weekNumber} of {status.lengthWeeks}
      </h3>

      {/* Horizontal week-pill strip */}
      <ol
        aria-label="Block weeks"
        className="mt-3 grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${status.lengthWeeks}, minmax(0, 1fr))` }}
      >
        {weeks.map((wk) => {
          const isCurrent = wk === status.weekNumber
          const isLast = wk === status.lengthWeeks
          const isPast = wk < status.weekNumber
          const isEasySlot = (isCurrent && status.isEasyWeek) || (!isCurrent && isLast)
          const pillTone = isCurrent
            ? status.isEasyWeek
              ? 'easy-pill'
              : 'border border-ink bg-ink text-on-ink'
            : isPast
              ? 'border border-line bg-surface-2 text-muted'
              : 'border border-line bg-canvas/70 text-muted'
          return (
            <li
              key={wk}
              aria-current={isCurrent ? 'step' : undefined}
              className={`flex h-11 flex-col items-center justify-center rounded-lg px-1 text-center ${pillTone}`}
            >
              <span className="text-[12px] font-bold leading-none tabular-nums">W{wk}</span>
              <span className="mt-1 flex items-center gap-1 text-[10px] font-semibold leading-none">
                {isLast ? (
                  <>
                    <span
                      className={`size-1.5 rounded-full ${
                        isEasySlot ? 'bg-[var(--emerald-dot)]' : 'bg-muted/60'
                      }`}
                      aria-hidden="true"
                    />
                    <span className={isCurrent && status.isEasyWeek ? '' : 'opacity-80'}>Easy</span>
                  </>
                ) : isCurrent && status.isEasyWeek ? (
                  <span>Easy</span>
                ) : (
                  <span className="opacity-60">{isPast ? 'Done' : isCurrent ? 'Now' : 'Build'}</span>
                )}
              </span>
            </li>
          )
        })}
      </ol>

      {/* Length switcher */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="t-small text-muted">Block length</span>
        <div role="group" aria-label="Block length" className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas/70 p-1">
          {LENGTHS.map((len) => {
            const active = len === trainingBlock.lengthWeeks
            return (
              <button
                key={len}
                type="button"
                aria-pressed={active}
                onClick={() => handleLengthChange(len)}
                className={`press min-h-9 rounded-full px-3 text-[12px] font-semibold whitespace-nowrap ${
                  active ? 'bg-ink text-on-ink' : 'text-muted hover-dim'
                }`}
              >
                {len} wk
              </button>
            )
          })}
        </div>
      </div>

      {/* Contextual 1-tap easy-week action + quiet End block */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
        <button
          type="button"
          onClick={handleEasyAction}
          className={`press inline-flex min-h-12 items-center justify-center rounded-xl px-3.5 t-small font-semibold whitespace-nowrap ${
            status.isEasyWeek ? 'glass-pill' : 'easy-pill'
          }`}
        >
          {actionLabel}
        </button>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="press hover-dim inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl px-3 t-small font-semibold text-muted"
        >
          End block
        </button>
      </div>
    </section>
  )
}
