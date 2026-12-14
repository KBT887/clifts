import { useEffect, useRef, useState } from 'react'
import { CoachAvatar } from '../../components/CoachAvatar'
import type { CoachAsset } from '../../lib/coach'
import { EFFORT_OPTIONS, type RepsLeft } from '../../lib/effort'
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
  /** Compact 28 px coach portrait shown ONLY during rest when showCoach is true. */
  coachAsset?: CoachAsset | null
  coachName?: string
  showCoach?: boolean
  /** Current stage mode and toggle handler: shows a 48 px "Watch form" / "Show load" pill on the Next row when set. */
  stageView?: 'load' | 'form'
  onToggleStage?: () => void
  /** Optional "Reps left" value (0, 1, 2, 3 = 3+) on the just-logged working/drop/failure set. */
  effortValue?: number | null
  /** Present only after logging a working/drop/failure set; omitted after warm-ups. */
  onRateEffort?: (value: RepsLeft | null) => void
}

/** Docked Direction E rest timer sheet above the primary CTA: timestamp-driven, Wake Lock, Web Audio chime. */
export function RestTimerDock({
  endAt,
  durationSeconds,
  onAdjust,
  onSkip,
  line,
  next,
  coachAsset,
  coachName,
  showCoach = true,
  stageView = 'load',
  onToggleStage,
  effortValue = null,
  onRateEffort,
}: RestTimerDockProps) {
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
        if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
          void import('../../lib/native/restNotifications').then((m) => m.cancelNativeRestTimer(true)).catch(() => {})
        }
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
      className="glass-chrome mb-3 rounded-2xl border px-3.5 pt-2.5 pb-3"
    >
      <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-line-strong/80" aria-hidden="true" />

      {active ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
              <span className="hidden t-small text-muted sm:inline">Rest</span>
              <span className="t-num-l" aria-live="off" data-testid="rest-countdown">
                {formatRestRemaining(remainingMs)}
              </span>
              {durationSeconds > 0 && (
                <span className="t-small text-muted">of {formatRestRemaining(durationSeconds * 1000)}</span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onAdjust(-15)}
                aria-label="15 seconds less rest"
                className="press glass-pill min-h-12 min-w-12 rounded-full px-2 t-small font-semibold"
              >
                −15s
              </button>
              <button
                type="button"
                onClick={() => onAdjust(15)}
                aria-label="15 seconds more rest"
                className="press glass-pill min-h-12 min-w-12 rounded-full px-2 t-small font-semibold"
              >
                +15s
              </button>
              <button
                type="button"
                onClick={onSkip}
                className="press glass-pill min-h-12 min-w-12 rounded-full px-2.5 t-small font-semibold"
              >
                Skip
              </button>
            </div>
          </div>

          <div className="recessed-well mt-2.5 h-[5px] overflow-hidden rounded-full" aria-hidden="true">
            <div
              className="h-full origin-left rounded-full bg-progress transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none"
              style={{ transform: `scaleX(${ratio})` }}
            />
          </div>

          {(next || onToggleStage) && (
            <div className="mt-2.5 flex items-center justify-between gap-2">
              {next ? (
                <p data-testid="rest-next" className="min-w-0 flex-1 truncate t-strong tabular-nums">
                  {next}
                </p>
              ) : (
                <span className="flex-1" />
              )}
              {onToggleStage && (
                <button
                  type="button"
                  onClick={onToggleStage}
                  data-testid="rest-watch-form"
                  className="press glass-pill inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3.5 t-small font-semibold whitespace-nowrap"
                >
                  {stageView === 'load' && (
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                      <path d="M2.5 1.8v8.4a.6.6 0 0 0 .92.51l6.8-4.2a.6.6 0 0 0 0-1.02l-6.8-4.2a.6.6 0 0 0-.92.51z" />
                    </svg>
                  )}
                  <span>{stageView === 'load' ? 'Watch form' : 'Show load'}</span>
                </button>
              )}
            </div>
          )}

          {onRateEffort && (
            <div data-testid="rest-effort-row" className="mt-2.5 flex items-center justify-between gap-2.5">
              <span className="shrink-0 t-small font-medium text-muted">Reps left</span>
              <div
                role="group"
                aria-label="Reps left on last set"
                className="effort-trough grid max-w-[236px] flex-1 grid-cols-4 gap-[3px] rounded-xl p-[3px]"
              >
                {EFFORT_OPTIONS.map((opt) => {
                  const selected = effortValue === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onRateEffort(selected ? null : opt.value)}
                      className={`press effort-seg min-h-10 rounded-[9px] px-1 t-small tabular-nums ${
                        selected ? 'effort-seg-active font-bold' : 'font-semibold'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {line &&
            (showCoach && coachAsset ? (
              // Compact 28 px portrait + 2 px hairline rail ONLY while resting. Not a prompt: no controls, no focus.
              <div className="mt-2.5 flex items-center gap-2.5 border-t border-line/60 pt-2.5">
                <CoachAvatar asset={coachAsset} size={28} testId="rest-coach-avatar" />
                <p
                  key={line}
                  aria-live="polite"
                  data-testid="rest-encouragement"
                  className="coach-voice-fade min-w-0 flex-1 border-l-2 border-ink/70 pl-2.5 t-small text-muted"
                >
                  {coachName && <span className="font-semibold text-ink">{coachName}</span>}
                  {coachName ? ' · ' : ''}
                  {line}
                </p>
              </div>
            ) : (
              // Opacity-only fade (reuses bodyart-in), so reduced motion keeps it. Not a prompt: no controls, no focus.
              <p
                key={line}
                aria-live="polite"
                data-testid="rest-encouragement"
                className="mt-2.5 border-t border-line/60 pt-2 t-body text-muted animate-[bodyart-in_200ms_var(--ease-out)]"
              >
                {line}
              </p>
            ))}
        </>
      ) : (
        <>
          <div className="recessed-well mb-2.5 h-[5px] overflow-hidden rounded-full" aria-hidden="true">
            <div className="h-full origin-left rounded-full bg-progress" style={{ transform: 'scaleX(0)' }} />
          </div>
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
              className="press glass-pill min-h-12 min-w-12 rounded-full px-3 t-strong"
            >
              Dismiss
            </button>
          </div>
        </>
      )}
    </div>
  )
}
