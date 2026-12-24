import { useState } from 'react'
import { useLive } from '../../db'
import { dayInfoByDate, monthGrid } from './calendar'
import { monthSessions, oldestMonth } from './calendarData'

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' })
const title = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
// 5 Jan 2026 is a Monday: seven consecutive days give the weekday names in Monday-first order.
const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 5 + i)).map((d) => ({
  initial: new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(d),
  full: new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(d),
}))

export interface PickedDay {
  year: number
  month: number
  day: number
}

interface Props {
  selected: PickedDay | null
  onSelect: (day: PickedDay | null) => void
}

function Chevron({ dir }: { dir: 'prev' | 'next' }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'prev' ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'} />
    </svg>
  )
}

const navClass = 'press flex size-11 items-center justify-center rounded-full text-ink hover-dim disabled:opacity-30'

/** Month of training days at the top of the Log tab. Reads only; tapping a trained day filters the list below. */
export function TrainingCalendar({ selected, onSelect }: Props) {
  // shortcut: "today" is fixed when the tab opens, so it goes stale only if the app stays open past midnight.
  const [now] = useState(() => new Date())
  const [shown, setShown] = useState({ year: now.getFullYear(), month: now.getMonth() })
  const sessions = useLive(() => monthSessions(shown.year, shown.month), [shown.year, shown.month])
  const oldest = useLive(oldestMonth, [])

  const isCurrent = shown.year === now.getFullYear() && shown.month === now.getMonth()
  const atOldest = !oldest || shown.year * 12 + shown.month <= oldest.getFullYear() * 12 + oldest.getMonth()
  const info = dayInfoByDate(sessions ?? [], shown.year, shown.month)
  const total = sessions?.length ?? 0
  const name = monthName.format(new Date(shown.year, shown.month, 1))
  const heading = `calendar-title`

  const go = (delta: number) => {
    const d = new Date(shown.year, shown.month + delta, 1)
    setShown({ year: d.getFullYear(), month: d.getMonth() })
    onSelect(null)
  }

  return (
    <section aria-labelledby={heading} className="mt-4">
      <div className="flex items-center justify-between">
        <button type="button" className={navClass} onClick={() => go(-1)} disabled={atOldest} aria-label="Previous month">
          <Chevron dir="prev" />
        </button>
        <h2 id={heading} className="t-title" aria-live="polite">
          {title.format(new Date(shown.year, shown.month, 1))}
        </h2>
        <button type="button" className={navClass} onClick={() => go(1)} disabled={isCurrent} aria-label="Next month">
          <Chevron dir="next" />
        </button>
      </div>
      <p className="text-center t-small text-muted">
        {total === 0 ? 'No workouts' : `${total} ${total === 1 ? 'workout' : 'workouts'}`} {isCurrent ? 'this month' : `in ${name}`}
      </p>
      <table className="mt-2 w-full table-fixed border-collapse">
        <thead>
          <tr>
            {weekdays.map((w) => (
              <th key={w.full} scope="col" abbr={w.full} className="h-8 t-small font-normal text-muted">
                <span aria-hidden="true">{w.initial}</span>
                <span className="sr-only">{w.full}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody key={`${shown.year}-${shown.month}`} className="cal-in">
          {monthGrid(shown.year, shown.month).map((week, wi) => (
            <tr key={wi}>
              {week.map((day, di) => {
                if (day === null) return <td key={di} />
                const isToday = isCurrent && day === now.getDate()
                const future = new Date(shown.year, shown.month, day) > now
                const trained = info.get(day)
                const dot = isToday ? <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-current" /> : null
                if (!trained) {
                  return (
                    <td key={di} className="p-0 text-center">
                      <span aria-current={isToday ? 'date' : undefined} className={`mx-auto flex h-11 w-full max-w-11 items-center justify-center t-body ${future ? 'text-muted' : 'text-ink'}`}>
                        <span className="relative flex size-9 items-center justify-center rounded-full">
                          {day}
                          {dot}
                        </span>
                      </span>
                    </td>
                  )
                }
                const isSel = selected?.year === shown.year && selected.month === shown.month && selected.day === day
                const label = `${day} ${name}, ${trained.count} ${trained.count === 1 ? 'workout' : 'workouts'}${trained.offOnly ? ', off day' : ''}`
                return (
                  <td key={di} className="p-0 text-center">
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={isSel}
                      aria-current={isToday ? 'date' : undefined}
                      onClick={() => onSelect(isSel ? null : { year: shown.year, month: shown.month, day })}
                      className="press mx-auto flex h-11 w-full max-w-11 items-center justify-center rounded-full"
                    >
                      <span
                        className={`relative flex size-9 items-center justify-center rounded-full t-strong ${
                          trained.offOnly ? 'border-2 border-ink text-ink' : 'bg-ink text-on-ink'
                        } ${isSel ? 'ring-[3px] ring-ink ring-offset-2 ring-offset-canvas' : ''}`}
                      >
                        {day}
                        {dot}
                      </span>
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
