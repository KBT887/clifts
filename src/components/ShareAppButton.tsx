import { useEffect, useRef, useState } from 'react'
import { shareApp } from '../lib/shareApp'

export interface ShareAppButtonProps {
  /** 'bar' shows icon + text label (DailyCoachCheckin header); 'icon' shows a compact bare 48x48 icon (Today header). */
  variant: 'bar' | 'icon'
  testId: string
  hidden?: boolean
  resetKey?: string
  onPress?: () => void
}

/**
 * Bare Apple-native Share button that shares the canonical C' Lifts link on all devices:
 * uses the OS share sheet (Web Share API) when available, and falls back to copying the link with inline confirmation.
 */
export function ShareAppButton({ variant, testId, hidden = false, resetKey = '', onPress }: ShareAppButtonProps) {
  const [note, setNote] = useState<{ key: string; state: 'copied' | 'shared' } | null>(null)
  const timerRef = useRef<number>(0)
  const state: 'idle' | 'copied' | 'shared' = note && note.key === resetKey ? note.state : 'idle'

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const handleClick = () => {
    // Invoke shareApp() first and synchronously in the tap handler so iOS Safari/PWA preserves user activation.
    const pending = shareApp()
    onPress?.()
    void pending.then((outcome) => {
      if (outcome === 'copied' || outcome === 'shared') {
        window.clearTimeout(timerRef.current)
        setNote({ key: resetKey, state: outcome })
        timerRef.current = window.setTimeout(() => setNote(null), 2400)
      }
    })
  }

  const label = state === 'copied' ? 'App link copied' : state === 'shared' ? "Shared C' Lifts" : "Share C' Lifts"
  const isBar = variant === 'bar'
  const iconSize = isBar ? 17 : 21
  const icon = (
    <svg
      width={iconSize}
      height={iconSize}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={isBar ? 2 : 1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {state === 'idle' ? (
        <>
          <path d="M12 3V15M7.5 7.5L12 3L16.5 7.5" />
          <path d="M8 10H6C5.4 10 5 10.4 5 11V20C5 20.6 5.4 21 6 21H18C18.6 21 19 20.6 19 20V11C19 10.4 18.6 10 18 10H16" />
        </>
      ) : (
        <path d="M4 12l5 5L20 6" />
      )}
    </svg>
  )

  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {!isBar && state === 'copied' && <span className="easy-ink t-small font-semibold">Copied</span>}
      <button
        type="button"
        data-testid={testId}
        data-no-edge-swipe={isBar ? '' : undefined}
        data-no-sheet-drag={isBar ? '' : undefined}
        onClick={handleClick}
        tabIndex={hidden ? -1 : undefined}
        aria-hidden={hidden || undefined}
        aria-label={label}
        title="Share C' Lifts"
        className={
          isBar
            ? `press hover-dim -ml-2 inline-flex min-h-12 items-center gap-1.5 rounded-xl px-2 t-small font-semibold ${state === 'idle' ? 'text-ink' : 'easy-ink'}`
            : `press hover-dim grid size-12 shrink-0 place-items-center rounded-xl ${state === 'idle' ? 'text-ink' : 'easy-ink'}`
        }
      >
        {icon}
        {isBar && <span>{state === 'copied' ? 'Link copied' : state === 'shared' ? 'Shared' : 'Share'}</span>}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === 'copied' ? "C' Lifts link copied." : state === 'shared' ? "Shared C' Lifts." : ''}
      </span>
    </span>
  )
}
