import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { LiftDemoSource } from '../../data/demos'
import { demoDisclosureText, isDataSaverOn, shouldContinueAfterRep, warmLiftDemo } from '../../lib/demoCache'
import { DemoFrame } from './DemoFrame'

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const wantsStillStart = () => prefersReducedMotion() || isDataSaverOn()

export interface LiftDemoProps {
  src: LiftDemoSource
  liftName: string
  describedById?: string
  /** Pause and reset when false (e.g., Sheet D open over stage, Sheet D closed, or stage on Load). */
  active?: boolean
  /** Warm Cache Storage via whole-file fetch before attaching video src so first play is 1 download. */
  cacheFirst?: boolean
  /** Warm even when Data Saver is enabled (true for explicit Sheet D tap). */
  forceWarm?: boolean
  /** Called if the clip fails to load so hosts (e.g. LiveSession stage) can fall back cleanly. */
  onLoadError?: () => void
  /** Cap initial auto-open playback duration (ms) when paired with `onAutoReturn` (whichever comes first with 3 reps). */
  autoReturnMs?: number
  /** Called once when initial auto-open playback finishes 3 reps or `autoReturnMs`, to return the stage to Load. */
  onAutoReturn?: () => void
  className?: string
  /** Optional lazy CSS class on the stage container (e.g. taller framing for 3D anatomy). */
  frameClassName?: string
  /** Optional sibling overlay rendered above the frame button (never nested inside `<button>`). */
  overlay?: ReactNode
}

