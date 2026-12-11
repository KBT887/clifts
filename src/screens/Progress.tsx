import { useMemo, useState } from 'react'
import { getSettings, listLifts, listLoggedSetsSince, listRoutines, useLive } from '../db'
import { listLiftSets, listLiftsWithHistory, listWorkoutDates } from '../db/history'
import { Segmented } from '../components/Segmented'
import { VolumeBar } from '../components/VolumeBar'
import { formatSets } from '../lib/formatSets'
import { MUSCLES } from '../data/muscles'
import { inRange, liftPrs, liftSeries, metricFor, weeklyStreak, type Range } from '../lib/analytics'
import { weeklyVolume } from '../lib/volume'
import { weekStart } from '../lib/week'
import { TrendChart } from './progress/TrendChart'

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const RANGES: readonly [Range, string][] = [['1M', '1M'], ['3M', '3M'], ['1Y', '1Y'], ['All', 'All']]
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Progress tab: weekly streak, one lift's trend and records, and this week's sets per muscle. */
export function Progress() {
  const [monday] = useState(() => weekStart())
  const [picked, setPicked] = useState<string>()
  const [now] = useState(() => Date.now())
  const [range, setRange] = useState<Range>('All')
  const unit = useLive(() => getSettings().then((s) => s.unitSystem))
  const lifts = useLive(() => listLifts().catch(() => []), [])
  const routines = useLive(() => listRoutines().catch(() => []), [])
  const dates = useLive(() => listWorkoutDates(), [])
  const history = useLive(() => listLiftsWithHistory(), [])
  const weekSets = useLive(() => listLoggedSetsSince(monday.toISOString()), [monday])
  const exerciseId = picked && history?.includes(picked) ? picked : history?.[0]
  const sets = useLive(() => (exerciseId ? listLiftSets(exerciseId) : Promise.resolve([])), [exerciseId])

  const lift = lifts?.find((l) => l.id === exerciseId)
  const streak = useMemo(() => (dates && routines ? weeklyStreak(dates, routines) : null), [dates, routines])
  const series = useMemo(() => (lift && sets && unit ? liftSeries(sets, lift, unit) : []), [lift, sets, unit])
  const shown = useMemo(() => inRange(series, range, now), [series, range, now])
  const prs = useMemo(() => (lift && sets && unit ? liftPrs(sets, lift, unit) : []), [lift, sets, unit])
  const volume = useMemo(() => weeklyVolume(routines ?? [], lifts ?? [], weekSets ?? [], monday).filter((v) => v.done > 0 || v.target > 0), [routines, lifts, weekSets, monday])
  const barMax = Math.max(...volume.map((v) => v.done), 1)

  if (!history || !dates || !streak || !unit) return <div className="px-6 pt-4"><h1 className="t-display">Progress</h1></div>
  if (history.length === 0) {
    return (
      <div className="px-6 pt-4 pb-8">
        <h1 className="t-display">Progress</h1>
        <p className="mt-4 t-body text-muted">Finish a workout and your progress shows up here.</p>
      </div>
    )
  }

  return (
    <div className="px-6 pt-4 pb-8">
      <h1 className="t-display">Progress</h1>

      <section className="mt-4" aria-labelledby="streak-title">
        <h2 id="streak-title" className="sr-only">Weekly consistency streak</h2>
        <p className="t-num-l">{plural(streak.weeks, 'week')}</p>
        <p className="mt-1 t-body text-muted">
          {streak.hasPlan
            ? `Weeks with ${plural(streak.target, 'workout')} or more, as planned.`
            : 'No plan yet, so a week counts with 1 workout.'}{' '}
          This week: {streak.thisWeek} of {streak.target}.
        </p>
      </section>

      <section className="mt-8" aria-labelledby="lift-title">
        <h2 id="lift-title" className="t-title">Lift</h2>
        <select
          aria-label="Lift"
          value={exerciseId}
          onChange={(e) => setPicked(e.target.value)}
          className="mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-strong"
        >
          {history.map((id) => (
            <option key={id} value={id}>
              {lifts?.find((l) => l.id === id)?.name ?? id}
            </option>
          ))}
        </select>
        {lift && series.length > 0 ? (
          <>
            <p className="mt-4 t-small text-muted">{metricFor(lift) === 'e1rm' ? `Estimated one-rep max (${unit}), best set each session` : 'Most reps in a set each session'}</p>
            <Segmented label="Chart range" hideLabel track="bg-surface" className="mt-2" value={range} options={RANGES} onChange={setRange} />
            {shown.length > 0 ? (
              <TrendChart points={shown} unitLabel={metricFor(lift) === 'e1rm' ? unit : 'reps'} label={lift.name} />
            ) : (
              <p className="mt-4 t-body text-muted">No sessions in this range.</p>
            )}
            <ul className="mt-2">
              {prs.map((p) => (
                <li key={p.label} className="flex min-h-14 items-center justify-between gap-3 border-b border-line">
                  <span className="min-w-0">
                    <span className="block t-strong">{p.label}</span>
                    <span className="block t-small text-muted">{p.detail} on {day.format(p.at)}</span>
                  </span>
                  <span className="t-num-m">{p.value} {p.suffix}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-4 t-body text-muted">No working sets logged for this lift yet.</p>
        )}
      </section>

      <section className="mt-8" aria-labelledby="sets-title">
        <h2 id="sets-title" className="t-title">Sets this week</h2>
        {volume.length === 0 ? (
          <p className="mt-2 t-body text-muted">No sets logged this week.</p>
        ) : (
          <ul className="mt-2">
            {volume.map((v) => (
              <li key={v.muscle} className="flex h-[52px] items-center gap-3 border-b border-line">
                <span className="min-w-0 flex-1 t-strong">{MUSCLES.find((m) => m.id === v.muscle)?.name}</span>
                <VolumeBar done={v.done} target={v.target > 0 ? v.target : barMax} />
                <span className="w-14 text-right t-num-m" aria-label={v.target > 0 ? `${formatSets(v.done)} of ${formatSets(v.target)} sets` : `${formatSets(v.done)} sets`}>
                  {v.target > 0 ? `${formatSets(v.done)}/${formatSets(v.target)}` : formatSets(v.done)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
