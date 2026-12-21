import type { CSSProperties } from 'react'
import type { Streak } from '../lib/analytics'

const DAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const
const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

const clampRatio = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))

export interface StreakCardProps {
  streak: Streak
  /** Local weekday index (0 = Monday ... 6 = Sunday) for subtle current-day framing. */
  todayIndex: number
  /** Day index completed in the session just finished: settles the checkmark cleanly in. */
  highlightDay?: number
  /** Weekly target ratio (0..1) before the current session: animates the pill bar forward. */
  previousRatio?: number
  /** Heading tag level to match the host screen outline. */
  headingAs?: 'h2' | 'h3'
  headingId?: string
  /** Optional calm coach note shown below the card. */
  note?: string
  testId?: string
}

/**
 * Direction E weekly workout streak & target progress indicator:
 * monochrome count pill, 7 circular Mon–Sun nodes flipping from day initial to checkmark on trained days,
 * and a rounded pill progress bar tracking completed workouts against the weekly target.
 */
export function StreakCard({
  streak,
  todayIndex,
  highlightDay,
  previousRatio,
  headingAs = 'h2',
  headingId,
  note,
  testId,
}: StreakCardProps) {
  const doneSet = new Set(streak.doneDays)
  const plannedSet = new Set(streak.plannedDays)
  const ratio = streak.target > 0 ? clampRatio(streak.thisWeek / streak.target) : 0
  const animateBar = previousRatio !== undefined && clampRatio(previousRatio) < ratio
  const fromScale = animateBar ? clampRatio(previousRatio) : ratio
  const barStyle = (
    animateBar
      ? { transform: `scaleX(${ratio})`, '--streak-from': String(fromScale), '--streak-to': String(ratio) }
      : { transform: `scaleX(${ratio})` }
  ) as CSSProperties
  const Heading = headingAs
  const weekLabel = `${streak.weeks} ${streak.weeks === 1 ? 'week' : 'weeks'}`

  return (
    <div data-testid={testId}>
      <div className="satin-card rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between gap-3">
          <Heading id={headingId} className="t-title">
            Workout streak
          </Heading>
          <span
            className="inline-flex shrink-0 items-center rounded-lg border border-line bg-surface-2 px-2.5 py-1 t-small font-semibold tabular-nums text-ink"
            data-testid={testId ? `${testId}-count` : undefined}
          >
            {weekLabel}
          </span>
        </div>

        <ol aria-label="Workouts this week" className="mt-3.5 grid grid-cols-7 justify-items-center gap-1 min-[360px]:gap-1.5">
          {DAY_INITIALS.map((letter, idx) => {
            const isDone = doneSet.has(idx)
            const isToday = idx === todayIndex
            const isPlanned = plannedSet.has(idx)
            const isPop = isDone && highlightDay === idx
            const nodeClass = isDone
              ? `border-transparent bg-progress${isPop ? ' streak-node-pop' : ''}`
              : isToday
                ? 'border-line-strong bg-surface-2 text-ink'
                : isPlanned
                  ? 'border-line bg-surface-2 text-ink'
                  : 'border-transparent bg-surface-2 text-muted'
            const status = isDone
              ? 'completed'
              : isToday
                ? isPlanned
                  ? 'today, planned'
                  : 'today, not logged'
                : isPlanned
                  ? 'planned'
                  : 'rest day'
            return (
              <li key={DAY_FULL[idx]} className="flex w-full items-center justify-center">
                <span
                  aria-hidden="true"
                  data-done={isDone ? 'true' : 'false'}
                  className={`grid aspect-square w-full max-w-9 place-items-center rounded-full border-[1.5px] t-small font-semibold select-none ${nodeClass}`}
                >
                  {isDone ? (
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 8.4L6.4 11.8L13 4.6" />
                    </svg>
                  ) : (
                    letter
                  )}
                </span>
                <span className="sr-only">
                  {DAY_FULL[idx]}: {status}
                </span>
              </li>
            )
          })}
        </ol>

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
          <span className="shrink-0 t-small tabular-nums text-muted">
            This week: <strong className="font-semibold text-ink">{streak.thisWeek} of {streak.target}</strong>
          </span>
          <span
            role="progressbar"
            aria-label="Weekly workout target"
            aria-valuemin={0}
            aria-valuemax={streak.target}
            aria-valuenow={Math.min(streak.thisWeek, streak.target)}
            className="recessed-well relative block h-2.5 min-w-[88px] flex-1 max-w-[168px] overflow-hidden rounded-full"
          >
            <span
              aria-hidden="true"
              className={`block h-full w-full rounded-full bg-progress ${animateBar ? 'streak-bar-advance' : 'streak-bar-fill'}`}
              style={barStyle}
            />
          </span>
        </div>
      </div>
      {note && <p className="mt-2 t-small text-muted">{note}</p>}
    </div>
  )
}
