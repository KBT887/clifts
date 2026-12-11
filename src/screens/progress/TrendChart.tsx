import type { Point } from '../../lib/analytics'

const W = 340
const H = 180
const M = { l: 46, r: 14, t: 12, b: 30 }
const date = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' })

/** Hand-drawn trend line. Ink on the page background, grey grid; no colour, no chart library. */
export function TrendChart({ points, unitLabel, label }: { points: readonly Point[]; unitLabel: string; label: string }) {
  const vals = points.map((p) => p.value)
  const lo = Math.floor(Math.min(...vals))
  const hi = Math.max(Math.ceil(Math.max(...vals)), lo + 1)
  const t0 = points[0].t
  const span = points[points.length - 1].t - t0
  const x = (t: number) => (span === 0 ? (M.l + W - M.r) / 2 : M.l + ((t - t0) / span) * (W - M.l - M.r))
  const y = (v: number) => H - M.b - ((v - lo) / (hi - lo)) * (H - M.t - M.b)
  const ticks = [lo, (lo + hi) / 2, hi]
  const last = points[points.length - 1]
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.value).toFixed(1)}`).join('')

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.length} ${points.length === 1 ? 'session' : 'sessions'}, latest ${last.value} ${unitLabel}`} className="block h-auto w-full">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth="1" />
          <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className="fill-muted" fontSize="11" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(v * 10) / 10}
          </text>
        </g>
      ))}
      {points.length > 1 && <path d={path} fill="none" className="stroke-ink" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      {points.length <= 40 && points.slice(0, -1).map((p) => <circle key={p.t} cx={x(p.t)} cy={y(p.value)} r="2.5" className="fill-ink" />)}
      <circle cx={x(last.t)} cy={y(last.value)} r="4.5" className="fill-ink" />
      <text x={M.l} y={H - 8} className="fill-muted" fontSize="11">
        {date.format(t0)}
      </text>
      {span > 0 && (
        <text x={W - M.r} y={H - 8} textAnchor="end" className="fill-muted" fontSize="11">
          {date.format(last.t)}
        </text>
      )}
    </svg>
  )
}
