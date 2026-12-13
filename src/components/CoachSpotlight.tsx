import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import {
  SPOTLIGHT_DRAG_DEADZONE,
  SPOTLIGHT_MAX_DRAG,
  fitProgress,
  resolveFitSnap,
  rubberBandOffset,
} from '../lib/spotlightDrag'

interface DragSession {
  active: boolean
  engaged: boolean
  pointerId: number
  startX: number
  startY: number
  baseOffset: number
  currentOffset: number
  lastY: number
  lastTime: number
  velocityY: number
}

const IDLE_DRAG: DragSession = {
  active: false,
  engaged: false,
  pointerId: -1,
  startX: 0,
  startY: 0,
  baseOffset: 0,
  currentOffset: 0,
  lastY: 0,
  lastTime: 0,
  velocityY: 0,
}

export interface CoachSpotlightProps {
  /** Top-left emerald status badge (e.g. "Your coach", "Today's check-in"). */
  badge: string
  /** Top-right frosted coach tag (e.g. "Theo · Straight"). */
  tag: string
  /** Full-body coach portrait(s) rendered inside the 404px Studio Glass stage. */
  art: ReactNode
  /** Widens the studio floor shadow when two coaches stand side by side. */
  dual?: boolean
  /** Accessible heading id for the briefing card section. */
  labelledBy?: string
  /** Uppercase emerald eyebrow shown on the left of the drag header. */
  eyebrow: string
  /** Heading + voice-rail introduction block directly inside the draggable top zone. */
  intro: ReactNode
  /** Lower interactive body (chips, CoachKitBanner, Coach on deck switcher). */
  children: ReactNode
  /** Test ID for the outer spotlight section. */
  testId?: string
  /** Extra classes for the outer spotlight section. */
  className?: string
}

/**
 * Interactive Editorial Briefing Spotlight shared by CoachWelcome and DailyCoachCheckin.
 * - Default (Briefing) framing shows a crisp 3/4 portrait (head, torso, and shorts/bottoms clearly visible).
 * - Pulling the card header/intro down (or tapping "Full fit" / the grabber pill) smoothly glides the card
 *   down via GPU translateY to reveal the complete head-to-sneakers outfit on the rim-lit Studio Glass stage.
 */
