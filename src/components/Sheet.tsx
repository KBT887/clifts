import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import {
  EDGE_DEADZONE_PX,
  EDGE_STEP_ARM_PX,
  EDGE_STEP_MAX_PULL,
  canStartEdgeSwipe,
  clampIndicatorY,
  classifyEdgeGesture,
  dampEdgePull,
  edgeDismissThreshold,
  edgeProgress,
  shouldCommitEdgeSwipe,
} from '../lib/edgeSwipe'

// Tracks open modal sheets in top-layer stacking order so only the topmost sheet responds to a left-edge swipe.
const openSheetStack: HTMLDialogElement[] = []

const BLOCKED_EDGE_TARGETS = 'input[type="range"], [data-no-edge-swipe]'

interface ActiveSwipe {
  active: boolean
  engaged: boolean
  kind: 'touch' | 'mouse'
  touchId: number
  startX: number
  startY: number
  lastX: number
  lastTime: number
  velocityX: number
  distance: number
  armed: boolean
  stepMode: boolean
  threshold: number
  indicatorY: number
}

const IDLE_SWIPE: ActiveSwipe = {
  active: false,
  engaged: false,
  kind: 'touch',
  touchId: -1,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastTime: 0,
  velocityX: 0,
  distance: 0,
  armed: false,
  stepMode: false,
  threshold: 100,
  indicatorY: 420,
}

/**
 * Bottom sheet on the native <dialog>: focus trap, Escape and the inert background come free.
 * `full` makes it a full-screen page (legal documents). `instant` skips the open transition so
 * nothing underneath can bleed through on first open.
 *
 * Includes a native iOS-style left-edge swipe-back gesture on the topmost open sheet:
 * - When `onBack` is provided (multi-step flows like Onboarding or Import), swiping pulls a frosted
 *   edge chevron pill and steps back one screen on release.
 * - Otherwise, swiping tracks the sheet 1:1 horizontally and dismisses back to the previous view.
 */
