import { useEffect, useRef, useState } from 'react'
import { acquireWakeLock, formatRestRemaining, playRestChime, vibrateRestDone, type WakeLockHandle } from '../../lib/restTimer'

export interface RestTimerDockProps {
  /** ISO end timestamp persisted in activeSession (strictly timestamp-driven, zero drift across tab kills/locks). */
  endAt: string | null
  /** Full rest duration in seconds for the progress bar and "of m:ss" label. */
  durationSeconds: number
  onAdjust: (deltaSeconds: number) => void
  onSkip: () => void
  /** One quiet encouragement line under the countdown; null shows nothing. */
  line?: string | null
  /** The next pending set, e.g. "Next: Set 3 · 185 lb × 6"; null shows nothing. */
  next?: string | null
}

/** Docked Direction E rest timer sheet above the primary CTA: timestamp-driven, Wake Lock, Web Audio chime. */
export function RestTimerDock({ endAt, durationSeconds, onAdjust, onSkip, line, next }: RestTimerDockProps) {
  const endMs = endAt ? Date.parse(endAt) : null
  const validEnd = endMs !== null && Number.isFinite(endMs)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [dismissedEndAt, setDismissedEndAt] = useState<string | null>(null)
  const firedForEndRef = useRef<string | null>(null)
  const wakeRef = useRef<WakeLockHandle | null>(null)

  const remainingMs = validEnd ? Math.max(0, endMs - nowMs) : 0
  const active = validEnd && remainingMs > 0
  const expiredNotice = validEnd && remainingMs === 0 && dismissedEndAt !== endAt

  // Timestamp-driven tick + visibilitychange catch-up + Wake Lock management.
  useEffect(() => {
    if (!endAt || !validEnd) {
      wakeRef.current?.release()
      wakeRef.current = null
      return
    }

    const requestLock = () => {
      if (document.visibilityState !== 'visible') return
      void acquireWakeLock().then((h) => {
        if (!h) return
        wakeRef.current?.release()
        wakeRef.current = h
      })
    }

    const tick = (fromVisibility: boolean) => {
      const t = Date.now()
      setNowMs(t)
      if (t >= endMs && firedForEndRef.current !== endAt) {
        firedForEndRef.current = endAt
        wakeRef.current?.release()
        wakeRef.current = null
        if (!fromVisibility && document.visibilityState === 'visible') {
          playRestChime()
        }
        vibrateRestDone()
      }
    }

    if (Date.now() < endMs) requestLock()

    const id = window.setInterval(() => tick(false), 250)
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (Date.now() < endMs) requestLock()
        tick(true)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
      wakeRef.current?.release()
      wakeRef.current = null
    }
  }, [endAt, endMs, validEnd])

  if (!active && !expiredNotice) return null

  const totalMs = Math.max(1000, durationSeconds * 1000)
  const ratio = active ? Math.min(1, remainingMs / totalMs) : 0

  return (
    <div
      role="region"
      aria-label="Rest timer"
      className="mb-3 rounded-2xl border border-line bg-surface px-3.5 pt-2.5 pb-3 shadow-[0_-6px_20px_var(--shadow)]"
    >
      <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-line-strong" aria-hidden="true" />
      <div className="mb-2.5 h-[5px] overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <div
          className="h-full origin-left bg-sweep transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none"
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>

      {active ? (
        <>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
            <span className="hidden t-small text-muted sm:inline">Rest</span>
            <span className="t-num-l" aria-live="off" data-testid="rest-countdown">
              {formatRestRemaining(remainingMs)}
            </span>
            {durationSeconds > 0 && (
              <span className="t-small text-muted">of {formatRestRemaining(durationSeconds * 1000)}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onAdjust(-15)}
              aria-label="15 seconds less rest"
              className="press hover-surface min-h-12 min-w-12 rounded-xl bg-surface-2 px-2.5 t-strong"
            >
              −15s
            </button>
            <button
              type="button"
              onClick={() => onAdjust(15)}
              aria-label="15 seconds more rest"
              className="press hover-surface min-h-12 min-w-12 rounded-xl bg-surface-2 px-2.5 t-strong"
            >
              +15s
            </button>
            <button
              type="button"
              onClick={onSkip}
              className="press hover-surface min-h-12 min-w-12 rounded-xl bg-surface-2 px-3 t-strong"
            >
              Skip
            </button>
          </div>
        </div>
        {next && (
          <p data-testid="rest-next" className="mt-2 truncate t-strong tabular-nums">
            {next}
          </p>
        )}
        {line && (
          // Opacity-only fade (reuses bodyart-in), so reduced motion keeps it. Not a prompt: no controls, no focus.
          <p key={line} aria-live="polite" data-testid="rest-encouragement" className={`${next ? 'mt-1' : 'mt-2'} t-body text-muted animate-[bodyart-in_200ms_var(--ease-out)]`}>
            {line}
          </p>
        )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="t-strong" role="status">
            Rest complete — next set ready
          </p>
          <button
            type="button"
            onClick={() => {
              setDismissedEndAt(endAt)
              onSkip()
            }}
            className="press hover-surface min-h-12 min-w-12 rounded-xl bg-surface-2 px-3 t-strong"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}
