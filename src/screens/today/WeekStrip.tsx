import { DAY_NAMES, weekStart } from '../../lib/week'
import { formatWeekStripLabel } from './helpers'

export interface WeekStripProps {
  todayIndex: number
  trainingDays: ReadonlySet<number>
  onOpenPlan: () => void
  /** Used for the date numbers; omit for a names-only strip. */
  now?: Date
  /** Day indexes (Mon = 0) with a finished workout this week. */
  doneDays?: ReadonlySet<number>
}

/** Monday to Sunday overview: day name, date, and a dot (training), check (done) or dash (rest). Tapping anywhere opens the week planner. */
export function WeekStrip({ todayIndex, trainingDays, onOpenPlan, now, doneDays }: WeekStripProps) {
  const start = now ? weekStart(now) : null
  const label = formatWeekStripLabel(todayIndex, trainingDays, doneDays)
  return (
    <button type="button" onClick={onOpenPlan} aria-label={label} className="press v32-week">
      {DAY_NAMES.map((day, idx) => {
        const isToday = idx === todayIndex
        const isTraining = trainingDays.has(idx)
        const done = doneDays?.has(idx) ?? false
        const date = start ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx).getDate() : null
        return (
          <span key={day} aria-hidden="true" className={`v32-day${isToday ? ' v32-day-today' : ''}`}>
            <span className="v32-day-name">{day}</span>
            {date !== null && <span className="v32-day-num">{date}</span>}
            <span className="v32-day-mark">
              {done ? (
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2.5 7.5L5.5 10.5L11.5 3.5" />
                </svg>
              ) : isTraining ? (
                <span className="size-1.5 rounded-full bg-current opacity-70" />
              ) : (
                <span className="h-[1.5px] w-2 rounded-full bg-current opacity-40" />
              )}
            </span>
          </span>
        )
      })}
    </button>
  )
}