function LiftDemoPlayer({
  src,
  liftName,
  describedById,
  active = true,
  cacheFirst = true,
  forceWarm = false,
  onLoadError,
  autoReturnMs,
  onAutoReturn,
  className = '',
  frameClassName = '',
  overlay,
}: LiftDemoProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const repsRef = useRef(0)
  const inViewRef = useRef(true)
  const onLoadErrorRef = useRef(onLoadError)
  const onAutoReturnRef = useRef(onAutoReturn)
  const autoReturnElapsedRef = useRef(0)
  const autoReturnedRef = useRef(false)

  useEffect(() => {
    onLoadErrorRef.current = onLoadError
  }, [onLoadError])

  useEffect(() => {
    onAutoReturnRef.current = onAutoReturn
  }, [onAutoReturn])

  const [videoSrc, setVideoSrc] = useState<string | null>(() => (cacheFirst ? null : src.video))
  const [waitingTap, setWaitingTap] = useState<boolean>(wantsStillStart)
  const [autoReturnCancelled, setAutoReturnCancelled] = useState<boolean>(wantsStillStart)
  const [userPaused, setUserPaused] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  const shouldAutoReturn = Boolean(onAutoReturn) && !autoReturnCancelled

  const triggerAutoReturn = useCallback(() => {
    if (autoReturnedRef.current) return
    autoReturnedRef.current = true
    onAutoReturnRef.current?.()
  }, [])

  const handleFailure = useCallback(() => {
    setFailed(true)
    setPlaying(false)
    onLoadErrorRef.current?.()
  }, [])

  const attemptPlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    const p = v.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (v.error) {
          handleFailure()
        } else {
          // Refused autoplay (e.g., iOS Low Power Mode): normal fallback to still + Play button.
          setWaitingTap(true)
          setPlaying(false)
        }
      })
    }
  }, [handleFailure])

  // Warm Cache Storage via whole-file request before attaching <video src> so first play is 1 download.
  useEffect(() => {
    if (!cacheFirst || !active || failed || videoSrc !== null) return
    let cancelled = false
    void warmLiftDemo(src, { force: forceWarm }).then((result) => {
      if (cancelled) return
      if (result === 'failed') {
        handleFailure()
      } else if (result === 'ok' || result === 'unavailable') {
        setVideoSrc(src.video)
      }
      // If 'skipped' (Data Saver without forceWarm), keep videoSrc null until explicit tap.
    })
    return () => {
      cancelled = true
    }
  }, [cacheFirst, active, failed, videoSrc, forceWarm, src, handleFailure])

  // Synchronize playback with `active` (pause & reset on inactive; auto-start when active & permitted).
  useEffect(() => {
    const v = videoRef.current
    if (!active) {
      if (v) {
        v.pause()
        try {
          v.currentTime = 0
        } catch {
          // Ignore if metadata is not loaded yet.
        }
      }
      repsRef.current = 0
      return
    }
    if (!videoSrc || failed || waitingTap || userPaused) return
    if (!inViewRef.current || document.visibilityState !== 'visible') return
    attemptPlay()
    return () => {
      v?.pause()
    }
  }, [active, videoSrc, failed, waitingTap, userPaused, attemptPlay])

  // Cap initial auto-open playback at `autoReturnMs` of active playback (tracking elapsed ms across rep boundaries / pauses).
  useEffect(() => {
    if (!active) {
      autoReturnElapsedRef.current = 0
      autoReturnedRef.current = false
      return
    }
    if (!shouldAutoReturn || autoReturnMs === undefined || autoReturnMs <= 0) return
    if (!playing || userPaused || waitingTap || failed || autoReturnedRef.current) return

    const remaining = Math.max(0, autoReturnMs - autoReturnElapsedRef.current)
    const startedAt = Date.now()
    const id = window.setTimeout(() => {
      autoReturnElapsedRef.current = autoReturnMs
      triggerAutoReturn()
    }, remaining)
    return () => {
      window.clearTimeout(id)
      autoReturnElapsedRef.current = Math.min(autoReturnMs, autoReturnElapsedRef.current + Math.max(0, Date.now() - startedAt))
    }
  }, [active, shouldAutoReturn, autoReturnMs, playing, userPaused, waitingTap, failed, triggerAutoReturn])

  // Auto-pause on document visibility change (tab hidden / app backgrounded).
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        videoRef.current?.pause()
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Auto-pause when scrolled out of view.
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        inViewRef.current = entry.isIntersecting
        if (!entry.isIntersecting) {
          videoRef.current?.pause()
        }
      },
      { threshold: 0.15 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const handleEnded = () => {
    const v = videoRef.current
    if (!v) return
    if (!shouldAutoReturn) {
      if (!userPaused && active) {
        v.currentTime = 0
        attemptPlay()
      }
      return
    }
    repsRef.current += 1
    if (shouldContinueAfterRep(repsRef.current)) {
      v.currentTime = 0
      attemptPlay()
    } else {
      v.pause()
      setPlaying(false)
      triggerAutoReturn()
    }
  }

  const handleToggle = () => {
    const v = videoRef.current
    if (active && playing && v && !v.paused) {
      setAutoReturnCancelled(true)
      setUserPaused(true)
      v.pause()
      return
    }
    setAutoReturnCancelled(true)
    setUserPaused(false)
    setWaitingTap(false)
    if (v?.ended) v.currentTime = 0
    if (!videoSrc) {
      setVideoSrc(src.video)
    } else {
      attemptPlay()
    }
  }

  const disclosure = demoDisclosureText(src.coach)

  if (failed) {
    return (
      <div className={className}>
        <DemoFrame src={src} frameClassName={frameClassName}>
          {overlay}
        </DemoFrame>
        <p data-testid="demo-disclosure" className="mt-1.5 t-small text-muted">
          {disclosure}
        </p>
      </div>
    )
  }

  const isAnatomy = src.coach === 'anatomy'
  const effectivePlaying = active && playing
  const effectiveReady = active && ready
  const showPlayOverlay = !effectivePlaying && (waitingTap || effectiveReady || userPaused)

  return (
    <div ref={containerRef} className={className}>
      <DemoFrame src={src} frameClassName={frameClassName}>
        <button
          type="button"
          onClick={handleToggle}
          aria-label={effectivePlaying ? `Pause demo of ${liftName}` : `Play demo of ${liftName}`}
          aria-describedby={describedById}
          // Paper frame uses fixed dark ink focus ring; dark anatomy stage uses fixed light ink.
          className={`absolute inset-0 size-full rounded-[14px] focus-visible:-outline-offset-4 ${
            isAnatomy ? 'fg-demo-focus' : 'focus-visible:outline-[#1a1b1d]'
          }`}
        >
          {videoSrc && (
            <video
              ref={videoRef}
              src={videoSrc}
              muted
              loop={!shouldAutoReturn}
              playsInline
              preload={waitingTap ? 'none' : 'auto'}
              disablePictureInPicture
              disableRemotePlayback
              controlsList="nodownload noremoteplayback nofullscreen"
              onPlaying={() => {
                setReady(true)
                setPlaying(true)
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={handleEnded}
              onError={handleFailure}
              className={`absolute inset-0 size-full ${isAnatomy ? 'object-contain' : 'object-cover'} transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                effectiveReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* Centered Play button when paused, reduced motion, or refused autoplay */}
          <span
            aria-hidden="true"
            data-testid="demo-play-chip"
            className={`pointer-events-none absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full shadow-md transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
              isAnatomy ? 'fg-demo-play' : 'bg-[#1a1b1d] text-[#f6f6f4]'
            } ${
              showPlayOverlay ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" />
            </svg>
          </span>

          {/* Bottom-right 44 px rounded-square Pause chip while playing (the whole frame is the tap target) */}
          <span
            aria-hidden="true"
            data-testid="demo-pause-chip"
            className={`pointer-events-none absolute right-2 bottom-2 grid size-11 place-items-center transition-opacity duration-150 ease-[var(--ease-out)] motion-reduce:transition-none ${
              effectivePlaying ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <span className="grid size-11 place-items-center rounded-[11px] bg-[#232427] text-[#f6f6f4] shadow-md">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <rect x="3.2" y="2.5" width="3.2" height="11" rx="1" />
                <rect x="9.6" y="2.5" width="3.2" height="11" rx="1" />
              </svg>
            </span>
          </span>
        </button>
        {overlay}
      </DemoFrame>
      <p data-testid="demo-disclosure" className="mt-1.5 t-small text-muted">
        {disclosure}
      </p>
    </div>
  )
}

/**
 * Shared 16:9 form demo player for LiveSession stage and LiftDetailsSheet (Sheet D).
 * Keyed by video URL so changing lifts starts a fresh player state with zero stale refs.
 */
export default function LiftDemo(props: LiftDemoProps) {
  return <LiftDemoPlayer key={props.src.video} {...props} />
}
