import { useEffect, useState } from 'react'
import { elapsedLabel, formatElapsed } from '../../lib/liveExtras'

/** Elapsed time since `startedAt`, recomputed from the timestamp each second so a killed tab catches up. */
export function SessionClock({ startedAt, className = 't-small text-muted' }: { startedAt: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const ms = now - Date.parse(startedAt)
  if (!Number.isFinite(ms)) return null
  // role=timer is aria-live off by default: it is read on demand, never announced.
  return (
    <span role="timer" aria-live="off" aria-label={elapsedLabel(ms)} className={`tabular-nums ${className}`} data-testid="session-clock">
      {formatElapsed(ms)}
    </span>
  )
}
