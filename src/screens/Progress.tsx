import { useMemo, useState } from 'react'
import '../styles/v32-progress.css'
import { getSettings, listLifts, listLoggedSetsSince, listRoutines, useLive } from '../db'
import { listLiftSets, listLiftsWithHistory, listWorkoutDates } from '../db/history'
import { Segmented } from '../components/Segmented'
import { StreakCard } from '../components/StreakCard'
import { VolumeBar } from '../components/VolumeBar'
import { LiftGlyph } from './progress/LiftGlyph'
import { formatSets } from '../lib/formatSets'
import { MUSCLES } from '../data/muscles'
import { chartMetric, inRange, type ChartMetric, liftPrs, liftSeries, lowerIsBetter, streakNote, weeklyStreak, type Range } from '../lib/analytics'
import { formatSeconds } from '../lib/timed'
import { weeklyVolume } from '../lib/volume'
import { dayIndex, weekStart } from '../lib/week'
import { StrengthRatio } from './progress/StrengthRatio'
import { TrendChart } from './progress/TrendChart'
import { WeekRecap } from './progress/WeekRecap'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const RANGES: readonly [Range, string][] = [['1M', '1M'], ['3M', '3M'], ['1Y', '1Y'], ['All', 'All']]
const RANGE_WORDS: Record<Range, string> = { '1M': 'in 1 month', '3M': 'in 3 months', '1Y': 'in 1 year', All: 'overall' }
const VIEWS: readonly ['chart' | 'table', string][] = [['chart', 'Chart'], ['table', 'Table']]
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

const METRIC_TEXT = (metric: ChartMetric, unit: string) =>
  metric === 'seconds'
    ? 'Longest hold, best set each session'
    : metric === 'e1rm'
      ? `Estimated one-rep max (${unit}), best set each session`
      : metric === 'weight'
        ? `Heaviest weight (${unit}), best set each session. Over 12 reps, so no one-rep max estimate`
        : metric === 'assistance'
          ? `Assistance (${unit}), lowest each session. Lower is better`
          : 'Most reps in a set each session'
const TABLE_HEAD = (metric: ChartMetric, unit: string) =>
  metric === 'e1rm' ? `Est. 1RM (${unit})` : metric === 'seconds' ? 'Hold' : metric === 'weight' ? `Weight (${unit})` : metric === 'assistance' ? `Assist (${unit})` : 'Reps'

/** Header link: slides down to the weekly recap section. */
function jumpToRecaps() {
  const el = document.getElementById('recap-title')
  if (!el) return
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
  el.parentElement?.querySelector('button')?.focus({ preventScroll: true })
}

