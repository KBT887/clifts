import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  PTR_CLAIM_SLOP,
  PTR_DEADZONE,
  PTR_HOLD_OFFSET,
  PTR_MAX_PULL,
  PTR_THRESHOLD,
  canStartPullRefresh,
  dampPullDistance,
  pullProgress,
  resolvePullIntent,
  type PullRefreshPhase,
} from '../lib/pullToRefresh'
import { hapticSelection } from '../lib/haptics'
import { refreshAppWithSwCheck } from '../lib/swUpdate'

export interface PullToRefreshProps {
  /** Primary vertical scroll container (<main>). */
  scrollRef: RefObject<HTMLElement | null>
  /** Whole app shell slab translated smoothly downward during pull/refresh. */
  shellRef: RefObject<HTMLDivElement | null>
  /** Disable when an overlay, onboarding, or live workout is active. */
  disabled?: boolean
}

interface PullGesture {
  active: boolean
  /** Claimed for pull-to-refresh: every further touchmove is preventDefault-ed so native scrolling never starts. */
  claimed: boolean
  /** Past the visual deadzone: the shell is following the finger. */
  engaged: boolean
  kind: 'touch' | 'mouse'
  touchId: number
  startX: number
  startY: number
  damped: number
  armed: boolean
}

const IDLE_GESTURE: PullGesture = {
  active: false,
  claimed: false,
  engaged: false,
  kind: 'touch',
  touchId: -1,
  startX: 0,
  startY: 0,
  damped: 0,
  armed: false,
}

const TOUCH_BLOCKED = 'input, textarea, select, [contenteditable="true"]'
const MOUSE_BLOCKED = 'a, button, input, textarea, select, label, [role="button"], [contenteditable="true"]'

/**
 * Native-feeling Pull-to-Refresh for both installed Home Screen PWAs (where iOS lacks browser pull-to-refresh)
 * and mobile/desktop web views. Translates the whole app shell via GPU translateY with elastic rubber-band
 * resistance, fills a machined Competition Emerald ring 1:1 with pull tension, and runs a fast network-bounded
 * Service Worker check + reload so slow gym networks never stall.
 */
