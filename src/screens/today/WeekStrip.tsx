import { DAY_NAMES } from '../../lib/week'

export interface WeekStripProps {
  todayIndex: number
  trainingDays: ReadonlySet<number>
  onOpenPlan: () => void
}

/** Compact Monday to Sunday overview above Today's session; tapping anywhere opens the week planner. */
export function WeekStrip({ todayIndex, trainingDays, onOpenPlan }: WeekStripProps) {
  return (
    <button
      type="button"
      onClick={onOpenPlan}
      aria-label="Open week plan"
      className="press hover-surface mt-4 grid min-h-12 w-full grid-cols-7 gap-1 rounded-xl border border-line bg-surface p-1.5"
    >
      {DAY_NAMES.map((day, idx) => {
        const isToday = idx === todayIndex
        const isTraining = trainingDays.has(idx)
        const tile = isToday
          ? isTraining
            ? 'border-transparent bg-ink text-on-ink'
            : 'border-ink text-ink'
          : isTraining
            ? 'border-transparent text-ink'
            : 'border-transparent text-muted'
        return (
          <span key={day} aria-hidden="true" className={`flex flex-col items-center justify-center gap-1 rounded-lg border-[1.5px] py-1 ${tile}`}>
            <span className="t-tab">{day}</span>
            <span className="flex h-1.5 items-center justify-center">
              {isTraining ? (
                <span className={`size-1.5 rounded-full ${isToday ? 'bg-on-ink' : 'bg-ink'}`} />
              ) : (
                <span className={`h-[1.5px] w-2 rounded-full ${isToday ? 'bg-ink' : 'bg-line-strong'}`} />
              )}
            </span>
          </span>
        )
      })}
    </button>
  )
}
