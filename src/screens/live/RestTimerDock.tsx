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
  /** Web PWA opt-in rest alert toggle (omitted in native shell builds). */
  restAlertsEnabled?: boolean
  restAlertsBusy?: boolean
  onToggleRestAlerts?: () => void
  /** Brief inline muted note when enabling rest alerts fails (iOS Home Screen tip, blocked permission, offline). */
  restAlertsHint?: string | null
  /** Fired once when the rest timer finishes naturally while the page is hidden (Web local fallback). */
  onRestDone?: () => void
}

/** A rest that ended more than this long before the dock mounted is not announced again. */
const STALE_END_MS = 2000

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
  restAlertsEnabled = false,
  restAlertsBusy = false,
  onToggleRestAlerts,
  restAlertsHint = null,
  onRestDone,
}: RestTimerDockProps) {
  const endMs = endAt ? Date.parse(endAt) : null
  const validEnd = endMs !== null && Number.isFinite(endMs)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [dismissedEndAt, setDismissedEndAt] = useState<string | null>(null)
  // Short screens fold the Next row and coach line behind a "More" toggle (CSS decides when the toggle shows).
  const [expanded, setExpanded] = useState(false)
  const firedForEndRef = useRef<string | null>(null)
  const wakeRef = useRef<WakeLockHandle | null>(null)
  const onRestDoneRef = useRef(onRestDone)
  useEffect(() => {
    onRestDoneRef.current = onRestDone
  })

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
        if (!fromVisibility) {
          if (document.visibilityState === 'visible') {
            playRestChime()
          } else if (document.visibilityState === 'hidden') {
            onRestDoneRef.current?.()
          }
        }
        vibrateRestDone()
        if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
          void import('../../lib/native/restNotifications').then((m) => m.cancelNativeRestTimer(true)).catch(() => {})
        }
      }
    }

    // Cold reopen long after the rest ended: count it as already fired, so no stale chime or buzz plays now.
    if (Date.now() - endMs > STALE_END_MS && firedForEndRef.current !== endAt) {
      firedForEndRef.current = endAt
      if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
        void import('../../lib/native/restNotifications').then((m) => m.cancelNativeRestTimer(true)).catch(() => {})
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
      data-expanded={expanded ? 'true' : 'false'}
      className="lv-rest glass-chrome mb-3 rounded-2xl border px-4 pt-3 pb-3.5"
    >
      {active ? (
        <>
          {/* REST / 3:00 label + "More" (short screens only) + optional Web Push opt-in bell */}
          <div className="flex items-center justify-between gap-2">
            <p className="lv-mono-label min-w-0 flex-1 truncate">
              Rest{durationSeconds > 0 ? ` / ${formatRestRemaining(durationSeconds * 1000)}` : ''}
            </p>
            {(next || onToggleStage || line) && (
              <button
                type="button"
                aria-expanded={expanded}
                data-testid="rest-more"
                onClick={() => setExpanded((v) => !v)}
                className="press lv-rest-more"
              >
                <span>{expanded ? 'Less' : 'More'}</span>
                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="lv-rest-more-chev">
                  <path d="M4 6L8 10L12 6" />
                </svg>
              </button>
            )}
            {onToggleRestAlerts && (
              <button
                type="button"
                data-testid="rest-alerts-toggle"
                aria-pressed={restAlertsEnabled}
                disabled={restAlertsBusy}
                onClick={onToggleRestAlerts}
                className={`press relative inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] leading-none whitespace-nowrap transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] disabled:opacity-70 ${
                  restAlertsEnabled
                    ? 'border-[var(--emerald-dot)] bg-surface-2 font-bold text-ink'
                    : 'border-line-strong/80 bg-surface-2/60 font-semibold text-ink'
                }`}
              >
                {restAlertsEnabled && !restAlertsBusy && (
                  <span className="size-2 shrink-0 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
                )}
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                  fill={restAlertsEnabled ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0"
                >
                  <path d="M12.5 11.2H3.5c.9-.9 1.3-2 1.3-3.7V6.6a3.2 3.2 0 1 1 6.4 0v.9c0 1.7.4 2.8 1.3 3.7z" />
                  <path d="M6.6 13.4a1.6 1.6 0 0 0 2.8 0" />
                </svg>
                <span>
                  {restAlertsBusy
                    ? restAlertsEnabled
                      ? 'Turning off…'
                      : 'Enabling…'
                    : restAlertsEnabled
                      ? 'Alerts on'
                      : 'Rest alerts'}
                </span>
              </button>
            )}
          </div>

          {/* Big countdown and the −15s / +15s / Skip keys */}
          <div className="lv-rest-main">
            <span className="lv-rest-count tabular-nums" aria-live="off" data-testid="rest-countdown">
              {formatRestRemaining(remainingMs)}
            </span>
            <div className="lv-rest-keys">
              <button type="button" onClick={() => onAdjust(-15)} aria-label="15 seconds less rest" className="press lv-key lv-rest-key">
                −15s
              </button>
              <button type="button" onClick={() => onAdjust(15)} aria-label="15 seconds more rest" className="press lv-key lv-rest-key">
                +15s
              </button>
              <button type="button" onClick={onSkip} className="press lv-key lv-rest-key">
                Skip
              </button>
            </div>
          </div>

          {restAlertsHint && (
            <p role="status" data-testid="rest-alerts-hint" className="mt-2 t-small text-ink">
              {restAlertsHint}
            </p>
          )}

          <div className="lv-rest-bar recessed-well mt-3 h-[5px] overflow-hidden rounded-full" aria-hidden="true">
            <div
              className="h-full origin-left rounded-full bg-progress transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none"
              style={{ transform: `scaleX(${ratio})` }}
            />
          </div>

          {(next || onToggleStage) && (
            <div className="lv-rest-extra mt-3 flex items-center justify-between gap-2 border-t border-line/60 pt-3">
              {next ? (
                <p data-testid="rest-next" className="min-w-0 flex-1 t-strong tabular-nums">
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
                  className="press lv-key inline-flex shrink-0 items-center gap-1.5 px-3.5 t-small font-semibold whitespace-nowrap"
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
            <div data-testid="rest-effort-row" className="mt-3 flex items-center justify-between gap-3">
              <span className="shrink-0 t-strong">Reps left</span>
              <div role="group" aria-label="Reps left on last set" className="grid max-w-[224px] flex-1 grid-cols-4 gap-2">
                {EFFORT_OPTIONS.map((opt) => {
                  const selected = effortValue === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onRateEffort(selected ? null : opt.value)}
                      className={`press lv-key lv-pill tabular-nums ${selected ? 'track-pill-active' : ''}`}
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
              // Compact 28 px portrait + name, ONLY while resting. Not a prompt: no controls, no focus.
              <div className="lv-rest-extra mt-3 flex items-center gap-2.5 border-t border-line/60 pt-3">
                <CoachAvatar asset={coachAsset} size={28} testId="rest-coach-avatar" />
                <p
                  key={line}
                  aria-live="polite"
                  data-testid="rest-encouragement"
                  className="coach-voice-fade min-w-0 flex-1 t-small text-muted"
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
                className="lv-rest-extra mt-3 border-t border-line/60 pt-2.5 t-body text-muted animate-[bodyart-in_200ms_var(--ease-out)]"
              >
                {line}
              </p>
            ))}
        </>
      ) : (
        <>
          <div className="recessed-well mb-3 h-[5px] overflow-hidden rounded-full" aria-hidden="true">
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
              className="press lv-key lv-rest-key"
            >
              Dismiss
            </button>
          </div>
        </>
      )}
    </div>
  )
}
