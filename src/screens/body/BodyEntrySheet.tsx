import { useId, useRef, useState, type FormEvent } from 'react'
import { BODY_LABELS, bodyValueIn, deleteBodyEntry, isPastDate, localDate, parseBodyInput, saveBodyEntry, shortDate, unitFor, type BodyEntry, type BodyKind } from '../../db/bodyLog'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { Sheet } from '../../components/Sheet'
import type { Unit } from '../../lib/units'

const HISTORY = 8
const FIELD = 'mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-body text-ink aria-[invalid=true]:border-ink'

/** Log one body weight or measurement, and edit or delete recent entries of that kind. */
export function BodyEntrySheet({
  kind,
  open,
  onClose,
  entries,
  system,
  requireLegal,
}: {
  kind: BodyKind
  open: boolean
  onClose: () => void
  entries: readonly BodyEntry[]
  system: Unit
  requireLegal: RequireLegal
}) {
  const ids = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const unit = unitFor(kind, system)
  const today = localDate()
  const [editing, setEditing] = useState<BodyEntry | null>(null)
  const [text, setText] = useState('')
  const [date, setDate] = useState(today)
  const [valueError, setValueError] = useState<string | null>(null)
  const [dateError, setDateError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const label = BODY_LABELS[kind]
  const [showAll, setShowAll] = useState(false)
  const newestFirst = [...entries].reverse()
  const recent = showAll ? newestFirst : newestFirst.slice(0, HISTORY)
  const older = newestFirst.length - recent.length

  const startEdit = (e: BodyEntry) => {
    setEditing(e)
    setText(String(bodyValueIn(e, system)))
    setDate(e.date)
    setValueError(null)
    setDateError(null)
    setConfirmId(null)
    inputRef.current?.focus()
  }
  const stopEdit = () => {
    setEditing(null)
    setText('')
    setDate(today)
    setValueError(null)
    setDateError(null)
  }

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const parsed = parseBodyInput(kind, text, unit)
    const dateOk = isPastDate(date)
    setValueError('error' in parsed ? parsed.error : null)
    setDateError(dateOk ? null : 'Pick today or an earlier day.')
    if ('error' in parsed || !dateOk) return
    // An edit that leaves the number as shown keeps what was first typed, in its own unit.
    const kept = editing && text.trim() === String(bodyValueIn(editing, system)) ? editing : null
    const input = {
      id: editing?.id,
      kind,
      date,
      typedValue: kept ? kept.typedValue : parsed.value,
      typedUnit: kept ? kept.typedUnit : unit,
    }
    requireLegal(() => {
      void (async () => {
        setBusy(true)
        try {
          await saveBodyEntry(input)
          onClose()
        } catch {
          setSaveError('This entry could not be saved. Try again.')
        } finally {
          setBusy(false)
        }
      })()
    })
  }

  const remove = (id: string) => {
    void (async () => {
      setBusy(true)
      try {
        await deleteBodyEntry(id)
        setConfirmId(null)
        if (editing?.id === id) stopEdit()
      } catch {
        setSaveError('This entry could not be deleted. Try again.')
      } finally {
        setBusy(false)
      }
    })()
  }

  return (
    <Sheet open={open} onClose={onClose} title={label}>
      <form onSubmit={submit} noValidate className="mt-3 flex flex-col gap-4">
        {editing && (
          <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-surface px-3.5">
            <span className="t-small">Editing the {shortDate(editing.date)} entry</span>
            <button type="button" onClick={stopEdit} className="press hover-dim -mr-2 min-h-12 px-2 t-strong text-muted">
              Cancel edit
            </button>
          </div>
        )}
        <div>
          <label htmlFor={`${ids}-value`} className="block t-strong">
            {label} ({unit})
          </label>
          <input
            ref={inputRef}
            id={`${ids}-value`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={valueError ? true : undefined}
            aria-describedby={valueError ? `${ids}-value-error` : undefined}
            className={`${FIELD} t-num-m`}
          />
          {valueError && (
            <p id={`${ids}-value-error`} className="mt-2 t-small text-ink">
              {valueError}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${ids}-date`} className="block t-strong">
            Date
          </label>
          <input
            id={`${ids}-date`}
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? `${ids}-date-error` : undefined}
            className={FIELD}
          />
          {dateError && (
            <p id={`${ids}-date-error`} className="mt-2 t-small text-ink">
              {dateError}
            </p>
          )}
        </div>
        {saveError && (
          <p role="alert" className="rounded-xl border-[1.5px] border-ink bg-surface-2 px-3.5 py-2.5 t-small text-ink">
            {saveError}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {editing ? 'Save changes' : 'Save'}
        </Button>
      </form>

      {recent.length > 0 && (
        <section className="mt-6" aria-labelledby={`${ids}-history`}>
          <h3 id={`${ids}-history`} className="t-strong">
            {showAll ? 'All entries' : 'Recent entries'}
          </h3>
          <ul className="mt-1">
            {recent.map((e) => {
              const shown = `${shortDate(e.date)}, ${bodyValueIn(e, system)} ${unit}`
              return (
                <li key={e.id} className="border-b border-line py-1.5">
                  {confirmId === e.id ? (
                    <div className="flex min-h-12 flex-wrap items-center justify-between gap-2">
                      <span className="t-strong">Delete {shown}?</span>
                      <span className="flex gap-2">
                        <Button variant="small" disabled={busy} onClick={() => remove(e.id)}>
                          Delete
                        </Button>
                        <button type="button" onClick={() => setConfirmId(null)} className="press hover-dim min-h-12 rounded-xl px-3 t-strong text-muted">
                          Keep
                        </button>
                      </span>
                    </div>
                  ) : (
                    <div className="flex min-h-12 items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="t-num-m">{bodyValueIn(e, system)}</span> <span className="t-small text-muted">{unit}</span>
                        <span className="ml-2 t-small text-muted">{shortDate(e.date)}</span>
                      </span>
                      <span className="flex shrink-0 gap-1">
                        <button type="button" aria-label={`Edit ${shown}`} onClick={() => startEdit(e)} className="press hover-dim min-h-12 rounded-xl px-3 t-strong">
                          Edit
                        </button>
                        <button type="button" aria-label={`Delete ${shown}`} onClick={() => setConfirmId(e.id)} className="press hover-dim min-h-12 rounded-xl px-3 t-strong text-muted">
                          Delete
                        </button>
                      </span>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {(older > 0 || (showAll && newestFirst.length > HISTORY)) && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className="press hover-dim mt-1 min-h-12 w-full rounded-xl px-3 t-strong text-muted"
            >
              {showAll ? 'Show fewer' : `Show older (${older})`}
            </button>
          )}
        </section>
      )}
    </Sheet>
  )
}
