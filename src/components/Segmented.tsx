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
  return (
    <div className={className}>
      {!hideLabel && <p className="t-strong">{label}</p>}
      <div role="group" aria-label={label} className={`${hideLabel ? '' : 'mt-2 '}grid auto-cols-fr grid-flow-col gap-1 rounded-xl p-1 ${track}`}>
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`press min-h-12 rounded-[9px] t-strong ${v === value ? 'bg-ink text-on-ink' : 'hover-dim text-muted'}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}
