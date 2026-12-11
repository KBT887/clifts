import { useEffect, useRef, useState } from 'react'
import type { LiftDemoSource } from '../../data/demos'
import { DemoFrame } from './DemoFrame'

const wantsStill = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData

/** Looping demo clip over its poster. One button: tap pauses or plays. A clip that cannot load leaves the poster alone. */
export default function LiftDemo({ src }: { src: LiftDemoSource }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [still, setStill] = useState(wantsStill)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  // A refused autoplay (iOS Low Power Mode) is not a failure: fall back to the play button.
  // A cached clip can load, or fail, before React commits this lazy tree, and its events are then
  // missed: so a load error is also read from the element here, and `ready` waits for `playing`, not `canplay`.
  const play = () => {
    const v = ref.current
    v?.play().catch(() => (v.error ? setFailed(true) : setStill(true)))
  }
  useEffect(() => {
    if (!still) play()
  }, [still])

  if (failed) return <DemoFrame src={src} />
  return (
    <div>
      <DemoFrame src={src}>
        <button
          type="button"
          onClick={() => (ref.current?.paused ? play() : ref.current?.pause())}
          aria-label={`${playing ? 'Pause' : 'Play'} demo`}
          // The card is light in both themes, so the focus ring and the glyph use fixed dark ink.
          className="absolute inset-0 size-full rounded-xl focus-visible:outline-[#1a1b1d] focus-visible:-outline-offset-4"
        >
          <video
            ref={ref}
            src={src.video}
            muted
            loop
            playsInline
            preload={still ? 'none' : 'auto'}
            disablePictureInPicture
            disableRemotePlayback
            controlsList="nodownload noremoteplayback nofullscreen"
            onPlaying={() => setReady(true)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => setFailed(true)}
            className={`demo-media absolute inset-0 size-full object-cover transition-opacity duration-200 ease-[var(--ease-out)] ${ready ? 'opacity-100' : 'opacity-0'}`}
          />
          <span
            aria-hidden="true"
            className={`absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#1a1b1d] text-[#f6f6f4] transition-opacity duration-200 ease-[var(--ease-out)] ${playing || !(ready || still) ? 'opacity-0' : 'opacity-100'}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" />
            </svg>
          </span>
        </button>
      </DemoFrame>
      {src.preview && <p className="mt-1.5 t-small text-muted">Watermarked preview. Laptop only, not in the app.</p>}
    </div>
  )
}