export function CoachSpotlight({
  badge,
  tag,
  art,
  dual = false,
  labelledBy,
  eyebrow,
  intro,
  children,
  testId,
  className = '',
}: CoachSpotlightProps) {
  const [fullFit, setFullFit] = useState(false)
  const stageId = useId()
  const rootRef = useRef<HTMLElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const fadeRef = useRef<HTMLDivElement>(null)
  const floorRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragSession>({ ...IDLE_DRAG })
  const suppressClickRef = useRef(false)

  const applyVisualOffset = (offset: number) => {
    const p = fitProgress(offset, SPOTLIGHT_MAX_DRAG)
    if (cardRef.current) {
      cardRef.current.style.transform = `translateY(${offset.toFixed(1)}px)`
    }
    if (fadeRef.current) {
      fadeRef.current.style.opacity = (1 - p).toFixed(3)
    }
    if (floorRef.current) {
      floorRef.current.style.opacity = (0.18 + 0.82 * p).toFixed(3)
    }
  }

  useEffect(() => {
    if (dragRef.current.engaged) return
    applyVisualOffset(fullFit ? SPOTLIGHT_MAX_DRAG : 0)
  }, [fullFit])

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (dragRef.current.active) return

    const target = e.target as Element | null
    if (target?.closest('[data-spotlight-toggle]')) return
    if (target?.closest('a, button:not([data-spotlight-grabber]), input, select, textarea')) return

    const baseOffset = fullFit ? SPOTLIGHT_MAX_DRAG : 0
    dragRef.current = {
      active: true,
      engaged: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOffset,
      currentOffset: baseOffset,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
    }
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d.active || d.pointerId !== e.pointerId) return

    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY

    if (!d.engaged) {
      if (Math.abs(dy) < SPOTLIGHT_DRAG_DEADZONE && Math.abs(dx) < SPOTLIGHT_DRAG_DEADZONE) return
      if (Math.abs(dx) > Math.abs(dy)) {
        dragRef.current = { ...IDLE_DRAG }
        return
      }
      d.engaged = true
      rootRef.current?.setAttribute('data-dragging', 'true')
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // Synthetic pointer events in tests may not have an active browser pointer to capture.
      }
    }

    const now = performance.now()
    const dt = now - d.lastTime
    if (dt > 0) {
      const instantVy = (e.clientY - d.lastY) / dt
      d.velocityY = d.velocityY === 0 ? instantVy : 0.65 * instantVy + 0.35 * d.velocityY
    }
    d.lastY = e.clientY
    d.lastTime = now

    const damped = rubberBandOffset(d.baseOffset + dy, 0, SPOTLIGHT_MAX_DRAG)
    d.currentOffset = damped
    applyVisualOffset(damped)
  }

  const finishDrag = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = dragRef.current
    if (!d.active || d.pointerId !== e.pointerId) return

    const wasEngaged = d.engaged
    const finalOffset = d.currentOffset
    const finalVelocity = d.velocityY
    dragRef.current = { ...IDLE_DRAG }
    rootRef.current?.removeAttribute('data-dragging')

    if (wasEngaged) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignore if capture was already released.
      }
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
      const nextFullFit = cancelled ? fullFit : resolveFitSnap(finalOffset, finalVelocity, SPOTLIGHT_MAX_DRAG)
      applyVisualOffset(nextFullFit ? SPOTLIGHT_MAX_DRAG : 0)
      setFullFit(nextFullFit)
    }
  }

  const toggleFit = () => {
    setFullFit((prev) => !prev)
  }

  const handleGrabberClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    toggleFit()
  }

  return (
    <section
      ref={rootRef}
      data-testid={testId}
      aria-labelledby={labelledBy}
      className={`pt-1 ${className}`}
      style={{ paddingBottom: fullFit ? SPOTLIGHT_MAX_DRAG + 8 : 8 }}
    >
      {/* Rim-lit Studio Glass full-body stage (Default card shows crisp 3/4 fit; drag down reveals head-to-sneakers) */}
      <div
        id={stageId}
        data-testid="coach-spotlight-stage"
        className="coach-spotlight-hero coach-welcome-hero-in relative flex h-[388px] items-start justify-center overflow-hidden rounded-[28px]"
      >
        <div className="absolute inset-x-3.5 top-3.5 z-10 flex items-center justify-between gap-2">
          <span className="easy-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold leading-none whitespace-nowrap">
            <span className="size-1.5 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
            {badge}
          </span>
          <span className="coach-spotlight-tag inline-flex h-7 items-center rounded-full px-3 text-[11.5px] font-semibold leading-none whitespace-nowrap">
            {tag}
          </span>
        </div>

        {/* Soft studio ground shadow that grounds the sneakers when the full fit is revealed */}
        <div
          ref={floorRef}
          aria-hidden="true"
          className={`coach-stage-floor coach-spotlight-fade-layer pointer-events-none absolute bottom-[16px] left-1/2 z-[1] h-3.5 -translate-x-1/2 rounded-full ${
            dual ? 'w-56' : 'w-36'
          }`}
          style={{ opacity: 0.18 }}
        />

        {art}

        {/* Subtle lip soften right behind the card's default overlap edge; fades completely out in Full Fit */}
        <div
          ref={fadeRef}
          aria-hidden="true"
          className="coach-spotlight-fade-soft coach-spotlight-fade-layer pointer-events-none absolute inset-x-0 top-[212px] z-[4] h-12"
        />
      </div>

      {/* Draggable Satin Briefing Card: pull header/intro down or tap handle / Full fit to inspect full outfit */}
      <div className="coach-welcome-card-in relative z-10 -mt-[132px]">
        <div
          ref={cardRef}
          data-testid="coach-spotlight-card"
          data-fit-state={fullFit ? 'full' : 'briefing'}
          className="satin-card coach-spotlight-card flex flex-col gap-2 rounded-3xl border border-line bg-surface px-4 pt-2 pb-3.5"
        >
          {/* Draggable top zone: grabber pill + eyebrow/toggle + heading + coach intro */}
          <div
            data-testid="coach-spotlight-drag-zone"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => finishDrag(e, false)}
            onPointerCancel={(e) => finishDrag(e, true)}
            className="coach-drag-zone flex flex-col gap-2 select-none"
          >
            <button
              type="button"
              data-spotlight-grabber
              data-testid="coach-spotlight-handle"
              aria-expanded={fullFit}
              aria-controls={stageId}
              aria-label={fullFit ? 'Pull card up to return to briefing' : 'Pull card down to see full outfit'}
              onClick={handleGrabberClick}
              className="mx-auto -mt-0.5 flex h-5 w-24 items-center justify-center rounded-full focus-visible:outline-offset-0"
            >
              <span className="coach-drag-pill block h-1 w-10 rounded-full" aria-hidden="true" />
            </button>

            <div className="flex items-center justify-between gap-2">
              <p className="easy-ink min-w-0 truncate text-[11px] font-bold uppercase tracking-[0.08em]">
                {eyebrow}
              </p>
              <button
                type="button"
                data-spotlight-toggle
                data-testid="coach-fit-toggle"
                aria-expanded={fullFit}
                aria-controls={stageId}
                onClick={toggleFit}
                className="press glass-pill inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold leading-none whitespace-nowrap text-ink"
              >
                <span>{fullFit ? 'Briefing' : 'Full fit'}</span>
                <svg
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`coach-fit-chevron size-3 shrink-0 ${fullFit ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                >
                  <path d="M3.5 5.25L7 8.75L10.5 5.25" />
                </svg>
              </button>
            </div>

            {intro}
          </div>

          {children}
        </div>
      </div>
    </section>
  )
}
