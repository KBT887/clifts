import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { bumperPlateSpec, dumbbellSize } from '../../components/miniLoadMath'
import type { UndoAction } from '../../components/UndoToast'
import { updateGymProfile, type GymProfile, type UnitSystem } from '../../db'
import { DEFAULT_BAR, DEFAULT_PLATES } from '../../lib/plates'

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)

const DEFAULT_DUMBBELLS: Record<UnitSystem, readonly number[]> = {
  lb: range(5, 100, 5),
  kg: range(2.5, 50, 2.5),
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort((x, y) => x - y)
  const sb = [...b].sort((x, y) => x - y)
  return sa.every((n, i) => n === sb[i])
}

function parseWeight(raw: string): number {
  const trimmed = raw.trim()
  return trimmed === '' ? Number.NaN : Number(trimmed)
}

/** Studio-lit face-on competition bumper plate disc (matches MiniLoad's plate colours & 3D rubber/steel finish). */
function PlateDiscGlyph({ weight, unit }: { weight: number; unit: UnitSystem }) {
  const uid = useId()
  const gShade = `${uid}-sd`
  const gHub = `${uid}-hb`
  const spec = bumperPlateSpec(weight, unit)
  const r = spec.radius
  const innerLip = r - 2.1
  const hlR = r - 0.8

  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={gShade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="0.22" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="0.52" stopColor="#000" stopOpacity="0" />
          <stop offset="0.82" stopColor="#000" stopOpacity="0.22" />
          <stop offset="1" stopColor="#000" stopOpacity="0.42" />
        </linearGradient>
        <linearGradient id={gHub} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--hw-steel-mid)" />
          <stop offset="0.28" stopColor="var(--hw-steel-hi)" />
          <stop offset="0.62" stopColor="var(--hw-steel-mid)" />
          <stop offset="1" stopColor="var(--hw-steel-lo)" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12.7" r={r} fill="rgb(0 0 0 / 0.28)" />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill={`var(${spec.fillVar})`}
        stroke={spec.white ? 'var(--plate-white-edge)' : 'rgb(0 0 0 / 0.4)'}
        strokeWidth={spec.white ? 0.85 : 0.6}
      />
      <circle cx="12" cy="12" r={r} fill={`url(#${gShade})`} />
      {innerLip > spec.hubRadius + 1 && (
        <circle cx="12" cy="12" r={innerLip} fill="none" stroke="rgb(0 0 0 / 0.24)" strokeWidth="0.65" />
      )}
      <path
        d={`M${12 - hlR * 0.65} ${12 - hlR * 0.75}A${hlR} ${hlR} 0 0 1 ${12 + hlR * 0.65} ${12 - hlR * 0.75}`}
        fill="none"
        stroke="var(--hw-edge)"
        strokeWidth="0.7"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r={spec.hubRadius} fill={`url(#${gHub})`} stroke="var(--hw-groove)" strokeWidth="0.55" />
      <circle cx="12" cy="12" r="1.5" fill="var(--bg-canvas)" stroke="var(--hw-groove)" strokeWidth="0.45" />
    </svg>
  )
}

