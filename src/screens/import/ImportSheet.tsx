import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../components/Button'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { MUSCLES, type MuscleId } from '../../data/muscles'
import { getSettings, listLifts, useLive } from '../../db'
import { importWorkouts, type ImportResult, type LiftChoice } from '../../db/importer'
import type { Exercise } from '../../db/schema'
import { makeMatcher, nameKey, searchLifts } from '../../lib/import/match'
import { parseImportCsv, type ParseResult } from '../../lib/import/parse'
import type { Unit } from '../../lib/units'

type Parsed = Extract<ParseResult, { ok: true }>
type Step = 'pick' | 'preview' | 'map' | 'saving' | 'done'

const MAX_BYTES = 50 * 1024 * 1024
const n = (x: number) => x.toLocaleString()
const count = (x: number, word: string) => `${n(x)} ${word}${x === 1 ? '' : 's'}`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const fieldClass = 'h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body text-ink placeholder:text-muted'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-line py-3">
      <dt className="t-body text-muted">{label}</dt>
      <dd className="text-right t-strong tabular-nums">{children}</dd>
    </div>
  )
}

function MapRow({ name, sets, choice, lifts, onChoose }: { name: string; sets: number; choice: LiftChoice | undefined; lifts: readonly Exercise[]; onChoose: (c: LiftChoice) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const muscleId = useId()
  const pick = (c: LiftChoice) => {
    onChoose(c)
    setOpen(false)
  }
  const status = !choice
    ? 'Not matched yet'
    : choice.kind === 'skip'
      ? 'Skipped'
      : choice.kind === 'new'
        ? `New lift · ${MUSCLES.find((m) => m.id === choice.primaryMuscle)?.name}`
        : `→ ${lifts.find((l) => l.id === choice.exerciseId)?.name ?? 'Lift'}`
  return (
    <li className="border-t border-line py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="t-strong break-words">{name}</p>
          <p className="t-small text-muted tabular-nums">
            {count(sets, 'set')} · {status}
          </p>
        </div>
        <Button variant="small" className="shrink-0" aria-expanded={open} aria-label={`${choice ? 'Change' : 'Choose'} for ${name}`} onClick={() => setOpen(!open)}>
          {open ? 'Close' : choice ? 'Change' : 'Choose'}
        </Button>
      </div>
      {open && (
        <div className="mt-3 flex flex-col gap-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a lift" aria-label={`Find a lift for ${name}`} className={fieldClass} />
          {searchLifts(lifts, query).map((l) => (
            <button key={l.id} type="button" onClick={() => pick({ kind: 'lift', exerciseId: l.id })} className="press hover-surface min-h-12 rounded-xl px-3 text-left t-body">
              {l.name}
            </button>
          ))}
          <label htmlFor={muscleId} className="mt-2 block t-strong">
            Or add it as a new lift. Main muscle:
          </label>
          <select id={muscleId} value="" onChange={(e) => pick({ kind: 'new', primaryMuscle: e.target.value as MuscleId })} className={fieldClass}>
            <option value="" disabled>
              Pick a muscle
            </option>
            {MUSCLES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <Button variant="quiet" onClick={() => pick({ kind: 'skip' })}>
            Skip these sets
          </Button>
        </div>
      )}
    </li>
  )
}

function ImportContent({
  onDone,
  onBackChange,
}: {
  onDone: () => void
  onBackChange?: (back: (() => void) | undefined) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const lifts = useLive(() => listLifts(), [])
  const [step, setStep] = useState<Step>('pick')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [unit, setUnit] = useState<Unit>('lb')
  const [halve, setHalve] = useState<'each' | 'pair'>('each')
  const [choices, setChoices] = useState<Record<string, LiftChoice>>({})
  const [result, setResult] = useState<ImportResult | null>(null)

  useEffect(() => {
    if (!onBackChange) return
    if (step === 'map') onBackChange(() => setStep('preview'))
    else if (step === 'preview') onBackChange(() => setStep('pick'))
    else onBackChange(undefined)
  }, [step, onBackChange])

  useEffect(() => () => onBackChange?.(undefined), [onBackChange])

  useEffect(() => {
    void getSettings().then((s) => setUnit(s.unitSystem))
  }, [])

  const summary = useMemo(() => {
    if (!parsed || !lifts) return null
    const match = makeMatcher(lifts)
    const byId = new Map(lifts.map((l) => [l.id, l]))
    const unmatched = new Map<string, { name: string; sets: number }>()
    const matched = new Set<string>()
    let sets = 0
    let dumbbell = false
    for (const w of parsed.workouts) {
      for (const s of w.sets) {
        sets++
        const id = match(s.exerciseName)
        if (id) {
          matched.add(id)
          if (byId.get(id)?.equipment === 'dumbbell') dumbbell = true
          continue
        }
        const key = nameKey(s.exerciseName)
        const u = unmatched.get(key)
        if (u) u.sets++
        else unmatched.set(key, { name: s.exerciseName, sets: 1 })
      }
    }
    return { sets, matched: matched.size, unmatched: [...unmatched.entries()], dumbbell }
  }, [parsed, lifts])

  async function onFile(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = ''
    if (!file) return
    setError(null)
    if (file.size > MAX_BYTES) return setError('This file is over 50 MB. Export a CSV from Strong or Hevy and pick that.')
    setReading(true)
    const r = await parseImportCsv(await file.text().catch(() => ''))
    setReading(false)
    if (!r.ok) return setError(r.error)
    setParsed(r)
    setChoices({})
    setStep('preview')
  }

  async function runImport() {
    if (!parsed) return
    setError(null)
    setStep('saving')
    try {
      setResult(await importWorkouts({ format: parsed.format, workouts: parsed.workouts, unknownUnit: unit, halveDumbbells: halve === 'pair', choices }))
      setStep('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The import failed. Nothing was saved.')
      setStep(summary?.unmatched.length ? 'map' : 'preview')
    }
  }

  const left = summary ? summary.unmatched.filter(([key]) => !choices[key]).length : 0
  const skippedRows = parsed ? parsed.skipped : null
  const skippedTotal = skippedRows ? skippedRows.cardio + skippedRows.noReps + skippedRows.restTimer + skippedRows.unreadable : 0

  return (
    <div className="flex min-h-[calc(var(--app-h)-120px)] flex-col">
      <div className="flex-1 pb-4">
        {step === 'pick' && (
          <>
            <p className="mt-2 t-body text-muted">
              In Strong or Hevy, export your workouts as a CSV file, then pick it here. Your file stays on this device.
            </p>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden data-testid="csv-file" onChange={(e) => void onFile(e.target.files?.[0])} />
          </>
        )}

        {step === 'preview' && parsed && summary && (
          <>
            <dl className="mt-3">
              <Row label="From">{parsed.format === 'strong' ? 'Strong' : 'Hevy'}</Row>
              <Row label="Dates">
                {day(parsed.workouts[0].startedAt)} – {day(parsed.workouts[parsed.workouts.length - 1].startedAt)}
              </Row>
              <Row label="Workouts">{n(parsed.workouts.length)}</Row>
              <Row label="Sets">{n(summary.sets)}</Row>
              <Row label="Lifts matched">{n(summary.matched)}</Row>
              {summary.unmatched.length > 0 && <Row label="Lifts to match">{n(summary.unmatched.length)}</Row>}
              {skippedTotal > 0 && skippedRows && (
                <Row label="Rows left out">
                  <span className="block">{n(skippedTotal)}</span>
                  <span className="block t-small font-normal text-muted">
                    {[
                      skippedRows.restTimer && `${n(skippedRows.restTimer)} rest timers`,
                      skippedRows.cardio && `${n(skippedRows.cardio)} cardio`,
                      skippedRows.noReps && `${n(skippedRows.noReps)} with no reps`,
                      skippedRows.unreadable && `${n(skippedRows.unreadable)} unreadable`,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </Row>
              )}
            </dl>
            {parsed.unitUnknown && (
              <Segmented label="Weights in this file are in" value={unit} options={[['lb', 'lb'], ['kg', 'kg']]} onChange={setUnit} className="mt-5" />
            )}
            {summary.dumbbell && (
              <Segmented
                label="Dumbbell weights were logged"
                value={halve}
                options={[
                  ['each', 'Per dumbbell'],
                  ['pair', 'As a pair (÷ 2)'],
                ]}
                onChange={setHalve}
                className="mt-5"
              />
            )}
          </>
        )}

        {step === 'map' && summary && lifts && (
          <>
            <p className="mt-2 t-body text-muted">These names are not in your lift list. Match each one, add it as a new lift, or skip it.</p>
            <ul className="mt-3">
              {summary.unmatched.map(([key, u]) => (
                <MapRow key={key} name={u.name} sets={u.sets} choice={choices[key]} lifts={lifts} onChoose={(c) => setChoices((prev) => ({ ...prev, [key]: c }))} />
              ))}
            </ul>
          </>
        )}

        {step === 'saving' && (
          <p role="status" className="mt-4 t-body">
            Importing…
          </p>
        )}

        {step === 'done' && result && (
          <div role="status" className="mt-4 flex flex-col gap-2 t-body tabular-nums">
            <p className="t-title">
              Imported {count(result.workoutsAdded, 'workout')} and {count(result.setsAdded, 'set')}.
            </p>
            {result.duplicates > 0 && <p className="text-muted">{count(result.duplicates, 'workout')} already here, left as they are.</p>}
            {result.setsSkipped > 0 && (
              <p className="text-muted">
                {count(result.setsSkipped, 'set')} left out because the weight was too heavy to log.
              </p>
            )}
            {result.workoutsSkipped > 0 && (
              <p className="text-muted">
                {count(result.workoutsSkipped, 'workout')} had no sets left and {result.workoutsSkipped === 1 ? 'was' : 'were'} not imported.
              </p>
            )}
            {result.liftsCreated > 0 && <p className="text-muted">Added {count(result.liftsCreated, 'new lift')}.</p>}
            {result.targetsSeeded > 0 && <p className="text-muted">Next weights set for {count(result.targetsSeeded, 'lift')}, from the last 2 workouts of each.</p>}
          </div>
        )}

        {(error || reading) && (
          <p role={error ? 'alert' : 'status'} className="mt-4 rounded-xl border-[1.5px] border-line-strong bg-surface px-3 py-2.5 t-small text-ink">
            {error ?? 'Reading the file…'}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] flex flex-col gap-2 border-t border-line bg-canvas px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
        {step === 'pick' && (
          <Button disabled={reading} onClick={() => fileRef.current?.click()}>
            Choose CSV file
          </Button>
        )}
        {step === 'preview' && summary && (
          <>
            <Button onClick={() => (summary.unmatched.length ? setStep('map') : void runImport())}>
              {summary.unmatched.length ? `Match ${count(summary.unmatched.length, 'lift')}` : 'Import'}
            </Button>
            <Button variant="quiet" onClick={() => setStep('pick')}>
              Pick another file
            </Button>
          </>
        )}
        {step === 'map' && (
          <>
            <Button disabled={left > 0} onClick={() => void runImport()}>
              {left > 0 ? `Choose for ${left} more` : 'Import'}
            </Button>
            <Button variant="quiet" onClick={() => setStep('preview')}>
              Back
            </Button>
          </>
        )}
        {step === 'done' && <Button onClick={onDone}>Done</Button>}
      </div>
    </div>
  )
}

/** Strong / Hevy CSV import. Callers open it only after the legal clickwrap (`requireLegal`). */
export function ImportSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone?: () => void }) {
  const [stepBack, setStepBack] = useState<(() => void) | undefined>(undefined)
  const registerStepBack = useCallback((fn: (() => void) | undefined) => {
    setStepBack(() => fn)
  }, [])
  return (
    <Sheet open={open} onClose={onClose} onBack={stepBack} title="Import from Strong or Hevy" full>
      {open && <ImportContent onDone={onDone ?? onClose} onBackChange={registerStepBack} />}
    </Sheet>
  )
}
