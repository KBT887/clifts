import type { Point } from '../../lib/analytics'
import { axisLabels } from './axisLabels'

const W = 340
const H = 180
const M = { l: 46, r: 14, t: 12, b: 30 }
const round1 = (n: number) => Math.round(n * 10) / 10

/** Hand-drawn trend line in flat Competition Emerald; hairline grid and mono labels, no chart library. */
export function TrendChart({
  points,
  unitLabel,
  label,
  noun = ['session', 'sessions'],
  plain = false,
  format = (v) => String(round1(v)),
}: {
  points: readonly Point[]
  unitLabel: string
  label: string
  noun?: readonly [string, string]
  /** Ink line and dots instead of emerald: for values where up or down is not better. */
  plain?: boolean
  /** How a value reads on the axis and in the description, e.g. seconds as "1:15". */
  format?: (value: number) => string
}) {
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
  const [firstLabel, lastLabel] = axisLabels(t0, last.t)
  const latest = unitLabel ? `${format(last.value)} ${unitLabel}`.trim() : format(last.value)

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.length} ${noun[points.length === 1 ? 0 : 1]}, latest ${latest}`} className="block h-auto w-full">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth="1" strokeDasharray="2 4" />
            <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className="fill-muted" fontSize="12" style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>
              {format(v)}
            </text>
          </g>
        ))}
        {points.length > 1 && <path d={path} fill="none" stroke={plain ? undefined : 'var(--emerald-dot)'} className={plain ? 'stroke-ink' : undefined} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />}
        {points.length <= 40 && points.slice(0, -1).map((p) => <circle key={p.t} cx={x(p.t)} cy={y(p.value)} r="2.25" className={plain ? 'fill-ink' : undefined} style={plain ? undefined : { fill: 'var(--emerald-dot)' }} />)}
        <circle cx={x(last.t)} cy={y(last.value)} r="4.5" style={plain ? undefined : { fill: 'var(--emerald-dot)' }} className={plain ? 'fill-ink' : undefined} stroke="var(--bg-canvas)" strokeWidth="1.5" />
        <text x={M.l} y={H - 8} className="fill-muted" fontSize="12" style={{ fontFamily: 'var(--font-mono)' }}>
          {firstLabel}
        </text>
        {span > 0 && (
          <text x={W - M.r} y={H - 8} textAnchor="end" className="fill-muted" fontSize="12" style={{ fontFamily: 'var(--font-mono)' }}>
            {lastLabel}
          </text>
        )}
      </svg>
      {points.length === 1 && (
        <p className="mt-1 t-small text-muted" data-testid="trend-empty">
          Log one more {noun[0]} to see a trend.
        </p>
      )}
    </>
  )
}