/** Studio-lit monochrome miniature urethane dumbbell glyph scaled to the pill's weight tier. */
function DumbbellChipGlyph({ weight, unit }: { weight: number; unit: UnitSystem }) {
  const uid = useId()
  const gSteel = `${uid}-st`
  const gRubber = `${uid}-rb`
  const dims = dumbbellSize(weight, unit)
  const scale = 0.48
  const headW = Math.round(dims.headW * scale * 10) / 10
  const headH = Math.round(dims.headH * scale * 10) / 10
  const bev = Math.round(dims.bev * scale * 10) / 10
  const cy = 8
  const top = cy - headH / 2
  const innerGap = 8.4
  const leftX = 12 - innerGap / 2 - headW
  const rightX = 12 + innerGap / 2
  const head = (x: number) => {
    const r = x + headW
    const b = top + headH
    return `M${x + bev} ${top}H${r - bev}L${r} ${top + bev}V${b - bev}L${r - bev} ${b}H${x + bev}L${x} ${b - bev}V${top + bev}Z`
  }

  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={gSteel} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--hw-steel-mid)" />
          <stop offset="0.28" stopColor="var(--hw-steel-hi)" />
          <stop offset="0.6" stopColor="var(--hw-steel-mid)" />
          <stop offset="1" stopColor="var(--hw-steel-lo)" />
        </linearGradient>
        <linearGradient id={gRubber} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--hw-rubber-rim)" />
          <stop offset="0.2" stopColor="var(--hw-rubber-hi)" />
          <stop offset="0.5" stopColor="var(--hw-rubber-mid)" />
          <stop offset="0.86" stopColor="var(--hw-rubber-lo)" />
          <stop offset="1" stopColor="var(--hw-rubber-rim)" />
        </linearGradient>
      </defs>
      <ellipse cx={leftX + headW / 2} cy={top + headH + 0.7} rx={headW * 0.55} ry="0.8" fill="rgb(0 0 0 / 0.28)" />
      <ellipse cx={rightX + headW / 2} cy={top + headH + 0.7} rx={headW * 0.55} ry="0.8" fill="rgb(0 0 0 / 0.28)" />
      <rect x={leftX + headW - 0.3} y="6.8" width={innerGap + 0.6} height="2.4" rx="0.6" fill={`url(#${gSteel})`} stroke="var(--hw-groove)" strokeWidth="0.4" />
      <rect x={leftX + headW} y="5.8" width="1.3" height="4.4" rx="0.4" fill={`url(#${gSteel})`} stroke="var(--hw-groove)" strokeWidth="0.35" />
      <rect x={rightX - 1.3} y="5.8" width="1.3" height="4.4" rx="0.4" fill={`url(#${gSteel})`} stroke="var(--hw-groove)" strokeWidth="0.35" />
      <path d={head(leftX)} fill={`url(#${gRubber})`} stroke="var(--hw-groove)" strokeWidth="0.5" />
      <path d={head(rightX)} fill={`url(#${gRubber})`} stroke="var(--hw-groove)" strokeWidth="0.5" />
      <line x1={leftX + bev} y1={top + 0.55} x2={leftX + headW - bev} y2={top + 0.55} stroke="var(--hw-edge)" strokeWidth="0.6" strokeLinecap="round" />
      <line x1={rightX + bev} y1={top + 0.55} x2={rightX + headW - bev} y2={top + 0.55} stroke="var(--hw-edge)" strokeWidth="0.6" strokeLinecap="round" />
    </svg>
  )
}