/** Progress tab: weekly streak, one lift's trend and records, and this week's sets per muscle. */
export function Progress() {
  const [monday] = useState(() => weekStart())
  const [picked, setPicked] = useState<string>()
  const [now] = useState(() => Date.now())
  const [range, setRange] = useState<Range>('All')
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const unit = useLive(() => getSettings().then((s) => s.unitSystem))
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
  const metric = useMemo(() => (lift ? chartMetric(lift, sets ?? []) : 'e1rm'), [lift, sets])
  const series = useMemo(() => (lift && sets && unit ? liftSeries(sets, lift, unit, metric) : []), [lift, sets, unit, metric])
  const shown = useMemo(() => inRange(series, range, now), [series, range, now])
  const prs = useMemo(() => (lift && sets && unit ? liftPrs(sets, lift, unit) : []), [lift, sets, unit])
  const volume = useMemo(() => weeklyVolume(routines ?? [], lifts ?? [], weekSets ?? [], monday).filter((v) => v.done > 0 || v.target > 0), [routines, lifts, weekSets, monday])
  const barMax = Math.max(...volume.map((v) => v.done), 1)

  if (!history || !dates || !streak || !unit) return <div className="v32-progress px-6 pt-4"><h1 className="t-display">Progress</h1></div>
  if (history.length === 0) {
    return (
      <div className="v32-progress px-6 pt-4 pb-8">
        <h1 className="t-display">Progress</h1>
        <p className="mt-4 t-body text-muted">Finish a workout and your progress shows up here.</p>
      </div>
    )
  }

  const unitLabel = metric === 'seconds' ? 'sec' : metric === 'reps' ? 'reps' : unit
  const latest = (shown.length > 0 ? shown : series).at(-1)
  const change = shown.length > 1 ? Math.round((shown[shown.length - 1].value - shown[0].value) * 10) / 10 : null
  // Less assistance is the gain on an assisted lift, so its delta reads as progress when it falls.
  const improved = change !== null && (lowerIsBetter(metric) ? change < 0 : change > 0)
  const changeText = change === null ? '' : metric === 'seconds' ? `${change > 0 ? '+' : change < 0 ? '−' : ''}${formatSeconds(Math.abs(change))}` : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)} ${unitLabel}`
  const hasRecords = prs.length > 0
  const bigValue = latest ? (metric === 'seconds' ? formatSeconds(latest.value) : String(latest.value)) : ''

  return (
    <div className="v32-progress px-6 pt-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h1 className="t-display">Progress</h1>
        <button type="button" onClick={jumpToRecaps} className="v32-link press -mr-3 inline-flex min-h-12 shrink-0 items-center gap-1 px-3 t-strong whitespace-nowrap">
          Recaps
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.5L10.5 8L6 12.5" /></svg>
        </button>
      </div>

      <div className="pane-2 mt-4">
        <section className="min-w-0" aria-labelledby="lift-title">
          <h2 id="lift-title" className="sr-only">Lift</h2>
          <div className="v32-picker">
            <LiftGlyph lift={lift} />
            {/* The visible name wraps instead of truncating; the real select sits invisibly on top of it. */}
            <div className="v32-picker-field">
              <span className="v32-picker-name" aria-hidden="true">{lift?.name ?? exerciseId}</span>
              <select aria-label="Lift" value={exerciseId} onChange={(e) => setPicked(e.target.value)} className="v32-picker-select">
                {history.map((id) => (
                  <option key={id} value={id}>
                    {lifts?.find((l) => l.id === id)?.name ?? id}
                  </option>
                ))}
              </select>
            </div>
            <svg className="v32-picker-chev" width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 6L8 10.5L12.5 6" /></svg>
          </div>

          {lift && (series.length > 0 || hasRecords) ? (
            <>
              {series.length > 0 ? (
                <>
                  <p className="v32p-meta mt-5">{METRIC_TEXT(metric, unit)}</p>
                  <div className="mt-1 flex flex-wrap items-end justify-between gap-x-2 gap-y-3">
                    <div className="min-w-0">
                      <p className="flex items-baseline gap-1.5" data-testid="progress-headline">
                        <span className="v32-big">{bigValue}</span>
                        {metric !== 'seconds' && <span className="v32-big-unit">{unitLabel}</span>}
                      </p>
                      {change !== null && (
                        <p className={`mt-1 t-strong ${improved ? 'v32-up' : 'text-muted'}`}>
                          {changeText} {RANGE_WORDS[range]}
                        </p>
                      )}
                    </div>
                    <Segmented label="Chart or table" hideLabel track="bg-surface" className="w-40 max-w-full shrink-0" value={view} options={VIEWS} onChange={setView} />
                  </div>

                  {shown.length > 0 ? (
                    view === 'chart' ? (
                      <div className="mt-4">
                        <TrendChart points={shown} unitLabel={metric === 'seconds' ? '' : unitLabel} label={lift.name} format={metric === 'seconds' ? (v) => formatSeconds(v) : undefined} />
                      </div>
                    ) : (
                      <table className="v32-table mt-4" data-testid="progress-table">
                        <caption className="sr-only">{lift.name}, one row per session</caption>
                        <thead>
                          <tr><th scope="col">Date</th><th scope="col">{TABLE_HEAD(metric, unit)}</th></tr>
                        </thead>
                        <tbody>
                          {[...shown].reverse().map((p) => (
                            <tr key={p.t}>
                              <td>{day.format(p.t)}</td>
                              <td>{metric === 'seconds' ? formatSeconds(p.value) : p.value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )
                  ) : (
                    <p className="mt-4 t-body text-muted">No sessions in this range.</p>
                  )}

                  <Segmented label="Chart range" hideLabel track="bg-surface" className="mt-4" value={range} options={RANGES} onChange={setRange} />
                  <p className="mt-3 flex items-baseline justify-between gap-3 t-small text-muted">
                    <span>Working sets only</span>
                    {latest && <span className="text-ink">Last session {shortDay.format(latest.t)}</span>}
                  </p>
                </>
              ) : (
                <p className="mt-5 t-body text-muted">Not enough sets to chart yet. Your records are below.</p>
              )}

              <ul className="mt-3 border-t border-line" data-testid="progress-records">
                {prs.map((p) => (
                  <li key={p.label} className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-3">
                    <span className="min-w-0">
                      <span className="block t-title">{p.label}</span>
                      <span className="block t-small text-muted">{p.detail} on {day.format(p.at)}</span>
                    </span>
                    <span className="v32-record tabular-nums">{p.suffix === 's' ? formatSeconds(p.value) : `${p.value} ${p.suffix}`}</span>
                  </li>
                ))}
              </ul>
              <StrengthRatio lift={lift} e1rm={prs.find((p) => p.label === 'Best e1RM')?.value} unit={unit} />
            </>
          ) : (
            <p className="mt-4 t-body text-muted">No working sets logged for this lift yet.</p>
          )}
        </section>

        <div className="mt-8 min-w-0">
          <section aria-labelledby="streak-title">
            <StreakCard streak={streak} todayIndex={todayIdx} headingId="streak-title" note={streakNote(streak)} testId="progress-streak" />
          </section>

          <section className="mt-8" aria-labelledby="sets-title">
            <h2 id="sets-title" className="t-title">Sets this week</h2>
            {volume.length === 0 ? (
              <p className="mt-2 t-body text-muted">No sets logged this week.</p>
            ) : (
              <ul className="mt-2 border-t border-line">
                {volume.map((v) => (
                  <li key={v.muscle} className="flex min-h-14 items-center gap-3 border-b border-line py-2">
                    <span className="min-w-0 flex-1 t-strong">{MUSCLES.find((m) => m.id === v.muscle)?.name}</span>
                    <VolumeBar done={v.done} target={v.target > 0 ? v.target : barMax} />
                    <span className="v32p-mono min-w-14 shrink-0 text-right whitespace-nowrap" aria-label={v.target > 0 ? `${formatSets(v.done)} of ${formatSets(v.target)} sets` : `${formatSets(v.done)} sets`}>
                      {v.target > 0 ? `${formatSets(v.done)}/${formatSets(v.target)}` : formatSets(v.done)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <WeekRecap lifts={lifts ?? []} routines={routines ?? []} dates={dates} unit={unit} />
        </div>
      </div>
    </div>
  )
}
