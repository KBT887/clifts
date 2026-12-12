import { useState } from 'react'
import { getSettings, useLive } from '../../db'
import { BODY_KINDS, BODY_LABELS, bodySeries, bodyValueIn, byKind, changeSince, listBodyEntries, shortDate, unitFor, type BodyKind } from '../../db/bodyLog'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { Segmented } from '../../components/Segmented'
import { inRange, type Range } from '../../lib/analytics'
import { TrendChart } from '../progress/TrendChart'
import { BodyEntrySheet } from './BodyEntrySheet'
import { Photos } from './Photos'

const RANGES: readonly [Range, string][] = [['1M', '1M'], ['3M', '3M'], ['1Y', '1Y'], ['All', 'All']]
const LENGTHS = BODY_KINDS.filter((k) => k !== 'weight')

/** Body tab, Measurements view: body weight with its trend, then tape measurements. A plain log: no goals, no judgement. */
export function Measurements({ requireLegal }: { requireLegal: RequireLegal }) {
  const [now] = useState(() => Date.now())
  const [range, setRange] = useState<Range>('All')
  // The sheet is remounted on each open (n) so its form starts fresh; `open` stays separate so it can close in place.
  const [sheet, setSheet] = useState<{ kind: BodyKind; n: number } | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const unit = useLive(() => getSettings().then((s) => s.unitSystem, () => 'lb' as const))
  const entries = useLive(() => listBodyEntries().catch(() => []), [])
  if (!unit || !entries) return null

  const groups = byKind(entries)
  const latest = groups.weight.at(-1)
  const shown = inRange(bodySeries(groups.weight, unit), range, now)
  const weightChange = changeSince(shown, unit)
  const openSheet = (kind: BodyKind) => {
    setSheet((s) => ({ kind, n: (s?.n ?? 0) + 1 }))
    setSheetOpen(true)
  }

  return (
    <>
      <section className="mt-6" aria-labelledby="weight-title">
        <div className="flex min-h-12 items-center justify-between gap-3">
          <h2 id="weight-title" className="t-title">
            Body weight
          </h2>
          {latest && (
            <Button variant="small" aria-label="Log body weight" onClick={() => openSheet('weight')}>
              Log
            </Button>
          )}
        </div>
        {latest ? (
          <>
            <p className="mt-1" data-testid="body-weight-latest">
              <span className="t-num-xl">{bodyValueIn(latest, unit)}</span> <span className="t-strong text-muted">{unit}</span>
            </p>
            <p className="t-small text-muted">
              {shortDate(latest.date)}
              {weightChange && <> · {weightChange}</>}
            </p>
            <Segmented label="Chart range" hideLabel track="bg-surface" className="mt-4" value={range} options={RANGES} onChange={setRange} />
            {shown.length > 0 ? (
              <div className="mt-3">
                <TrendChart points={shown} unitLabel={unit} label="Body weight" noun={['entry', 'entries']} plain />
              </div>
            ) : (
              <p className="mt-4 t-body text-muted">No entries in this range.</p>
            )}
          </>
        ) : (
          <>
            <p className="mt-1 t-body text-muted">Log your body weight to see how it changes over time.</p>
            <Button className="mt-4" onClick={() => openSheet('weight')}>
              Log body weight
            </Button>
          </>
        )}
      </section>

      <section className="mt-8" aria-labelledby="measure-title">
        <h2 id="measure-title" className="t-title">
          Measurements
        </h2>
        <ul className="mt-2">
          {LENGTHS.map((kind) => {
            const list = groups[kind]
            const last = list.at(-1)
            const change = changeSince(bodySeries(list, unit), unitFor(kind, unit))
            return (
              <li key={kind} className="border-b border-line">
                <button type="button" onClick={() => openSheet(kind)} className="press hover-dim flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left">
                  <span className="min-w-0">
                    <span className="block t-strong">{BODY_LABELS[kind]}</span>
                    {last && (
                      <span className="block t-small text-muted">
                        {shortDate(last.date)}
                        {change && <> · {change}</>}
                      </span>
                    )}
                  </span>
                  {last ? (
                    <span className="shrink-0 t-num-m">
                      {bodyValueIn(last, unit)} <span className="t-small text-muted">{unitFor(kind, unit)}</span>
                    </span>
                  ) : (
                    <span className="shrink-0 t-small text-muted">Not logged</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <p className="mt-6 t-small text-muted">Stays on this phone.</p>

      <Photos requireLegal={requireLegal} />

      {sheet && (
        <BodyEntrySheet
          key={sheet.n}
          kind={sheet.kind}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          entries={groups[sheet.kind]}
          system={unit}
          requireLegal={requireLegal}
        />
      )}
    </>
  )
}
