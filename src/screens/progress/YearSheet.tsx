import { useEffect, useMemo, useState } from 'react'
import { listLoggedSetsBetween } from '../../db'
import type { Exercise, LoggedSet, Routine } from '../../db/schema'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { plannedPerWeek } from '../../lib/analytics'
import { monthName, yearFacts, yearSentences } from '../../lib/recap'
import type { Unit } from '../../lib/units'

const W = 340
const H = 150
const M = { l: 6, r: 6, t: 20, b: 26 }
const INITIALS = 'JFMAMJJASOND'

/** Workouts per month as twelve ink bars. The figure itself is described once, in words, for screen readers. */
function MonthBars({ months, year }: { months: readonly number[]; year: number }) {
  const max = Math.max(...months, 1)
  const slot = (W - M.l - M.r) / 12
  const barW = slot * 0.6
  const base = H - M.b
  const summary = `Workouts per month in ${year}: ${months.map((n, m) => `${monthName(m)} ${n}`).join(', ')}.`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="block h-auto w-full" data-testid="year-chart">
      <line x1={M.l} x2={W - M.r} y1={base} y2={base} className="stroke-line" strokeWidth="1" />
      {months.map((n, m) => {
        const cx = M.l + slot * m + slot / 2
        const h = (n / max) * (base - M.t)
        return (
          <g key={m} aria-hidden="true">
            {n > 0 && <rect x={cx - barW / 2} y={base - h} width={barW} height={h} rx="2" className="fill-ink" />}
            {n > 0 && (
              <text x={cx} y={base - h - 5} textAnchor="middle" className="fill-muted" fontSize="12" style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>
                {n}
              </text>
            )}
            <text x={cx} y={H - 8} textAnchor="middle" className="fill-muted" fontSize="12" style={{ fontFamily: 'var(--font-mono)' }}>
              {INITIALS[m]}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** The yearly page: plain sentences and one chart. Reads the year's sets each time the sheet opens, and again when workouts are added or removed. */
export function YearSheet({ open, onClose, years, dates, lifts, routines, unit }: { open: boolean; onClose: () => void; years: readonly number[]; dates: readonly string[]; lifts: readonly Exercise[]; routines: readonly Routine[]; unit: Unit }) {
  const [picked, setYear] = useState<number>()
  const year = picked !== undefined && years.includes(picked) ? picked : years[0]
  const [byYear, setByYear] = useState<ReadonlyMap<number, LoggedSet[]>>(() => new Map())
  // The workout list changes whenever a workout is logged, edited or deleted: that is the cue to read the year again.
  const stamp = `${dates.length}:${dates[0] ?? ''}:${dates.at(-1) ?? ''}`
  useEffect(() => {
    if (!open || year === undefined) return
    let live = true
    const from = new Date(year, 0, 1).toISOString()
    const to = new Date(year + 1, 0, 1).toISOString()
    listLoggedSetsBetween(from, to).then(
      (rows) => live && setByYear((prev) => new Map(prev).set(year, rows)),
      () => live && setByYear((prev) => (prev.has(year) ? prev : new Map(prev).set(year, []))),
    )
    return () => {
      live = false
    }
  }, [open, year, stamp])
  // Last read stays on screen while a fresh one loads, so reopening never flashes empty.
  const sets = year === undefined ? undefined : byYear.get(year)
  const facts = useMemo(() => (sets ? yearFacts({ year, dates, sets, lifts, unit, planned: plannedPerWeek(routines) }) : null), [sets, year, dates, lifts, unit, routines])
  const lines = useMemo(() => (facts ? yearSentences(facts, unit) : []), [facts, unit])

  return (
    <Sheet open={open} onClose={onClose} title={year === undefined ? 'Your year' : `Your ${year}`}>
      {years.length > 1 && <Segmented label="Year" hideLabel value={String(year)} options={years.map((y) => [String(y), String(y)] as [string, string])} onChange={(y) => setYear(Number(y))} className="mt-3" />}
      {!facts && open && (
        <p role="status" className="mt-4 t-body text-muted" data-testid="year-loading">
          Loading your year...
        </p>
      )}
      {facts && (
        <div className="mt-3 space-y-3 t-body" data-testid="year-recap">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <div className="pt-2">
            <p className="v32p-meta">Workouts per month</p>
            <MonthBars months={facts.months} year={year} />
          </div>
        </div>
      )}
    </Sheet>
  )
}
