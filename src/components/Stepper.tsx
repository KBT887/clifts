export interface StepperProps {
  value: number
  min: number
  max: number
  step?: number
  label: string
  format?: (value: number) => string
  onChange: (next: number) => void
  className?: string
}

/** Tactile minus / value / plus control with 48 x 48 px buttons. */
export function Stepper({ value, min, max, step = 1, label, format, onChange, className = '' }: StepperProps) {
  const display = format ? format(value) : String(value)
  const lower = label.toLowerCase()
  return (
    <div className={`inline-flex items-center rounded-xl border-[1.5px] border-line-strong bg-canvas ${className}`}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - step))}
        disabled={value <= min}
        aria-label={`Decrease ${lower}`}
        className="press hover-surface grid size-12 shrink-0 place-items-center rounded-l-[10px] disabled:opacity-35"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M3.5 8H12.5" />
        </svg>
      </button>
      <span className="min-w-[44px] flex-1 px-1 text-center t-num-m select-none" aria-label={`${label}: ${display}`}>
        {display}
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + step))}
        disabled={value >= max}
        aria-label={`Increase ${lower}`}
        className="press hover-surface grid size-12 shrink-0 place-items-center rounded-r-[10px] disabled:opacity-35"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M8 3.5V12.5M3.5 8H12.5" />
        </svg>
      </button>
    </div>
  )
}
