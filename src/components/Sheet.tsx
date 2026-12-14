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
import { hapticSelection } from '../lib/haptics'
import {
  SHEET_DRAG_DEADZONE_PX,
  canStartSheetDrag,
  classifySheetDrag,
  sheetDismissThreshold,
  sheetDragOffset,
  shouldCommitSheetDismiss,
} from '../lib/sheetDrag'

// Tracks open modal sheets in top-layer stacking order so only the topmost sheet responds to a left-edge swipe.
const openSheetStack: HTMLDialogElement[] = []

const BLOCKED_EDGE_TARGETS = 'input[type="range"], [data-no-edge-swipe]'
const BLOCKED_VDRAG_TARGETS = 'input, textarea, select, [contenteditable="true"], [data-no-sheet-drag]'
const GRAB_HANDLE_SELECTOR = '[data-testid="sheet-grab-handle"], .sheet-head'

interface SheetGesture {
  edge: boolean
  vdrag: boolean
  engaged: 'none' | 'edge' | 'vdrag'
  kind: 'touch' | 'mouse'
  touchId: number
  fromHandle: boolean
  startX: number
  startY: number
  lastX: number
  lastY: number
  lastTime: number
  velocity: number
  distance: number
  armed: boolean
  stepMode: boolean
  edgeThreshold: number
  vdragThreshold: number
  indicatorY: number
}

