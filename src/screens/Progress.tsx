import { lazy, Suspense, useMemo, useState, type ComponentType } from 'react'
import { getSettings, listLifts, listLoggedSetsSince, listRoutines, useLive } from '../db'
import { listLiftSets, listLiftsWithHistory, listWorkoutDates } from '../db/history'
import { Segmented } from '../components/Segmented'
import { StreakCard } from '../components/StreakCard'
import { VolumeBar } from '../components/VolumeBar'
import { formatSets } from '../lib/formatSets'
import { MUSCLES } from '../data/muscles'
import { inRange, liftPrs, liftSeries, metricFor, streakNote, weeklyStreak, type Range } from '../lib/analytics'
import { formatSeconds } from '../lib/timed'
import { weeklyVolume } from '../lib/volume'
import { dayIndex, weekStart } from '../lib/week'
import { StrengthRatio } from './progress/StrengthRatio'
import { TrendChart } from './progress/TrendChart'
import { WeekRecap } from './progress/WeekRecap'

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const RANGES: readonly [Range, string][] = [['1M', '1M'], ['3M', '3M'], ['1Y', '1Y'], ['All', 'All']]
const ConsistencyRankingsCard = lazy(() =>
  import('../online/ConsistencyRankingsCard')
    .then((m) => ({ default: m.ConsistencyRankingsCard as ComponentType }))
    .catch(() => ({ default: (() => null) as ComponentType })),
)

/** Progress tab: weekly streak, one lift's trend and records, and this week's sets per muscle. */
export function Progress() {
  const [monday] = useState(() => weekStart())
  const [picked, setPicked] = useState<string>()
  const [now] = useState(() => Date.now())
  const [range, setRange] = useState<Range>('All')
  const settings = useLive(() => getSettings())
  const unit = settings?.unitSystem
  const cloudSyncEnabled = settings?.cloudSyncEnabled === true
  const lifts = useLive(() => listLifts().catch(() => []), [])
  const routines = useLive(() => listRoutines().catch(() => []), [])
  const dates = useLive(() => listWorkoutDates(), [])
  const history = useLive(() => listLiftsWithHistory(), [])
  const weekSets = useLive(() => listLoggedSetsSince(monday.toISOString()), [monday])
  const exerciseId = picked && history?.includes(picked) ? picked : history?.[0]
  const sets = useLive(() => (exerciseId ? listLiftSets(exerciseId) : Promise.resolve([])), [exerciseId])

  const lift = lifts?.find((l) => l.id === exerciseId)
  const todayIdx = useMemo(() => dayIndex(new Date(now)), [now])
  const streak = useMemo(() => (dates && routines ? weeklyStreak(dates, routines, new Date(now)) : null), [dates, routines, now])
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
        {cloudSyncEnabled && (
          <Suspense fallback={null}>
            <ConsistencyRankingsCard />
          </Suspense>
        )}
      </div>
    )
  }

  return (
    <div className="px-6 pt-4 pb-8">
      <h1 className="t-display">Progress</h1>

      <section className="mt-4" aria-labelledby="streak-title">
        <StreakCard streak={streak} todayIndex={todayIdx} headingId="streak-title" note={streakNote(streak)} testId="progress-streak" />
      </section>

      {cloudSyncEnabled && (
        <Suspense fallback={null}>
          <ConsistencyRankingsCard />
        </Suspense>
      )}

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
            <p className="mt-4 t-small text-muted">
              {metricFor(lift) === 'seconds'
                ? 'Longest hold (sec), best set each session'
                : metricFor(lift) === 'e1rm'
                  ? `Estimated one-rep max (${unit}), best set each session`
                  : 'Most reps in a set each session'}
            </p>
            <Segmented label="Chart range" hideLabel track="bg-surface" className="mt-2" value={range} options={RANGES} onChange={setRange} />
            {shown.length > 0 ? (
              <TrendChart
                points={shown}
                unitLabel={metricFor(lift) === 'seconds' ? 'sec' : metricFor(lift) === 'e1rm' ? unit : 'reps'}
                label={lift.name}
              />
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
                  <span className="t-num-m tabular-nums">{p.suffix === 's' ? formatSeconds(p.value) : `${p.value} ${p.suffix}`}</span>
                </li>
              ))}
            </ul>
            <StrengthRatio lift={lift} e1rm={prs.find((p) => p.label === 'Best e1RM')?.value} unit={unit} />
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

      <WeekRecap lifts={lifts ?? []} routines={routines ?? []} dates={dates} unit={unit} />
    </div>
  )
}
