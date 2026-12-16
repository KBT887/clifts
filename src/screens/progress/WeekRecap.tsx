import { lazy, Suspense, useMemo, useState } from 'react'
import { listLoggedSetsSince, useLive } from '../../db'
import { listLiftSets } from '../../db/history'
import type { Exercise, Routine } from '../../db/schema'
import { Button } from '../../components/Button'
import { plannedPerWeek } from '../../lib/analytics'
import { nextWeek, previousWeek, weekFacts, weekRecords, weekSentences, yearsWithWorkouts } from '../../lib/recap'
import type { Unit } from '../../lib/units'
import { weekStart } from '../../lib/week'

const YearSheet = lazy(() => import('./YearSheet').then((m) => ({ default: m.YearSheet })))

/** Progress tab, last section: this week (or last week) in a few plain sentences, and a way into the yearly page. */
export function WeekRecap({ lifts, routines, dates, unit }: { lifts: readonly Exercise[]; routines: readonly Routine[]; dates: readonly string[]; unit: Unit }) {
  const [thisMonday] = useState(() => weekStart())
  const [last, setLast] = useState(false)
  const [yearOpen, setYearOpen] = useState(false)
  const [yearMounted, setYearMounted] = useState(false)
  const monday = last ? previousWeek(thisMonday) : thisMonday
  const mondayMs = monday.getTime()
  // Sets from the week before the one shown (for the comparison), plus every earlier set of the lifts trained in it (for records).
  const data = useLive(async () => {
    const sets = await listLoggedSetsSince(previousWeek(new Date(mondayMs)).toISOString())
    const to = nextWeek(new Date(mondayMs)).getTime()
    const inShown = (iso: string) => new Date(iso).getTime() >= mondayMs && new Date(iso).getTime() < to
    const ids = [...new Set(sets.filter((s) => inShown(s.completedAt)).map((s) => s.exerciseId))]
    return { at: mondayMs, sets, history: (await Promise.all(ids.map((id) => listLiftSets(id)))).flat() }
  }, [mondayMs])
  const sentences = useMemo(
    () => (data?.at === mondayMs ? weekSentences(weekFacts({ dates, sets: data.sets, lifts, planned: plannedPerWeek(routines), monday, records: weekRecords(data.history, lifts, unit, monday) }), last ? 'last' : 'this') : ''),
    [data, mondayMs, dates, lifts, routines, unit, monday, last],
  )
  const years = useMemo(() => yearsWithWorkouts(dates), [dates])

  return (
    <section className="v32-recap mt-8 border-t border-line pt-5" aria-labelledby="recap-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recap-title" className="t-title">{last ? 'Last week' : 'This week'}</h2>
        <button type="button" onClick={() => setLast(!last)} className="v32-link press -mr-3 min-h-12 px-3 t-strong">
          {last ? 'This week' : 'Last week'}
        </button>
      </div>
      {/* Keyed so the sentences fade in when the week changes. */}
      <p key={String(last)} className="cal-in mt-1 t-body text-muted" data-testid="week-recap">{sentences}</p>
      {years.length > 0 && (
        <>
          <Button variant="secondary" className="mt-4 md:w-auto" onClick={() => {
              setYearMounted(true)
              setYearOpen(true)
            }}>
            Your {years[0]}
          </Button>
          {yearMounted && (
            <Suspense fallback={null}>
              <YearSheet open={yearOpen} onClose={() => setYearOpen(false)} years={years} dates={dates} lifts={lifts} routines={routines} unit={unit} />
            </Suspense>
          )}
        </>
      )}
    </section>
  )
}
