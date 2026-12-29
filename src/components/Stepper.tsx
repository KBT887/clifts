import { useState } from 'react'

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
  // Direction of the last change; `n` re-keys the number so a held plus button restarts the tick. Nothing plays on first render.
  const [tick, setTick] = useState({ prev: value, dir: 0, n: 0 })
  if (tick.prev !== value) setTick({ prev: value, dir: value > tick.prev ? 1 : -1, n: tick.n + 1 })
  return (
    <div className={`inline-flex min-w-0 max-w-full items-center rounded-xl border-[1.5px] border-line-strong bg-canvas ${className}`}>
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
      <span className="min-w-[44px] flex-1 overflow-hidden px-1 text-center t-num-m select-none" aria-label={`${label}: ${display}`}>
        <span key={tick.n} className={`block ${tick.dir > 0 ? 'tick-up' : tick.dir < 0 ? 'tick-down' : ''}`}>
          {display}
        </span>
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