export function PullToRefresh({ scrollRef, shellRef, disabled = false }: PullToRefreshProps) {
  const [phase, setPhase] = useState<PullRefreshPhase>('idle')
  const [updating, setUpdating] = useState(false)
  const pillRef = useRef<HTMLDivElement>(null)
  const arcRef = useRef<SVGCircleElement>(null)
  const ringWrapRef = useRef<HTMLSpanElement>(null)
  const gestureRef = useRef<PullGesture>({ ...IDLE_GESTURE })
  const phaseRef = useRef<PullRefreshPhase>('idle')
  const disabledRef = useRef(disabled)
  const clearTransformTimerRef = useRef<number | null>(null)
  const attachedRef = useRef<{ scrollEl: HTMLElement; shellEl: HTMLDivElement; detach: () => void } | null>(null)
  const [attachRetry, setAttachRetry] = useState(0)

  disabledRef.current = disabled
  phaseRef.current = phase

  // Detach only on unmount; the attach effect below re-attaches whenever the target elements change.
  useEffect(
    () => () => {
      attachedRef.current?.detach()
      attachedRef.current = null
    },
    [],
  )

  // Runs after every render so listeners follow <main> / the shell even if they mount late or are replaced
  // (lazy chunk timing, app-lock transitions, remounts). A null ref retries on the next frames.
  useEffect(() => {
    const scrollEl = scrollRef.current
    const shellEl = shellRef.current
    const current = attachedRef.current
    if (current && current.scrollEl === scrollEl && current.shellEl === shellEl) return
    current?.detach()
    attachedRef.current = null
    if (!scrollEl || !shellEl) {
      if (attachRetry >= 60) return
      const raf = window.requestAnimationFrame(() => setAttachRetry((n) => n + 1))
      return () => window.cancelAnimationFrame(raf)
    }

    const clearPendingReset = () => {
      if (clearTransformTimerRef.current !== null) {
        window.clearTimeout(clearTransformTimerRef.current)
        clearTransformTimerRef.current = null
      }
    }

    const setDraggingAttr = (dragging: boolean) => {
      if (dragging) {
        shellEl.setAttribute('data-ptr-dragging', 'true')
        pillRef.current?.setAttribute('data-ptr-dragging', 'true')
      } else {
        shellEl.removeAttribute('data-ptr-dragging')
        pillRef.current?.removeAttribute('data-ptr-dragging')
      }
    }

    const applyVisuals = (pull: number, activePhase: PullRefreshPhase) => {
      const progress = activePhase === 'refreshing' ? 1 : pullProgress(pull, PTR_THRESHOLD)
      const isVisible = pull > 1 || activePhase === 'refreshing'

      if (pull > 0) {
        shellEl.style.transform = `translateY(${pull.toFixed(1)}px)`
      } else {
        shellEl.style.transform = 'translateY(0px)'
      }

      const pill = pillRef.current
      if (pill) {
        const y = activePhase === 'refreshing' ? 12 : -36 + Math.min(1, pull / PTR_HOLD_OFFSET) * 48
        const scale = activePhase === 'refreshing' ? 1 : 0.84 + progress * 0.16
        const opacity = activePhase === 'refreshing' ? 1 : isVisible ? Math.min(1, pull / 26) : 0
        pill.style.transform = `translate3d(-50%, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`
        pill.style.opacity = opacity.toFixed(3)
      }

      if (arcRef.current && activePhase !== 'refreshing') {
        const dashOffset = 100 - progress * 100
        arcRef.current.style.strokeDashoffset = dashOffset.toFixed(2)
      }

      if (ringWrapRef.current && activePhase !== 'refreshing') {
        ringWrapRef.current.style.transform = `rotate(${(progress * 210).toFixed(1)}deg)`
      }
    }

    const settleToIdle = () => {
      setDraggingAttr(false)
      phaseRef.current = 'idle'
      setPhase('idle')
      setUpdating(false)
      applyVisuals(0, 'idle')
      clearPendingReset()
      clearTransformTimerRef.current = window.setTimeout(() => {
        if (phaseRef.current === 'idle' && !gestureRef.current.engaged) {
          shellEl.style.transform = ''
        }
      }, 300)
    }

    const triggerRefresh = () => {
      setDraggingAttr(false)
      phaseRef.current = 'refreshing'
      setPhase('refreshing')
      setUpdating(false)
      if (ringWrapRef.current) ringWrapRef.current.style.transform = ''
      if (arcRef.current) arcRef.current.style.strokeDashoffset = ''
      applyVisuals(PTR_HOLD_OFFSET, 'refreshing')

      let reloaded = false
      void refreshAppWithSwCheck({
        onUpdating: () => setUpdating(true),
        reload: () => {
          reloaded = true
          window.location.reload()
        },
      }).finally(() => {
        // Safety fallback if navigation is blocked/cancelled in a host environment: never leave the shell stuck.
        window.setTimeout(() => {
          if (!reloaded || phaseRef.current === 'refreshing') {
            settleToIdle()
          }
        }, 3500)
      })
    }

    const canBegin = (target: EventTarget | null, kind: 'touch' | 'mouse') => {
      if (
        !canStartPullRefresh({
          disabled: disabledRef.current,
          refreshing: phaseRef.current === 'refreshing',
          scrollTop: scrollEl.scrollTop,
          hasOpenDialog: Boolean(document.querySelector('dialog[open]')),
        })
      ) {
        return false
      }
      const el = target instanceof Element ? target : null
      if (el?.closest(kind === 'touch' ? TOUCH_BLOCKED : MOUSE_BLOCKED)) return false
      return true
    }

    const stepPull = (clientX: number, clientY: number, cancelNative?: () => void) => {
      const g = gestureRef.current
      if (!g.active) return

      const dx = clientX - g.startX
      const dy = clientY - g.startY

      if (!g.claimed) {
        // Touch claims early (iOS hands the gesture to native scrolling unless a touchmove is prevented before
        // the pan starts); mouse keeps the visual deadzone. Upward, sideways or scrolled: never touch the event.
        const intent = resolvePullIntent({
          dx,
          dy,
          scrollTop: scrollEl.scrollTop,
          slop: g.kind === 'touch' ? PTR_CLAIM_SLOP : PTR_DEADZONE,
        })
        if (intent === 'pending') return
        if (intent === 'release') {
          gestureRef.current = { ...IDLE_GESTURE }
          return
        }
        g.claimed = true
      }

      cancelNative?.()

      // Native scrolling is blocked for the rest of this touch, so a finger that reverses above its start point
      // scrolls the content 1:1 instead of freezing.
      if (dy < 0 && g.kind === 'touch') scrollEl.scrollTop = -dy

      if (!g.engaged) {
        if (dy <= PTR_DEADZONE) return
        clearPendingReset()
        g.engaged = true
        setDraggingAttr(true)
        phaseRef.current = 'pulling'
        setPhase('pulling')
      }

      const damped = dampPullDistance(Math.max(0, dy - PTR_DEADZONE), PTR_MAX_PULL)
      g.damped = damped

      const nextArmed = damped >= PTR_THRESHOLD
      if (nextArmed !== g.armed) {
        g.armed = nextArmed
        const nextPhase: PullRefreshPhase = nextArmed ? 'armed' : 'pulling'
        phaseRef.current = nextPhase
        setPhase(nextPhase)
        if (nextArmed) hapticSelection()
      }

      applyVisuals(damped, g.armed ? 'armed' : 'pulling')
    }

    const finishPull = (cancelled: boolean) => {
      const g = gestureRef.current
      if (!g.active) return
      const wasEngaged = g.engaged
      const shouldRefresh = !cancelled && wasEngaged && g.damped >= PTR_THRESHOLD
      gestureRef.current = { ...IDLE_GESTURE }

      if (!wasEngaged) return
      if (shouldRefresh) {
        triggerRefresh()
      } else {
        settleToIdle()
      }
    }

    const onTouchStart = (e: TouchEvent) => {
      if (gestureRef.current.active || e.touches.length !== 1) return
      if (!canBegin(e.target, 'touch')) return
      const t = e.touches[0]
      gestureRef.current = {
        active: true,
        claimed: false,
        engaged: false,
        kind: 'touch',
        touchId: t.identifier,
        startX: t.clientX,
        startY: t.clientY,
        damped: 0,
        armed: false,
      }
    }

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current
      if (!g.active || g.kind !== 'touch') return
      const t = Array.from(e.touches).find((item) => item.identifier === g.touchId)
      if (!t) return
      stepPull(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault()
      })
    }

    const onTouchEnd = (e: TouchEvent) => {
      const g = gestureRef.current
      if (!g.active || g.kind !== 'touch') return
      const ended = Array.from(e.changedTouches).some((item) => item.identifier === g.touchId)
      if (ended) finishPull(false)
    }

    const onTouchCancel = () => {
      if (gestureRef.current.active && gestureRef.current.kind === 'touch') {
        finishPull(true)
      }
    }

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || gestureRef.current.active) return
      if (!canBegin(e.target, 'mouse')) return
      gestureRef.current = {
        active: true,
        claimed: false,
        engaged: false,
        kind: 'mouse',
        touchId: -1,
        startX: e.clientX,
        startY: e.clientY,
        damped: 0,
        armed: false,
      }
    }

    const onMouseMove = (e: MouseEvent) => {
      const g = gestureRef.current
      if (!g.active || g.kind !== 'mouse') return
      stepPull(e.clientX, e.clientY)
    }

    const onMouseUp = () => {
      if (gestureRef.current.active && gestureRef.current.kind === 'mouse') {
        finishPull(false)
      }
    }

    scrollEl.addEventListener('touchstart', onTouchStart, { passive: true })
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: false })
    scrollEl.addEventListener('touchend', onTouchEnd, { passive: true })
    scrollEl.addEventListener('touchcancel', onTouchCancel, { passive: true })
    scrollEl.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)

    attachedRef.current = {
      scrollEl,
      shellEl,
      detach: () => {
        gestureRef.current = { ...IDLE_GESTURE }
        clearPendingReset()
        setDraggingAttr(false)
        shellEl.style.transform = ''
        scrollEl.removeEventListener('touchstart', onTouchStart)
        scrollEl.removeEventListener('touchmove', onTouchMove)
        scrollEl.removeEventListener('touchend', onTouchEnd)
        scrollEl.removeEventListener('touchcancel', onTouchCancel)
        scrollEl.removeEventListener('mousedown', onMouseDown)
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
      },
    }
  })

  const label =
    phase === 'refreshing'
      ? updating
        ? 'Updating app...'
        : 'Refreshing...'
      : phase === 'armed'
        ? 'Release to refresh'
        : 'Pull to refresh'

  return (
    <div
      ref={pillRef}
      role="status"
      aria-live="polite"
      aria-hidden={phase === 'idle'}
      data-testid="pull-to-refresh"
      data-ptr-phase={phase}
      className={`ptr-pill glass-chrome pointer-events-none absolute top-[env(safe-area-inset-top)] left-1/2 z-30 inline-flex h-10 items-center gap-2.5 rounded-full border px-3.5 whitespace-nowrap select-none ${
        phase === 'armed' ? 'ptr-pill-armed' : ''
      }`}
      style={{ transform: 'translate3d(-50%, -36px, 0) scale(0.84)', opacity: 0 }}
    >
      <span
        ref={ringWrapRef}
        className={`relative grid size-5 shrink-0 place-items-center ${
          phase === 'armed' ? 'ptr-ring-armed' : ''
        }`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          className={`size-5 ${phase === 'refreshing' ? 'ptr-spin' : ''}`}
          fill="none"
        >
          {/* Recessed machined ring track */}
          <circle
            cx="12"
            cy="12"
            r="8.75"
            stroke="currentColor"
            strokeOpacity="0.18"
            strokeWidth="2.4"
          />
          {/* Competition Emerald pull-tension / indeterminate refresh arc */}
          <circle
            ref={arcRef}
            cx="12"
            cy="12"
            r="8.75"
            pathLength={100}
            stroke="var(--emerald-end)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="100"
            strokeDashoffset={phase === 'refreshing' ? 62 : 100}
            transform="rotate(-90 12 12)"
            className={phase === 'refreshing' ? 'ptr-arc-dash' : ''}
          />
          {/* Subtle C' Lifts plate pips at center collar once armed or refreshing */}
          <circle
            cx="9.8"
            cy="12"
            r="1.35"
            fill="var(--plate-red)"
            className={`ptr-pip ${phase === 'armed' || phase === 'refreshing' ? 'opacity-100 scale-100' : 'opacity-0 scale-75'}`}
          />
          <circle
            cx="14.2"
            cy="12"
            r="1.35"
            fill="var(--emerald-end)"
            className={`ptr-pip ${phase === 'armed' || phase === 'refreshing' ? 'opacity-100 scale-100' : 'opacity-0 scale-75'}`}
          />
        </svg>
      </span>
      <span
        className={`text-[12.5px] leading-none font-semibold tracking-[-0.01em] ${
          phase === 'pulling' ? 'text-muted' : 'text-ink'
        }`}
      >
        {label}
      </span>
    </div>
  )
}