export function Sheet({
  open,
  onClose,
  onBack,
  swipeBack = true,
  title,
  titleAside,
  children,
  full = false,
  instant = false,
  hideTitle = false,
}: {
  open: boolean
  onClose: () => void
  /** Optional step-back handler for multi-step sheets; when omitted, left-edge swipe calls `onClose`. */
  onBack?: () => void
  /** Disable left-edge swipe temporarily (e.g. during a first-open intro sequence). Defaults to true. */
  swipeBack?: boolean
  title: string
  titleAside?: ReactNode
  children: ReactNode
  full?: boolean
  instant?: boolean
  hideTitle?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  const callbacksRef = useRef({ onClose, onBack, swipeBack, full })
  useEffect(() => {
    callbacksRef.current = { onClose, onBack, swipeBack, full }
  }, [onClose, onBack, swipeBack, full])

  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.style.transform = ''
      d.style.opacity = ''
      d.style.transition = ''
      d.showModal()
      const idx = openSheetStack.indexOf(d)
      if (idx !== -1) openSheetStack.splice(idx, 1)
      openSheetStack.push(d)
      // Start focus on the sheet, not its close button, so no ring shows after a tap. Tab still reaches everything.
      d.focus()
    } else if (!open && d.open) {
      d.close()
      d.style.transform = ''
      d.style.opacity = ''
      d.style.transition = ''
      const idx = openSheetStack.indexOf(d)
      if (idx !== -1) openSheetStack.splice(idx, 1)
    }
  }, [open])

  useEffect(() => {
    const d = ref.current
    return () => {
      if (!d) return
      const idx = openSheetStack.indexOf(d)
      if (idx !== -1) openSheetStack.splice(idx, 1)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const dialog = ref.current
    if (!dialog) return

    let swipe: ActiveSwipe = { ...IDLE_SWIPE }
    let settleTimer = 0
    let committing = false

    const clearTimer = () => {
      if (settleTimer) {
        window.clearTimeout(settleTimer)
        settleTimer = 0
      }
    }

    const isReducedMotion = () =>
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const hidePill = (animate = false) => {
      const pill = pillRef.current
      if (!pill) return
      pill.style.transition = animate && !isReducedMotion() ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease-out' : 'none'
      pill.style.opacity = '0'
      pill.style.transform = `translate3d(-44px, -50%, 0) scale(0.75)`
      pill.removeAttribute('data-armed')
    }

    const updatePill = (progress: number, armed: boolean, indicatorY: number, rawShift: number) => {
      const pill = pillRef.current
      if (!pill) return
      const x = Math.min(24, -18 + Math.min(1, rawShift / 52) * 34)
      const scale = 0.78 + progress * 0.22 + (armed ? 0.04 : 0)
      pill.style.transition = 'none'
      pill.style.top = `${indicatorY}px`
      pill.style.transform = `translate3d(${x.toFixed(1)}px, -50%, 0) scale(${scale.toFixed(3)})`
      pill.style.opacity = Math.min(1, progress * 1.45).toFixed(3)
      pill.style.background = armed ? 'var(--emerald-start)' : 'var(--bg-surface-2)'
      pill.style.borderColor = armed ? 'var(--emerald-dot)' : 'var(--line-strong)'
      pill.style.color = armed ? '#fff' : 'var(--text-ink)'
      if (armed) pill.setAttribute('data-armed', 'true')
      else pill.removeAttribute('data-armed')
    }

    const resetVisuals = () => {
      clearTimer()
      dialog.style.transition = ''
      dialog.style.transform = ''
      dialog.style.opacity = ''
      if (bodyRef.current) {
        bodyRef.current.style.transition = ''
        bodyRef.current.style.transform = ''
      }
      hidePill(false)
    }

    const isBlockedTarget = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest(BLOCKED_EDGE_TARGETS))

    const tryStart = (clientX: number, clientY: number, target: EventTarget | null, kind: 'touch' | 'mouse', touchId: number): boolean => {
      if (committing || swipe.active) return false
      if (isBlockedTarget(target)) return false
      const { swipeBack: enabled, onBack: backFn, full: isFull } = callbacksRef.current
      const isTopmost = openSheetStack[openSheetStack.length - 1] === dialog
      const rect = dialog.getBoundingClientRect()
      if (
        !canStartEdgeSwipe({
          clientX,
          sheetLeft: rect.left,
          full: isFull,
          disabled: !enabled,
          isTopmost,
        })
      ) {
        return false
      }
      const stepMode = Boolean(backFn)
      swipe = {
        active: true,
        engaged: false,
        kind,
        touchId,
        startX: clientX,
        startY: clientY,
        lastX: clientX,
        lastTime: performance.now(),
        velocityX: 0,
        distance: 0,
        armed: false,
        stepMode,
        threshold: stepMode ? EDGE_STEP_ARM_PX : edgeDismissThreshold(rect.width),
        indicatorY: clampIndicatorY(clientY - rect.top, rect.height || window.innerHeight),
      }
      return true
    }

    const stepMove = (clientX: number, clientY: number, preventNative?: () => void) => {
      if (!swipe.active || committing) return
      const dx = clientX - swipe.startX
      const dy = clientY - swipe.startY

      if (!swipe.engaged) {
        const decision = classifyEdgeGesture(dx, dy)
        if (decision === 'pending') return
        if (decision === 'cancel') {
          swipe = { ...IDLE_SWIPE }
          return
        }
        clearTimer()
        swipe.engaged = true
      }

      preventNative?.()

      const now = performance.now()
      const dt = Math.max(1, now - swipe.lastTime)
      const instV = (clientX - swipe.lastX) / dt
      swipe.velocityX = swipe.velocityX * 0.4 + instV * 0.6
      swipe.lastX = clientX
      swipe.lastTime = now

      const travel = Math.max(0, dx - EDGE_DEADZONE_PX)
      const reduced = isReducedMotion()

      if (swipe.stepMode) {
        const damped = dampEdgePull(travel, EDGE_STEP_MAX_PULL)
        swipe.distance = damped
        const progress = edgeProgress(damped, swipe.threshold)
        const nextArmed = damped >= swipe.threshold
        if (nextArmed && !swipe.armed && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(10)
          } catch {
            // Ignore blocked vibration.
          }
        }
        swipe.armed = nextArmed
        if (!reduced && bodyRef.current) {
          bodyRef.current.style.transition = 'none'
          bodyRef.current.style.transform = `translate3d(${Math.min(22, damped * 0.24).toFixed(1)}px, 0, 0)`
        }
        updatePill(progress, nextArmed, swipe.indicatorY, damped)
      } else {
        swipe.distance = travel
        const progress = edgeProgress(travel, swipe.threshold)
        const nextArmed = travel >= swipe.threshold
        if (nextArmed && !swipe.armed && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(10)
          } catch {
            // Ignore blocked vibration.
          }
        }
        swipe.armed = nextArmed
        if (!reduced) {
          dialog.style.transition = 'none'
          dialog.style.transform = `translate3d(${travel.toFixed(1)}px, 0, 0)`
        }
        updatePill(progress, nextArmed, swipe.indicatorY, travel)
      }
    }

    const finishSwipe = (cancelled: boolean) => {
      if (!swipe.active) return
      const done = swipe
      swipe = { ...IDLE_SWIPE }
      if (!done.engaged) return

      const commit =
        !cancelled &&
        shouldCommitEdgeSwipe({
          distance: done.distance,
          velocityX: done.velocityX,
          threshold: done.threshold,
        })
      const reduced = isReducedMotion()

      if (commit) {
        if (done.stepMode) {
          hidePill(true)
          if (bodyRef.current) {
            bodyRef.current.style.transition = reduced ? 'none' : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
            bodyRef.current.style.transform = 'translate3d(0, 0, 0)'
            settleTimer = window.setTimeout(() => {
              if (bodyRef.current) {
                bodyRef.current.style.transition = ''
                bodyRef.current.style.transform = ''
              }
            }, 170)
          }
          callbacksRef.current.onBack?.()
          return
        }

        committing = true
        hidePill(true)
        if (reduced) {
          resetVisuals()
          committing = false
          callbacksRef.current.onClose()
          return
        }
        dialog.style.transition = 'transform 185ms cubic-bezier(0.22, 1, 0.36, 1), opacity 165ms ease-out'
        dialog.style.transform = 'translate3d(100%, 0, 0)'
        dialog.style.opacity = '0'
        settleTimer = window.setTimeout(() => {
          committing = false
          callbacksRef.current.onClose()
        }, 180)
      } else {
        hidePill(true)
        if (done.stepMode) {
          if (bodyRef.current) {
            bodyRef.current.style.transition = reduced ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
            bodyRef.current.style.transform = 'translate3d(0, 0, 0)'
          }
        } else if (!reduced) {
          dialog.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
          dialog.style.transform = 'translate3d(0, 0, 0)'
        }
        settleTimer = window.setTimeout(resetVisuals, reduced ? 0 : 210)
      }
    }

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      const t = e.touches[0]
      tryStart(t.clientX, t.clientY, e.target, 'touch', t.identifier)
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!swipe.active || swipe.kind !== 'touch') return
      const t = Array.from(e.touches).find((item) => item.identifier === swipe.touchId)
      if (!t) return
      stepMove(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault()
      })
    }

    const onTouchEnd = (e: TouchEvent) => {
      if (!swipe.active || swipe.kind !== 'touch') return
      if (Array.from(e.changedTouches).some((item) => item.identifier === swipe.touchId)) {
        finishSwipe(false)
      }
    }

    const onTouchCancel = () => {
      if (swipe.active && swipe.kind === 'touch') finishSwipe(true)
    }

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      if (tryStart(e.clientX, e.clientY, e.target, 'mouse', -1)) {
        // Prevent browser text-selection / HTML5 dragstart from swallowing mousemove inside the edge strip.
        const interactive = e.target instanceof Element && Boolean(e.target.closest('input, textarea, select, [contenteditable="true"]'))
        if (!interactive) e.preventDefault()
      }
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!swipe.active || swipe.kind !== 'mouse') return
      if ((e.buttons & 1) === 0) {
        finishSwipe(false)
        return
      }
      stepMove(e.clientX, e.clientY, () => e.preventDefault())
    }

    const onMouseUp = () => {
      if (swipe.active && swipe.kind === 'mouse') finishSwipe(false)
    }

    dialog.addEventListener('touchstart', onTouchStart, { passive: true })
    dialog.addEventListener('touchmove', onTouchMove, { passive: false })
    dialog.addEventListener('touchend', onTouchEnd, { passive: true })
    dialog.addEventListener('touchcancel', onTouchCancel, { passive: true })
    dialog.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)

    return () => {
      clearTimer()
      dialog.removeEventListener('touchstart', onTouchStart)
      dialog.removeEventListener('touchmove', onTouchMove)
      dialog.removeEventListener('touchend', onTouchEnd)
      dialog.removeEventListener('touchcancel', onTouchCancel)
      dialog.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      tabIndex={-1}
      className={`sheet outline-none ${full ? 'sheet-full' : ''} ${instant ? 'sheet-instant' : ''}`}
      // Escape closes natively; ignore the close event our own effect causes, or onClose runs twice.
      // React bubbles a nested sheet's close event up here, so only our own dialog's close counts.
      onClose={(e) => {
        if (e.target === e.currentTarget && open) {
          const idx = openSheetStack.indexOf(e.currentTarget)
          if (idx !== -1) openSheetStack.splice(idx, 1)
          onClose()
        }
      }}
      // A tap on the backdrop lands on the dialog element itself.
      onClick={(e) => e.target === e.currentTarget && !full && onClose()}
    >
      {/* Thumb-level frosted Studio Glass left-edge back indicator; scales up and turns emerald when armed. */}
      <div
        ref={pillRef}
        aria-hidden="true"
        data-testid="edge-back-pill"
        className="pointer-events-none fixed left-0 z-50 grid size-10 place-items-center rounded-full border border-line-strong bg-surface-2 text-ink"
        style={{
          opacity: 0,
          top: '50%',
          transform: 'translate3d(-44px, -50%, 0) scale(0.75)',
          boxShadow: '0 8px 20px rgb(0 0 0 / 0.28)',
        }}
      >
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.5 4.5L7 10l5.5 5.5" />
        </svg>
      </div>
      <div
        ref={bodyRef}
        className={`px-6 pb-[max(24px,env(safe-area-inset-bottom))] ${full ? 'mx-auto max-w-[520px] pt-[max(8px,env(safe-area-inset-top))]' : 'pt-2'}`}
      >
        {!full && <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-line-strong" aria-hidden="true" />}
        <div className="sheet-head flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 id={titleId} className={hideTitle ? 'sr-only' : 't-title'}>
              {title}
            </h2>
            {!hideTitle && titleAside}
          </div>
          <button type="button" onClick={onClose} className="hover-dim -mr-3 grid size-12 shrink-0 place-items-center rounded-xl" aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5L15 15M15 5L5 15" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