const IDLE_GESTURE: SheetGesture = {
  edge: false,
  vdrag: false,
  engaged: 'none',
  kind: 'touch',
  touchId: -1,
  fromHandle: false,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  lastTime: 0,
  velocity: 0,
  distance: 0,
  armed: false,
  stepMode: false,
  edgeThreshold: 100,
  vdragThreshold: 112,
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
  wide = false,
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
  /** Expands full-screen sheets (e.g., LiveSession) to 960px 2-pane width on tablet/landscape viewports. */
  wide?: boolean
  instant?: boolean
  hideTitle?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLDivElement>(null)
  const grabBarRef = useRef<HTMLSpanElement>(null)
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

    let g: SheetGesture = { ...IDLE_GESTURE }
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

    const updateGrabBar = (armed: boolean, active: boolean) => {
      const bar = grabBarRef.current
      if (!bar) return
      bar.style.transform = active ? (armed ? 'scaleX(1.25)' : 'scaleX(1.08)') : ''
      bar.style.background = active ? (armed ? 'var(--emerald-dot)' : 'var(--text-ink)') : ''
      if (active && armed) bar.setAttribute('data-armed', 'true')
      else bar.removeAttribute('data-armed')
    }

    const resetVisuals = () => {
      clearTimer()
      dialog.style.transition = dialog.style.transform = dialog.style.opacity = ''
      if (bodyRef.current) bodyRef.current.style.transition = bodyRef.current.style.transform = ''
      hidePill(false)
      updateGrabBar(false, false)
    }

    const commitClose = (targetTransform: string) => {
      committing = true
      if (isReducedMotion()) {
        resetVisuals()
        committing = false
        callbacksRef.current.onClose()
        return
      }
      dialog.style.transition = 'transform 185ms cubic-bezier(0.23, 1, 0.32, 1), opacity 165ms ease-out'
      dialog.style.transform = targetTransform
      dialog.style.opacity = '0'
      settleTimer = window.setTimeout(() => {
        committing = false
        callbacksRef.current.onClose()
      }, 180)
    }

    const tryStart = (clientX: number, clientY: number, target: EventTarget | null, kind: 'touch' | 'mouse', touchId: number): boolean => {
      if (committing || g.edge || g.vdrag) return false
      const { swipeBack: enabled, onBack: backFn, full: isFull } = callbacksRef.current
      const isTopmost = openSheetStack[openSheetStack.length - 1] === dialog
      const rect = dialog.getBoundingClientRect()
      const el = target instanceof Element ? target : null

      const edge =
        !el?.closest(BLOCKED_EDGE_TARGETS) &&
        canStartEdgeSwipe({ clientX, sheetLeft: rect.left, full: isFull, disabled: !enabled, isTopmost })
      const fromHandle = Boolean(el?.closest(GRAB_HANDLE_SELECTOR))
      const vdrag =
        (kind === 'touch' || fromHandle) &&
        !el?.closest(BLOCKED_VDRAG_TARGETS) &&
        !(fromHandle && el?.closest('button, a')) &&
        canStartSheetDrag({ full: isFull, isTopmost, fromHandle, scrollTop: dialog.scrollTop })
      if (!edge && !vdrag) return false

      const stepMode = Boolean(backFn)
      g = {
        edge,
        vdrag,
        engaged: 'none',
        kind,
        touchId,
        fromHandle,
        startX: clientX,
        startY: clientY,
        lastX: clientX,
        lastY: clientY,
        lastTime: performance.now(),
        velocity: 0,
        distance: 0,
        armed: false,
        stepMode,
        edgeThreshold: stepMode ? EDGE_STEP_ARM_PX : edgeDismissThreshold(rect.width),
        vdragThreshold: sheetDismissThreshold(rect.height),
        indicatorY: clampIndicatorY(clientY - rect.top, rect.height || window.innerHeight),
      }
      return true
    }

    const stepMove = (clientX: number, clientY: number, preventNative?: () => void) => {
      if ((!g.edge && !g.vdrag) || committing) return
      const dx = clientX - g.startX
      const dy = clientY - g.startY

      if (g.engaged === 'none') {
        if (g.edge) {
          const d = classifyEdgeGesture(dx, dy)
          if (d === 'engage') {
            clearTimer()
            g.vdrag = false
            g.engaged = 'edge'
          } else if (d === 'cancel') {
            g.edge = false
          }
        }
        if (g.engaged === 'none' && g.vdrag) {
          if (!g.fromHandle && dialog.scrollTop > 1) {
            g.vdrag = false
          } else {
            const d = classifySheetDrag(dx, dy, g.fromHandle)
            if (d === 'engage') {
              clearTimer()
              g.edge = false
              g.engaged = 'vdrag'
            } else if (d === 'cancel') {
              g.vdrag = false
            }
          }
        }
        if (g.engaged === 'none') return
      }

      preventNative?.()
      const now = performance.now()
      const dt = Math.max(1, now - g.lastTime)
      const reduced = isReducedMotion()

      if (g.engaged === 'edge') {
        g.velocity = g.velocity * 0.4 + ((clientX - g.lastX) / dt) * 0.6
        g.lastX = clientX
        g.lastTime = now
        const travel = Math.max(0, dx - EDGE_DEADZONE_PX)
        const dist = g.stepMode ? dampEdgePull(travel, EDGE_STEP_MAX_PULL) : travel
        g.distance = dist
        const nextArmed = dist >= g.edgeThreshold
        if (nextArmed && !g.armed) hapticSelection()
        g.armed = nextArmed
        if (!reduced) {
          const targetEl = g.stepMode ? bodyRef.current : dialog
          if (targetEl) {
            targetEl.style.transition = 'none'
            targetEl.style.transform = `translate3d(${(g.stepMode ? Math.min(22, dist * 0.24) : dist).toFixed(1)}px, 0, 0)`
          }
        }
        updatePill(edgeProgress(dist, g.edgeThreshold), nextArmed, g.indicatorY, dist)
      } else {
        g.velocity = g.velocity * 0.4 + ((clientY - g.lastY) / dt) * 0.6
        g.lastY = clientY
        g.lastTime = now
        const rawDy = dy >= 0 ? Math.max(0, dy - SHEET_DRAG_DEADZONE_PX) : Math.min(0, dy + SHEET_DRAG_DEADZONE_PX)
        const offset = sheetDragOffset(rawDy)
        g.distance = Math.max(0, offset)
        const nextArmed = g.distance >= g.vdragThreshold
        if (nextArmed && !g.armed) hapticSelection()
        g.armed = nextArmed
        updateGrabBar(nextArmed, true)
        if (!reduced) {
          dialog.style.transition = 'none'
          dialog.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`
        }
      }
    }

    const finishGesture = (cancelled: boolean) => {
      if (!g.edge && !g.vdrag) return
      const done = g
      g = { ...IDLE_GESTURE }
      if (done.engaged === 'none') return
      const reduced = isReducedMotion()

      if (done.engaged === 'edge') {
        hidePill(true)
        const commit = !cancelled && shouldCommitEdgeSwipe({ distance: done.distance, velocityX: done.velocity, threshold: done.edgeThreshold })
        if (commit) {
          if (done.stepMode) {
            if (bodyRef.current) {
              bodyRef.current.style.transition = reduced ? 'none' : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)'
              bodyRef.current.style.transform = 'translate3d(0, 0, 0)'
              settleTimer = window.setTimeout(() => {
                if (bodyRef.current) bodyRef.current.style.transition = bodyRef.current.style.transform = ''
              }, 170)
            }
            callbacksRef.current.onBack?.()
            return
          }
          commitClose('translate3d(100%, 0, 0)')
          return
        }
        const snapEl = done.stepMode ? bodyRef.current : dialog
        if (snapEl && !reduced) {
          snapEl.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
          snapEl.style.transform = 'translate3d(0, 0, 0)'
        }
        settleTimer = window.setTimeout(resetVisuals, reduced ? 0 : 210)
      } else {
        updateGrabBar(false, false)
        const commit = !cancelled && shouldCommitSheetDismiss({ distance: done.distance, velocityY: done.velocity, threshold: done.vdragThreshold })
        if (commit) {
          commitClose('translate3d(0, 100%, 0)')
          return
        }
        if (!reduced) {
          dialog.style.transition = 'transform 200ms cubic-bezier(0.23, 1, 0.32, 1)'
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
      if ((!g.edge && !g.vdrag) || g.kind !== 'touch') return
      const t = Array.from(e.touches).find((item) => item.identifier === g.touchId)
      if (t) stepMove(t.clientX, t.clientY, () => { if (e.cancelable) e.preventDefault() })
    }

    const onTouchEnd = (e: TouchEvent) => {
      if ((!g.edge && !g.vdrag) || g.kind !== 'touch') return
      if (Array.from(e.changedTouches).some((item) => item.identifier === g.touchId)) finishGesture(false)
    }

    const onTouchCancel = () => {
      if ((g.edge || g.vdrag) && g.kind === 'touch') finishGesture(true)
    }

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      if (tryStart(e.clientX, e.clientY, e.target, 'mouse', -1)) {
        const interactive = e.target instanceof Element && Boolean(e.target.closest('input, textarea, select, [contenteditable="true"]'))
        if (!interactive) e.preventDefault()
      }
    }

    const onMouseMove = (e: MouseEvent) => {
      if ((!g.edge && !g.vdrag) || g.kind !== 'mouse') return
      if ((e.buttons & 1) === 0) return finishGesture(false)
      stepMove(e.clientX, e.clientY, () => e.preventDefault())
    }

    const onMouseUp = () => {
      if ((g.edge || g.vdrag) && g.kind === 'mouse') finishGesture(false)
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
      className={`sheet outline-none ${full ? 'sheet-full' : ''} ${full && wide ? 'sheet-wide' : ''} ${instant ? 'sheet-instant' : ''}`}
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
        className={`px-6 pb-[max(24px,env(safe-area-inset-bottom))] ${full ? `mx-auto ${wide ? 'sheet-wide-body' : 'max-w-[520px]'} pt-[max(8px,env(safe-area-inset-top))]` : 'pt-2'}`}
      >
        {!full && (
          <div
            data-testid="sheet-grab-handle"
            aria-hidden="true"
            className="mx-auto flex items-center justify-center"
            style={{ width: 96, height: 20, marginBottom: 4, touchAction: 'none', cursor: 'grab' }}
          >
            <span
              ref={grabBarRef}
              className="h-1 w-9 rounded-full bg-line-strong"
              style={{ transition: 'transform 160ms var(--ease-out), background-color 160ms var(--ease-out)' }}
            />
          </div>
        )}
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
