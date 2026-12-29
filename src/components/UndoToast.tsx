import { useEffect, useRef, useState } from 'react'

/** Payload passed up from a delete action so the host screen can show an Undo toast. */
export interface UndoAction {
  label: string
  undo: () => Promise<boolean>
}

/** Active toast instance held by the host screen (unique `id` resets the timer on back-to-back deletes). */
export interface UndoToastItem extends UndoAction {
  id: number
}

export interface UndoToastProps {
  item: UndoToastItem | null
  onDismiss: () => void
  /**
   * `'page'` sits cleanly above the bottom TabBar; `'sheet'` docks at the bottom of a Sheet dialog;
   * `'dock'` floats just above a positioned (e.g. sticky) bottom dock so it never covers the dock's own buttons.
   */
  placement?: 'page' | 'sheet' | 'dock'
  /** Auto-dismiss delay in milliseconds (defaults to 8000). */
  durationMs?: number
}

const DEFAULT_DURATION_MS = 8000
const EXIT_CLEANUP_MS = 180

/**
 * Calm Direction E undo bar: monochrome surface, 48x48 Undo and Dismiss targets,
 * 8 s auto-dismiss paused on pointer hover, keyboard focus, or hidden tab.
 * Keep out of the entry bundle (imported only by lazy screens).
 */
export function UndoToast({ item, onDismiss, placement = 'page', durationMs = DEFAULT_DURATION_MS }: UndoToastProps) {
  const [shown, setShown] = useState<UndoToastItem | null>(item)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [hiddenTab, setHiddenTab] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
  const [undoing, setUndoing] = useState(false)

  const remainingRef = useRef(durationMs)
  const activeIdRef = useRef<number | null>(null)
  const onDismissRef = useRef(onDismiss)

  useEffect(() => {
    onDismissRef.current = onDismiss
  })

  // Keep the latest item mounted while its exit transition plays; reset interaction state on a fresh toast.
  if (item !== null && item !== shown) {
    setShown(item)
    if (item.id !== shown?.id) {
      setHovered(false)
      setFocused(false)
      setUndoing(false)
    }
  }

  const open = item !== null
  const paused = hovered || focused || hiddenTab || undoing

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibility = () => setHiddenTab(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    if (!item) {
      activeIdRef.current = null
      return
    }
    if (activeIdRef.current !== item.id) {
      activeIdRef.current = item.id
      remainingRef.current = durationMs
    }
    if (paused) return
    const delay = Math.max(0, remainingRef.current)
    const startedAt = Date.now()
    const timer = window.setTimeout(() => {
      remainingRef.current = 0
      onDismissRef.current()
    }, delay)
    return () => {
      window.clearTimeout(timer)
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAt))
    }
  }, [item, durationMs, paused])

  useEffect(() => {
    if (open || !shown) return
    const timer = window.setTimeout(() => setShown(null), EXIT_CLEANUP_MS)
    return () => window.clearTimeout(timer)
  }, [open, shown])

  if (!shown) return null

  const handleUndo = () => {
    if (!item || undoing) return
    setUndoing(true)
    void item.undo().then(
      () => onDismissRef.current(),
      () => setUndoing(false),
    )
  }

  const position =
    placement === 'dock'
      ? 'absolute inset-x-4 bottom-[calc(100%+8px)] z-20 mx-auto max-w-[440px]'
      : placement === 'sheet'
        ? 'fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-50 mx-auto max-w-[440px]'
        : 'fixed inset-x-4 bottom-[calc(88px+env(safe-area-inset-bottom))] z-50 mx-auto max-w-[440px]'

  return (
    <div className={`${position} ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open || undefined}>
      <div
        role={open ? 'status' : undefined}
        aria-live={open ? 'polite' : undefined}
        aria-atomic={open ? 'true' : undefined}
        data-state={open ? 'open' : 'closed'}
        data-testid="undo-toast"
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHovered(true)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setHovered(false)
        }}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
        }}
        className="undo-toast glass-chrome flex items-center justify-between gap-2 rounded-2xl border py-1.5 pl-4 pr-1.5 text-ink"
      >
        <span className="min-w-0 flex-1 truncate t-strong">{shown.label}</span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!open || undoing}
            tabIndex={open ? undefined : -1}
            onClick={handleUndo}
            className="press hover-dim inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-ink px-4 t-strong text-on-ink disabled:opacity-40"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            disabled={!open}
            tabIndex={open ? undefined : -1}
            onClick={() => onDismissRef.current()}
            className="press hover-surface grid size-12 shrink-0 place-items-center rounded-xl text-muted"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M5 5L15 15M15 5L5 15" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
