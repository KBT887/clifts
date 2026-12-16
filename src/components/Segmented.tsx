import type { CSSProperties } from 'react'

/** One-of-N choice as a row of pressed/unpressed buttons. `hideLabel` keeps the label for screen readers only. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  hideLabel = false,
  className = 'mt-3',
  track = 'bg-canvas',
}: {
  label: string
  value: T
  options: readonly [T, string][]
  onChange: (v: T) => void
  hideLabel?: boolean
  className?: string
  /** Track colour class: canvas inside a sheet, surface on a page. */
  track?: string
}) {
  const index = options.findIndex(([v]) => v === value)
  return (
    <div className={`@container ${className}`}>
      {!hideLabel && <p className="t-strong">{label}</p>}
      <div role="group" aria-label={label} className={`${hideLabel ? '' : 'mt-2 '}relative grid auto-cols-fr grid-flow-col gap-1 rounded-xl p-1 ${track}`}>
        {index >= 0 && (
          <span
            aria-hidden="true"
            className="seg-thumb pointer-events-none absolute inset-y-1 left-1 rounded-[9px] bg-ink"
            style={{ '--n': options.length, '--i': index } as CSSProperties}
          />
        )}
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`press seg-label relative min-h-12 rounded-[9px] t-strong ${v === value ? 'text-on-ink' : 'hover-dim text-muted'}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}
