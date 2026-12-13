import { useId, useState, type FormEvent } from 'react'
import { DEFAULT_SETTINGS, getSettings, updateSettings, useLive, type HeightUnit } from '../../db'
import { BODY_KINDS, BODY_LABELS, bodySeries, bodyValueIn, byKind, changeSince, listBodyEntries, shortDate, unitFor, type BodyKind } from '../../db/bodyLog'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { inRange, type Range } from '../../lib/analytics'
import { cmToFeetInches, defaultHeightUnit, formatHeight, parseHeightCm } from '../../lib/height'
import { TrendChart } from '../progress/TrendChart'
import { BodyEntrySheet } from './BodyEntrySheet'
import { Photos } from './Photos'

const RANGES: readonly [Range, string][] = [['1M', '1M'], ['3M', '3M'], ['1Y', '1Y'], ['All', 'All']]
const LENGTHS = BODY_KINDS.filter((k) => k !== 'weight')
const FIELD = 'mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-num-m text-ink aria-[invalid=true]:border-ink'

function HeightSheet({
  open,
  onClose,
  initialCm,
  initialUnit,
  requireLegal,
}: {
  open: boolean
  onClose: () => void
  initialCm: number | null
  initialUnit: HeightUnit
  requireLegal: RequireLegal
}) {
  const ids = useId()
  const initialFtIn = initialCm !== null ? cmToFeetInches(initialCm) : null
  const [editUnit, setEditUnit] = useState<HeightUnit>(initialUnit)
  const [cmText, setCmText] = useState(initialCm !== null ? String(Number(initialCm.toFixed(1))) : '')
  const [feetText, setFeetText] = useState(initialFtIn ? String(initialFtIn.feet) : '')
  const [inchesText, setInchesText] = useState(initialFtIn ? String(initialFtIn.inches) : '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const switchUnit = (next: HeightUnit) => {
    if (next === editUnit) return
    const parsed =
      editUnit === 'cm'
        ? parseHeightCm({ unit: 'cm', cm: cmText })
        : parseHeightCm({ unit: 'ft_in', feet: feetText, inches: inchesText })
    if (!('error' in parsed) && !parsed.empty) {
      if (next === 'cm') {
        setCmText(String(Number(parsed.cm.toFixed(1))))
      } else {
        const { feet, inches } = cmToFeetInches(parsed.cm)
        setFeetText(String(feet))
        setInchesText(String(inches))
      }
    }
    setError(null)
    setEditUnit(next)
  }

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const parsed =
      editUnit === 'cm'
        ? parseHeightCm({ unit: 'cm', cm: cmText })
        : parseHeightCm({ unit: 'ft_in', feet: feetText, inches: inchesText })
    if ('error' in parsed) {
      setError(parsed.error)
      return
    }
    if (parsed.empty) {
      setError(editUnit === 'cm' ? 'Enter a height between 100 and 250 cm.' : 'Enter feet (3\u20138) and inches (0\u201311).')
      return
    }
    setError(null)
    setSaveError(null)
    const cm = parsed.cm
    requireLegal(() => {
      void (async () => {
        setBusy(true)
        try {
          await updateSettings({ heightCm: cm, heightUnit: editUnit })
          onClose()
        } catch {
          setSaveError('Height could not be saved. Try again.')
        } finally {
          setBusy(false)
        }
      })()
    })
  }

  const clear = () => {
    setError(null)
    setSaveError(null)
    requireLegal(() => {
      void (async () => {
        setBusy(true)
        try {
          await updateSettings({ heightCm: null, heightUnit: editUnit })
          onClose()
        } catch {
          setSaveError('Height could not be cleared. Try again.')
        } finally {
          setBusy(false)
        }
      })()
    })
  }

  return (
    <Sheet open={open} onClose={onClose} title="Height">
      <form onSubmit={submit} noValidate className="mt-3 flex flex-col gap-4">
        <Segmented
          label="Height unit"
          hideLabel
          className="mt-0"
          value={editUnit}
          options={[
            ['ft_in', 'ft / in'],
            ['cm', 'cm'],
          ]}
          onChange={switchUnit}
        />

        {editUnit === 'cm' ? (
          <div>
            <label htmlFor={`${ids}-cm`} className="block t-strong">
              Height (cm)
            </label>
            <input
              id={`${ids}-cm`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="180"
              value={cmText}
              onChange={(e) => {
                setCmText(e.target.value)
                setError(null)
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${ids}-error` : undefined}
              className={FIELD}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${ids}-ft`} className="block t-strong">
                Feet (ft)
              </label>
              <input
                id={`${ids}-ft`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="5"
                value={feetText}
                onChange={(e) => {
                  setFeetText(e.target.value)
                  setError(null)
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${ids}-error` : undefined}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor={`${ids}-in`} className="block t-strong">
                Inches (in)
              </label>
              <input
                id={`${ids}-in`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="11"
                value={inchesText}
                onChange={(e) => {
                  setInchesText(e.target.value)
                  setError(null)
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${ids}-error` : undefined}
                className={FIELD}
              />
            </div>
          </div>
        )}

        {error && (
          <p id={`${ids}-error`} role="alert" className="-mt-2 t-small text-ink">
            {error}
          </p>
        )}
        {saveError && (
          <p role="alert" className="rounded-xl border-[1.5px] border-ink bg-surface-2 px-3.5 py-2.5 t-small text-ink">
            {saveError}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={busy}>
            Save
          </Button>
          {initialCm !== null && (
            <Button variant="quiet" disabled={busy} onClick={clear}>
              Clear height
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  )
}

/** Body tab, Measurements view: body weight with its trend, then height and tape measurements. A plain log: no goals, no judgement. */
export function Measurements({ requireLegal }: { requireLegal: RequireLegal }) {
  const [now] = useState(() => Date.now())
  const [range, setRange] = useState<Range>('All')
  // The sheet is remounted on each open (n) so its form starts fresh; `open` stays separate so it can close in place.
  const [sheet, setSheet] = useState<{ kind: BodyKind; n: number } | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [heightSheetN, setHeightSheetN] = useState(0)
  const [heightSheetOpen, setHeightSheetOpen] = useState(false)
  const settings = useLive(() => getSettings().catch(() => DEFAULT_SETTINGS))
  const entries = useLive(() => listBodyEntries().catch(() => []), [])
  if (!settings || !entries) return null

  const unit = settings.unitSystem
  const heightCm = settings.heightCm ?? null
  const heightUnit = settings.heightUnit ?? defaultHeightUnit(unit)
  const groups = byKind(entries)
  const latest = groups.weight.at(-1)
  const shown = inRange(bodySeries(groups.weight, unit), range, now)
  const weightChange = changeSince(shown, unit)
  const openSheet = (kind: BodyKind) => {
    setSheet((s) => ({ kind, n: (s?.n ?? 0) + 1 }))
    setSheetOpen(true)
  }
  const openHeightSheet = () => {
    setHeightSheetN((n) => n + 1)
    setHeightSheetOpen(true)
  }

  return (
    <>
      <section className="satin-card mt-6 rounded-2xl border border-line bg-surface p-4" aria-labelledby="weight-title">
        <div className="flex min-h-10 items-center justify-between gap-3">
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
            <Segmented label="Chart range" hideLabel track="bg-canvas" className="mt-4" value={range} options={RANGES} onChange={setRange} />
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

      <section className="satin-card mt-4 rounded-2xl border border-line bg-surface p-4" aria-labelledby="measure-title">
        <h2 id="measure-title" className="t-title">
          Measurements
        </h2>
        <div className="mt-2 border-b border-line pb-2">
          <button
            type="button"
            onClick={openHeightSheet}
            data-testid="body-height-row"
            className="press hover-dim flex min-h-14 w-full items-center justify-between gap-3 py-1.5 text-left"
          >
            <span className="min-w-0">
              <span className="block t-strong text-ink">Height</span>
              <span className="block t-small text-muted">Body profile</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {heightCm !== null ? (
                <span className="t-num-m text-ink" data-testid="body-height-value">
                  {formatHeight(heightCm, heightUnit)}
                </span>
              ) : (
                <span className="t-small text-muted" data-testid="body-height-value">
                  Not logged
                </span>
              )}
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-muted">
                <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </button>
        </div>
        <ul className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {LENGTHS.map((kind) => {
            const list = groups[kind]
            const last = list.at(-1)
            const change = changeSince(bodySeries(list, unit), unitFor(kind, unit))
            return (
              <li key={kind}>
                <button
                  type="button"
                  onClick={() => openSheet(kind)}
                  className="press onb-info hover-dim flex min-h-[76px] w-full flex-col justify-between rounded-xl px-3 py-2.5 text-left"
                >
                  <span className="block t-small text-muted">{BODY_LABELS[kind]}</span>
                  {last ? (
                    <span className="mt-1 block">
                      <span className="block t-num-m text-ink">
                        {bodyValueIn(last, unit)} <span className="t-small font-normal text-muted">{unitFor(kind, unit)}</span>
                      </span>
                      {(change || last.date) && (
                        <span className="mt-0.5 block truncate text-[11px] leading-4 text-muted">
                          {change ?? shortDate(last.date)}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="mt-1 block t-small text-muted">Not logged</span>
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

      {heightSheetN > 0 && (
        <HeightSheet
          key={heightSheetN}
          open={heightSheetOpen}
          onClose={() => setHeightSheetOpen(false)}
          initialCm={heightCm}
          initialUnit={heightUnit}
          requireLegal={requireLegal}
        />
      )}
    </>
  )
}
