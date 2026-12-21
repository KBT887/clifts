import { useEffect, useRef } from 'react'
import { KbTechCredit } from './KbTechCredit'

// The UA styles a modal <dialog> as a centred, padded box; this makes it a plain full-screen layer.
const DIALOG_STYLE = {
  position: 'fixed',
  inset: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  maxHeight: 'none',
  margin: 0,
  padding: 0,
  border: 0,
  backgroundImage: 'var(--canvas-bg)',
} as const

/**
 * Full-screen "Updating to the newest version…" layer shown while a new release activates on launch (the page then
 * reloads). Opened as a modal dialog so it sits in the top layer, above the daily check-in launch splash sheet, and
 * nothing underneath can be tapped. Same C ring + red plate + green L mark as the launch splash, drawn static;
 * `launch-logo-group` gives a 220 ms ease-out fade (160 ms linear fade with reduced motion).
 */
export function LaunchUpdateScreen() {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    try {
      dialog.showModal()
    } catch {
      dialog.setAttribute('open', '')
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label="Updating C' Lifts"
      onCancel={(e) => e.preventDefault()}
      style={DIALOG_STYLE}
      className="bg-canvas text-ink"
    >
      <div
        role="status"
        aria-live="polite"
        data-testid="launch-update-screen"
        className="launch-logo-group grid h-full place-items-center px-6 text-center"
      >
        <div className="flex flex-col items-center">
          <div className="welcome-mark welcome-medallion text-ink" aria-hidden="true">
            <svg viewBox="0 0 100 100">
              <path d="M64.78 27.02A30 30 0 1 0 64.78 72.98" fill="none" stroke="currentColor" strokeWidth="16" />
              <rect x="73.5" y="16" width="11" height="30" rx="3" fill="#d7262e" />
              <path d="M73.5 54h11v20h8v10H73.5z" fill="#2e8b4f" />
            </svg>
          </div>
          <p className="mt-6 t-body font-semibold text-ink">Updating to the newest version…</p>
          <p className="mt-1 t-small text-muted">Your workouts stay saved.</p>
        </div>
        <KbTechCredit />
      </div>
    </dialog>
  )
}
