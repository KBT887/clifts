import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { CoachSex } from '../lib/coach'
import {
  SPOTLIGHT_DRAG_DEADZONE,
  SPOTLIGHT_MAX_DRAG,
  fitProgress,
  resolveFitSnap,
  rubberBandOffset,
} from '../lib/spotlightDrag'

export function CoachSilhouette({ sex }: { sex: CoachSex }) {
  return (
    <svg viewBox="0 0 120 180" className="mt-14 h-64 w-auto opacity-85" aria-hidden="true">
      {sex === 'female' && (
        <path
          d="M72 24c10 0 16 8 16 18 0 6-2.5 11.5-6.5 15-2-7-5-13-12-17z"
          fill="var(--bg-surface)"
          stroke="var(--text-ink)"
          strokeOpacity="0.28"
          strokeWidth="2"
        />
      )}
      <circle cx="60" cy="40" r="20" fill="var(--text-ink)" fillOpacity="0.88" />
      <path d="M28 118c4-28 16-42 32-42s28 14 32 42v42H28z" fill="var(--text-ink)" fillOpacity="0.72" />
    </svg>
  )
}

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
  const floorRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragSession>({ ...IDLE_DRAG })
  const suppressClickRef = useRef(false)

  const applyVisualOffset = (offset: number) => {
    const p = fitProgress(offset, SPOTLIGHT_MAX_DRAG)
    if (cardRef.current) {
      cardRef.current.style.transform = `translateY(${offset.toFixed(1)}px)`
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
      className={className}
      style={{ paddingBottom: fullFit ? SPOTLIGHT_MAX_DRAG + 8 : 8 }}
    >
      {/* Open studio full-body stage: zero pills over the portrait; pull card down to reveal full fit */}
      <div
        id={stageId}
        data-testid="coach-spotlight-stage"
        className="coach-spotlight-hero coach-welcome-hero-in relative flex items-start justify-center overflow-hidden"
      >
        <div
          ref={floorRef}
          aria-hidden="true"
          className={`coach-stage-floor coach-spotlight-fade-layer pointer-events-none absolute left-1/2 h-3.5 -translate-x-1/2 rounded-full ${
            dual ? 'w-56' : 'w-36'
          }`}
          style={{ opacity: 0.18 }}
        />

        {art}
      </div>

      {/* Draggable Editorial Briefing Card */}
      <div className="coach-welcome-card-in coach-card-wrap relative z-10">
        <div
          ref={cardRef}
          data-testid="coach-spotlight-card"
          data-fit-state={fullFit ? 'full' : 'briefing'}
          className="coach-spotlight-card relative flex flex-col gap-2.5 rounded-3xl px-5 pt-4 pb-4"
        >
          {/* Draggable top zone: grabber pill + quiet status/toggle + heading + coach intro */}
          <div
            data-testid="coach-spotlight-drag-zone"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => finishDrag(e, false)}
            onPointerCancel={(e) => finishDrag(e, true)}
            className="coach-drag-zone flex flex-col gap-1.5 select-none"
          >
            <button
              type="button"
              data-spotlight-grabber
              data-testid="coach-spotlight-handle"
              aria-expanded={fullFit}
              aria-controls={stageId}
              aria-label={fullFit ? 'Pull card up to return to briefing' : 'Pull card down to see full outfit'}
              onClick={handleGrabberClick}
              className="coach-grab-btn absolute top-0 left-1/2 flex -translate-x-1/2 items-start justify-center rounded-full focus-visible:outline-offset-0"
            >
              <span className="coach-drag-pill block h-1 w-9 rounded-full" aria-hidden="true" />
            </button>

            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex min-w-0 items-center gap-1.5 truncate text-[12px] leading-[16px] font-semibold text-muted">
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
                <span className="truncate">{badge || eyebrow}</span>
              </p>
              <button
                type="button"
                data-spotlight-toggle
                data-testid="coach-fit-toggle"
                aria-expanded={fullFit}
                aria-controls={stageId}
                onClick={toggleFit}
                className="press hover-dim -mr-1.5 inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full px-1.5 text-[12px] font-semibold leading-none whitespace-nowrap text-muted"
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

            {tag && <p className="text-[12px] leading-[16px] font-medium text-muted">{tag}</p>}
          </div>

          {children}
        </div>
      </div>
    </section>
  )
}