function WeightListEditor({
  label,
  itemLabel,
  unit,
  sizes,
  emptyText,
  placeholder,
  renderGlyph,
  onSaveSizes,
  onUndo,
  requireLegal,
}: {
  label: string
  itemLabel: string
  unit: UnitSystem
  sizes: number[]
  emptyText: string
  placeholder: string
  renderGlyph: (size: number) => ReactNode
  onSaveSizes: (next: number[]) => Promise<void>
  onUndo?: (action: UndoAction) => void
  requireLegal: RequireLegal
}) {
  const inputId = useId()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Undo runs later, after other edits may have landed; read the latest list, not the one captured at delete time.
  const sizesRef = useRef(sizes)
  useEffect(() => {
    sizesRef.current = sizes
  }, [sizes])

  const commit = (next: number[], clearInput: boolean, onSuccess?: () => void) => {
    setError(null)
    requireLegal(() => {
      setBusy(true)
      void onSaveSizes(next)
        .then(() => {
          if (clearInput) setDraft('')
          onSuccess?.()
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
      () => {
        onUndo?.({
          label: `Removed ${size} ${unit} ${itemLabel}.`,
          undo: async () => {
            // Put back only the removed size, so sizes added after the delete survive the undo.
            const current = sizesRef.current
            if (!current.includes(size)) await onSaveSizes([...current, size])
            return true
          },
        })
      },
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
                className="press hover-surface inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-canvas pl-2.5 pr-3 t-strong shadow-[inset_0_1px_0_var(--hw-edge)] disabled:opacity-40"
              >
                {renderGlyph(size)}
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
  onUndo,
}: {
  profile: GymProfile
  unit: UnitSystem
  requireLegal: RequireLegal
  onBarDirtyChange?: (dirty: boolean) => void
  onUndo?: (action: UndoAction) => void
}) {
  const barInputId = useId()
  const savedBar = unit === 'lb' ? profile.barWeightLb : profile.barWeightKg
  const plates = unit === 'lb' ? profile.platesLb : profile.platesKg

  const [barDraft, setBarDraft] = useState<string | null>(null)
  const [barError, setBarError] = useState<string | null>(null)
  const [barSaved, setBarSaved] = useState(false)
  const [barBusy, setBarBusy] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)

  const displayBar = barDraft ?? String(savedBar)
  const barDirty = barDraft !== null && barDraft.trim() !== String(savedBar)
  const isDefault = savedBar === DEFAULT_BAR[unit] && sameNumbers(plates, DEFAULT_PLATES[unit]) && !barDirty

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

  const handleResetDefaults = () => {
    setResetError(null)
    const prevBar = savedBar
    const prevPlates = [...plates]
    requireLegal(() => {
      setResetBusy(true)
      const patch =
        unit === 'lb'
          ? { barWeightLb: DEFAULT_BAR.lb, platesLb: [...DEFAULT_PLATES.lb] }
          : { barWeightKg: DEFAULT_BAR.kg, platesKg: [...DEFAULT_PLATES.kg] }
      void updateGymProfile(profile.id, patch)
        .then(() => {
          setBarDraft(null)
          setBarError(null)
          setBarSaved(false)
          onBarDirtyChange?.(false)
          onUndo?.({
            label: `Reset ${unit} barbell weights to defaults.`,
            undo: async () => {
              await updateGymProfile(
                profile.id,
                unit === 'lb' ? { barWeightLb: prevBar, platesLb: prevPlates } : { barWeightKg: prevBar, platesKg: prevPlates },
              )
              return true
            },
          })
        })
        .catch((err: unknown) => {
          setResetError(err instanceof Error ? err.message : 'Could not reset barbell weights.')
        })
        .finally(() => setResetBusy(false))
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
          itemLabel="plate"
          unit={unit}
          sizes={plates}
          emptyText="No plate sizes listed."
          placeholder={unit === 'lb' ? 'e.g. 1.25' : 'e.g. 0.5'}
          renderGlyph={(size) => <PlateDiscGlyph weight={size} unit={unit} />}
          onUndo={onUndo}
          requireLegal={requireLegal}
          onSaveSizes={async (next) => {
            await updateGymProfile(profile.id, unit === 'lb' ? { platesLb: next } : { platesKg: next })
          }}
        />
      </div>

      <div className="border-t border-line pt-3">
        <Button variant="quiet" disabled={isDefault || barBusy || resetBusy} onClick={handleResetDefaults}>
          Reset to defaults
        </Button>
        {resetError && (
          <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
            {resetError}
          </p>
        )}
      </div>
    </div>
  )
}

export function DumbbellWeightsPanel({
  profile,
  unit,
  requireLegal,
  onUndo,
}: {
  profile: GymProfile
  unit: UnitSystem
  requireLegal: RequireLegal
  onUndo?: (action: UndoAction) => void
}) {
  const sizes = unit === 'lb' ? profile.dumbbellWeightsLb : profile.dumbbellWeightsKg
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)
  const isDefault = sameNumbers(sizes, DEFAULT_DUMBBELLS[unit])

  const handleResetDefaults = () => {
    setResetError(null)
    const prevSizes = [...sizes]
    requireLegal(() => {
      setResetBusy(true)
      const patch =
        unit === 'lb'
          ? { dumbbellWeightsLb: [...DEFAULT_DUMBBELLS.lb] }
          : { dumbbellWeightsKg: [...DEFAULT_DUMBBELLS.kg] }
      void updateGymProfile(profile.id, patch)
        .then(() => {
          onUndo?.({
            label: `Reset ${unit} dumbbells to defaults.`,
            undo: async () => {
              await updateGymProfile(
                profile.id,
                unit === 'lb' ? { dumbbellWeightsLb: prevSizes } : { dumbbellWeightsKg: prevSizes },
              )
              return true
            },
          })
        })
        .catch((err: unknown) => {
          setResetError(err instanceof Error ? err.message : 'Could not reset dumbbell sizes.')
        })
        .finally(() => setResetBusy(false))
    })
  }

  return (
    <div id="dumbbell-weights-editor" className="mt-2 flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <p className="t-small text-muted">
        Editing {unit} weights (switch units in Settings).
      </p>
      <WeightListEditor
        label={`Dumbbell sizes (${unit}, per hand)`}
        itemLabel="dumbbell"
        unit={unit}
        sizes={sizes}
        emptyText="No dumbbell sizes listed."
        placeholder={unit === 'lb' ? 'e.g. 12.5' : 'e.g. 7.5'}
        renderGlyph={(size) => <DumbbellChipGlyph weight={size} unit={unit} />}
        onUndo={onUndo}
        requireLegal={requireLegal}
        onSaveSizes={async (next) => {
          await updateGymProfile(profile.id, unit === 'lb' ? { dumbbellWeightsLb: next } : { dumbbellWeightsKg: next })
        }}
      />
      <div className="border-t border-line pt-3">
        <Button variant="quiet" disabled={isDefault || resetBusy} onClick={handleResetDefaults}>
          Reset to defaults
        </Button>
        {resetError && (
          <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
            {resetError}
          </p>
        )}
      </div>
    </div>
  )
}
