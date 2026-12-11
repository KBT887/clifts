import { useId, useState, type FormEvent } from 'react'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { updateGymProfile, type GymProfile, type UnitSystem } from '../../db'

function parseWeight(raw: string): number {
  const trimmed = raw.trim()
  return trimmed === '' ? Number.NaN : Number(trimmed)
}

function WeightListEditor({
  label,
  unit,
  sizes,
  emptyText,
  placeholder,
  onSaveSizes,
  requireLegal,
}: {
  label: string
  unit: UnitSystem
  sizes: number[]
  emptyText: string
  placeholder: string
  onSaveSizes: (next: number[]) => Promise<void>
  requireLegal: RequireLegal
}) {
  const inputId = useId()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const commit = (next: number[], clearInput: boolean) => {
    setError(null)
    requireLegal(() => {
      setBusy(true)
      void onSaveSizes(next)
        .then(() => {
          if (clearInput) setDraft('')
        })
        .catch((e: unknown) => {
          setError(e instanceof Error ? e.message : 'Could not save weights.')
        })
        .finally(() => setBusy(false))
    })
  }

  const handleAdd = (e: FormEvent) => {
    e.preventDefault()
    const val = parseWeight(draft)
    commit([...sizes, val], true)
  }

  const handleRemove = (size: number) => {
    commit(
      sizes.filter((w) => w !== size),
      false,
    )
  }

  return (
    <div>
      <p className="t-strong">{label}</p>
      {sizes.length === 0 ? (
        <p className="mt-2 t-small text-muted">{emptyText}</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label={label}>
          {sizes.map((size) => (
            <li key={size}>
              <button
                type="button"
                disabled={busy}
                aria-label={`Remove ${size} ${unit}`}
                onClick={() => handleRemove(size)}
                className="press hover-surface inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-canvas pl-3.5 pr-3 t-strong disabled:opacity-40"
              >
                <span>{size}</span>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-muted">
                  <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleAdd} className="mt-3">
        <label htmlFor={inputId} className="block t-small text-muted">
          Add a size ({unit})
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              if (error) setError(null)
            }}
            placeholder={placeholder}
            autoComplete="off"
            className="h-12 min-w-0 flex-1 rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-body"
          />
          <Button type="submit" variant="small" disabled={busy}>
            Add
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
          {error}
        </p>
      )}
    </div>
  )
}

export function BarbellWeightsPanel({
  profile,
  unit,
  requireLegal,
  onBarDirtyChange,
}: {
  profile: GymProfile
  unit: UnitSystem
  requireLegal: RequireLegal
  onBarDirtyChange?: (dirty: boolean) => void
}) {
  const barInputId = useId()
  const savedBar = unit === 'lb' ? profile.barWeightLb : profile.barWeightKg
  const plates = unit === 'lb' ? profile.platesLb : profile.platesKg

  const [barDraft, setBarDraft] = useState<string | null>(null)
  const [barError, setBarError] = useState<string | null>(null)
  const [barSaved, setBarSaved] = useState(false)
  const [barBusy, setBarBusy] = useState(false)

  const displayBar = barDraft ?? String(savedBar)
  const barDirty = barDraft !== null && barDraft.trim() !== String(savedBar)

  const handleBarChange = (next: string) => {
    setBarDraft(next)
    if (barError) setBarError(null)
    if (barSaved) setBarSaved(false)
    onBarDirtyChange?.(next.trim() !== String(savedBar))
  }

  const handleBarSubmit = (e: FormEvent) => {
    e.preventDefault()
    setBarError(null)
    setBarSaved(false)
    const val = parseWeight(displayBar)
    requireLegal(() => {
      setBarBusy(true)
      const patch = unit === 'lb' ? { barWeightLb: val } : { barWeightKg: val }
      void updateGymProfile(profile.id, patch)
        .then(() => {
          setBarDraft(null)
          setBarSaved(true)
          onBarDirtyChange?.(false)
        })
        .catch((err: unknown) => {
          setBarError(err instanceof Error ? err.message : 'Could not save bar weight.')
        })
        .finally(() => setBarBusy(false))
    })
  }

  return (
    <div id="barbell-weights-editor" className="mt-2 flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <p className="t-small text-muted">
        Editing {unit} weights (switch units in Settings).
      </p>

      <form onSubmit={handleBarSubmit}>
        <label htmlFor={barInputId} className="block t-strong">
          Bar weight ({unit})
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id={barInputId}
            type="text"
            inputMode="decimal"
            value={displayBar}
            onChange={(e) => handleBarChange(e.target.value)}
            autoComplete="off"
            className="h-12 min-w-0 flex-1 rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-body"
          />
          <Button type="submit" variant="small" disabled={!barDirty || barBusy}>
            Save
          </Button>
        </div>
        {barSaved && (
          <p role="status" className="mt-1.5 t-small text-muted">
            Bar weight saved.
          </p>
        )}
        {barError && (
          <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
            {barError}
          </p>
        )}
      </form>

      <div className="border-t border-line pt-4">
        <WeightListEditor
          label={`Plate sizes (${unit}, per side)`}
          unit={unit}
          sizes={plates}
          emptyText="No plate sizes listed."
          placeholder={unit === 'lb' ? 'e.g. 1.25' : 'e.g. 0.5'}
          requireLegal={requireLegal}
          onSaveSizes={async (next) => {
            await updateGymProfile(profile.id, unit === 'lb' ? { platesLb: next } : { platesKg: next })
          }}
        />
      </div>
    </div>
  )
}

export function DumbbellWeightsPanel({
  profile,
  unit,
  requireLegal,
}: {
  profile: GymProfile
  unit: UnitSystem
  requireLegal: RequireLegal
}) {
  const sizes = unit === 'lb' ? profile.dumbbellWeightsLb : profile.dumbbellWeightsKg

  return (
    <div id="dumbbell-weights-editor" className="mt-2 flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <p className="t-small text-muted">
        Editing {unit} weights (switch units in Settings).
      </p>
      <WeightListEditor
        label={`Dumbbell sizes (${unit}, per hand)`}
        unit={unit}
        sizes={sizes}
        emptyText="No dumbbell sizes listed."
        placeholder={unit === 'lb' ? 'e.g. 12.5' : 'e.g. 7.5'}
        requireLegal={requireLegal}
        onSaveSizes={async (next) => {
          await updateGymProfile(profile.id, unit === 'lb' ? { dumbbellWeightsLb: next } : { dumbbellWeightsKg: next })
        }}
      />
    </div>
  )
}
