import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import '../../styles/v32-progress.css'
import { BodyMap } from '../../components/BodyMap'
import { CoachAvatar } from '../../components/CoachAvatar'
import { FIGURE_PAIR } from '../../data/bodyart'
import { liftCoachingFor } from '../../data/coaching'
import { formGuideCoachLine, useFormGuideState, type FormCheckpoint, type FormGuideSelection } from '../../data/formGuides'
import { formatTargetMuscles, type MuscleId } from '../../data/muscles'
import type { BodyFigure, CoachChoice, CoachStyle, Exercise } from '../../db'
import { cleanBodyFigure } from '../../lib/bodyFigure'
import { COACH_NAMES, coachStyleLabel, nextCoachStyle, pickCoachForDate } from '../../lib/coach'
import { DEMO_CACHE_NAME, isDataSaverOn, touchDemoLru } from '../../lib/demoCache'
import { hapticSelection } from '../../lib/haptics'

type OverviewMode = 'rep' | 'orbit'
type PlaybackRate = 1 | 0.5 | 0.75

export interface FormGuideSheetProps {
  open: boolean
  onClose: () => void
  liftId: string
  liftName: string
  lift?: Exercise
  figure?: BodyFigure
  initialCheckpoint?: FormGuideSelection
  coachChoice?: CoachChoice
  coachStyle?: CoachStyle
  showCoach?: boolean
  onChangeCoachStyle?: (style: CoachStyle) => void
}

const ICONS = {
  check: 'M4 12l5 5L20 6',
  x: 'M6 6l12 12M6 18 18 6',
  sliders: 'M4 7h4m4 0h8M4 17h9m4 0h3M8 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0M13 17a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hide: 'M3 3l18 18M6 7l-4 5q6 8 13 5M10 5q7-1 12 7l-3 3',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  shrink: 'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
  back: 'M20 12H4m7-7-7 7 7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  chev: 'M9 5l7 7-7 7',
} as const

const Icon = ({ n, s = 18 }: { n: keyof typeof ICONS; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[n]} />
  </svg>
)

function TipBtn({
  label,
  tip,
  pressed,
  expanded,
  bottom,
  cls,
  wrapCls = '',
  testId,
  onAct,
  children,
}: {
  label: string
  tip: string
  pressed?: boolean
  expanded?: boolean
  bottom?: boolean
  cls: string
  wrapCls?: string
  testId?: string
  onAct: () => void
  children: ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const h = useRef<{ t: number; h: number; held: boolean; p: [number, number] | null }>({ t: 0, h: 0, held: false, p: null })
  useEffect(() => {
    const r = h.current
    return () => {
      clearTimeout(r.t)
      clearTimeout(r.h)
    }
  }, [])
  const hide = () => {
    clearTimeout(h.current.h)
    setOpen(false)
  }
  return (
    <span className={`fg-tip-wrap${open ? ' fg-tip-show' : ''}${bottom ? ' fg-tip-bottom' : ''} ${wrapCls}`}>
      <button
        type="button"
        data-testid={testId}
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        aria-describedby={id}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button > 0) return
          const r = h.current
          r.held = false
          r.p = [e.clientX, e.clientY]
          clearTimeout(r.t)
          clearTimeout(r.h)
          r.t = window.setTimeout(() => {
            r.held = true
            setOpen(true)
          }, 420)
        }}
        onPointerMove={(e) => {
          const r = h.current
          if (r.p && (Math.abs(e.clientX - r.p[0]) > 10 || Math.abs(e.clientY - r.p[1]) > 10)) {
            clearTimeout(r.t)
            r.p = null
          }
        }}
        onPointerUp={() => {
          const r = h.current
          clearTimeout(r.t)
          r.p = null
          if (r.held) r.h = window.setTimeout(() => setOpen(false), 2200)
        }}
        onPointerCancel={() => {
          clearTimeout(h.current.t)
          h.current.p = null
          h.current.held = false
          hide()
        }}
        onClick={(e) => {
          if (h.current.held) {
            h.current.held = false
            e.preventDefault()
            e.stopPropagation()
            return
          }
          hide()
          onAct()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            hide()
          }
        }}
        className={`press ${cls}`}
      >
        {children}
      </button>
      <span id={id} role="tooltip" className="fg-tip">{tip}</span>
    </span>
  )
}

/** Loading, offline and error copy, always with a way out. */
function FormGuideNotice({ title, message, busy, onClose, onRetry }: { title: string; message: string; busy?: boolean; onClose: () => void; onRetry?: () => void }) {
  return (
    <div className="fg-notice" role={busy ? 'status' : 'alert'} data-testid={busy ? 'fg-loading' : 'fg-error'}>
      {busy && <span className="fg-spinner" aria-hidden="true" />}
      <h2 className="fg-notice-title">{title}</h2>
      <p className="fg-notice-msg">{message}</p>
      <div className="fg-notice-actions">
        {onRetry && <button type="button" data-testid="fg-retry" onClick={onRetry} className="press fg-notice-btn">Try again</button>}
        <button type="button" data-testid="fg-notice-close" onClick={onClose} className="press fg-notice-btn fg-notice-primary">Close</button>
      </div>
    </div>
  )
}

async function warmUrls(urls: readonly string[], liftId?: string): Promise<void> {
  if (isDataSaverOn() || typeof caches === 'undefined') return
  if (liftId) touchDemoLru(liftId)
  try {
    const cache = await caches.open(DEMO_CACHE_NAME)
    await Promise.allSettled(urls.map(async (u) => (!(await cache.match(u)) ? cache.add(u) : undefined)))
  } catch {
    // Non-fatal offline or under restricted storage.
  }
}

const wrap = (step: number) => ((step % 24) + 24) % 24
const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

/** Approved Direction E 3D Form Guide: minimal header, faint equator drag-to-360°, swipeable dock, and eye tooltip. */
export default function FormGuideSheet({
  open,
  onClose,
  liftId,
  liftName,
  lift,
  figure = 'male',
  initialCheckpoint = 'overview',
  coachChoice = 'both',
  coachStyle = 'explain',
  showCoach = true,
  onChangeCoachStyle,
}: FormGuideSheetProps) {
  const eqId = useId().replace(/:/g, '')
  const drawerTitleId = useId()
  const checksTitleId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const dockRef = useRef<HTMLElement>(null)
  const eqDialRef = useRef<HTMLDivElement>(null)
  const drawerCloseRef = useRef<HTMLButtonElement>(null)
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([])
  const openerRef = useRef<HTMLElement | null>(null)
  const wasDetailsRef = useRef(false)
  const dragRef = useRef<{
    id: number; sx: number; sy: number; sf: number; ss: number; span: number; moved: boolean; active: boolean; fromRep: boolean; sec: number
  } | null>(null)
  const dockSwipe = useRef<{ id: number; sx: number; sy: number; active: boolean } | null>(null)
  const skipDockClick = useRef(false)
  const skipStageClick = useRef(false)
  const spinRef = useRef(0)
  // One orbit seek in flight at a time: orbit clips have a single keyframe, so each seek decodes from the start.
  const seekRef = useRef<{ busy: boolean; at: number; want: number | null }>({ busy: false, at: 0, want: null })

  const { guide, status: loadStatus, retry: retryLoad } = useFormGuideState(liftId, open)
  const coaching = useMemo(() => (lift ? liftCoachingFor(lift) : undefined), [lift])
  const muscles = useMemo(
    () => (lift ? formatTargetMuscles(lift.primaryMuscles, lift.secondaryMuscles) : { primary: '', secondary: '', summary: '' }),
    [lift],
  )
  const mapLevels = useMemo(() => {
    const out: Partial<Record<MuscleId, number>> = {}
    if (lift) {
      for (const m of lift.secondaryMuscles) out[m] = 0.45
      for (const m of lift.primaryMuscles) out[m] = 1
    }
    return out
  }, [lift])
  const coachSex = pickCoachForDate(coachChoice)
  const [frontFigure, backFigure] = FIGURE_PAIR[cleanBodyFigure(figure)]

  const [selected, setSelected] = useState<FormGuideSelection>(initialCheckpoint)
  const [mode, setMode] = useState<OverviewMode>('rep')
  const [rate, setRate] = useState<PlaybackRate>(1)
  const [step, setStep] = useState(0)
  const [spin, setSpin] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hiOn, setHiOn] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const [dockY, setDockY] = useState(0)
  const [swiping, setSwiping] = useState(false)
  const [details, setDetails] = useState(false)
  const [stills, setStills] = useState<boolean>(() => isDataSaverOn())
  const [mistakes, setMistakes] = useState<Partial<Record<string, boolean>>>({})
  const [visited, setVisited] = useState<Partial<Record<string, boolean>>>({})
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [imgErr, setImgErr] = useState<Record<string, boolean>>({})
  const [tips, setTips] = useState(false)
  const [status, setStatus] = useState('')

  const hasGuide = Boolean(guide)
  // The same <dialog> element stays mounted from the loading state through the loaded guide.
  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    const meta = document.querySelector('meta[name="theme-color"]')
    const prev = meta?.getAttribute('content') ?? null
    if (open) {
      if (!d.open) d.showModal()
      d.focus({ preventScroll: true })
      meta?.setAttribute('content', '#000000')
    } else if (d.open) d.close()
    return () => {
      if (meta && prev !== null) meta.setAttribute('content', prev)
      if (d.open) d.close()
    }
  }, [open])

  // Loading notice buttons go away when the guide arrives: put focus back on the dialog, not <body>.
  useEffect(() => {
    const d = dialogRef.current
    if (open && hasGuide && d && !d.contains(document.activeElement)) d.focus({ preventScroll: true })
  }, [open, hasGuide])

  // No guide exists for this lift at all: nothing to show or retry.
  useEffect(() => {
    if (open && loadStatus === 'missing') onClose()
  }, [open, loadStatus, onClose])

  // Opening warms the rep clip, its poster and the checkpoint stills; orbit media waits for the first turn.
  const warmList = useMemo(
    () =>
      guide
        ? [guide.rep.poster, guide.rep.video, ...guide.checkpoints.flatMap((c) => (c.mistakeImage ? [c.correctImage, c.mistakeImage] : [c.correctImage]))]
        : [],
    [guide],
  )
  useEffect(() => {
    if (open && !stills && warmList.length > 0) void warmUrls(warmList, liftId)
  }, [open, stills, warmList, liftId])

  const activeCp: FormCheckpoint | null = selected === 'overview' || !guide ? null : guide.checkpoints.find((c) => c.id === selected) ?? null
  const isMistake = Boolean(activeCp?.mistakeImage && mistakes[activeCp.id])
  const media = guide ? (mode === 'orbit' ? guide.orbit : guide.rep) : null
  const showMotion = Boolean(selected === 'overview' && media && !stills && !failed)
  const deg = wrap(step) * 15

  // Keeps only the latest target while a seek is decoding; `onSeeked` issues it.
  const seekOrbit = useCallback((st: number) => {
    const v = videoRef.current
    const s = seekRef.current
    if (!v || v.dataset.mode !== 'orbit' || !v.duration || !Number.isFinite(v.duration)) return
    const now = performance.now()
    // A seek that never reported back (decoder hiccup) must not block scrubbing forever.
    if ((s.busy || v.seeking) && now - s.at < 1500) {
      s.want = st
      return
    }
    s.want = null
    const t = Math.min((wrap(st) / 24) * v.duration, Math.max(0, v.duration - 0.01))
    if (Math.abs(v.currentTime - t) < 0.001) {
      s.busy = false
      return
    }
    s.busy = true
    s.at = now
    v.currentTime = t
  }, [])

  const onOrbitSeeked = () => {
    const s = seekRef.current
    s.busy = false
    if (s.want !== null) seekOrbit(s.want)
  }

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (!open || !showMotion || details) {
      v.pause()
      return
    }
    if (mode === 'rep') v.playbackRate = rate
    else v.pause()
  }, [open, showMotion, details, mode, rate])

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') videoRef.current?.pause()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    if (details) drawerCloseRef.current?.focus({ preventScroll: true })
    else if (wasDetailsRef.current) openerRef.current?.focus({ preventScroll: true })
    wasDetailsRef.current = details
  }, [details])

  useEffect(() => {
    if (!open || !guide || selected === 'overview') return
    chipRefs.current[guide.checkpoints.findIndex((c) => c.id === selected) + 1]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [open, guide, selected, isMistake])

  const closeDetails = () => {
    setDetails(false)
  }

  const dialogProps = {
    ref: dialogRef,
    tabIndex: -1,
    'data-testid': 'form-guide-sheet',
    'aria-label': `${liftName} 3D Form Guide`,
    onCancel: (e: SyntheticEvent<HTMLDialogElement>) => {
      e.preventDefault()
      if (details) closeDetails()
      else onClose()
    },
    // Android back (dismissTopmostDialog) or a browser close watcher can close the dialog without our
    // say-so; keep the parent's open state in step or the guide can't reopen. Our own close() calls come
    // after `open` turned false, and a StrictMode re-open leaves the dialog open, so neither counts.
    onClose: (e: SyntheticEvent<HTMLDialogElement>) => {
      if (e.target === e.currentTarget && open && !e.currentTarget.open) onClose()
    },
  }

  if (!guide || !media) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    return (
      <dialog {...dialogProps} className="fg-dialog fg-dialog-notice">
        {loadStatus === 'error' ? (
          <FormGuideNotice
            title={offline ? 'You’re offline' : 'Form guide unavailable'}
            message={offline ? `The ${liftName} guide downloads the first time it opens. Connect and try again.` : `The ${liftName} guide could not load.`}
            onRetry={retryLoad}
            onClose={onClose}
          />
        ) : (
          <FormGuideNotice busy title="Loading form guide" message={liftName} onClose={onClose} />
        )}
      </dialog>
    )
  }

  const cps = guide.checkpoints
  const cpIdx = activeCp ? cps.findIndex((c) => c.id === activeCp.id) : -1
  const chips: Array<{ id: FormGuideSelection; label: string; thumb: string; cp?: FormCheckpoint }> = [
    ...(selected === 'overview' ? [] : [{ id: 'overview' as const, label: 'Overview', thumb: guide.rep.poster }]),
    ...cps.map((cp) => ({ id: cp.id, label: cp.label, thumb: mistakes[cp.id] && cp.mistakeImage ? cp.mistakeImage : cp.correctImage, cp })),
  ]

  const selectChip = (id: FormGuideSelection, fromDrawer = false) => {
    videoRef.current?.pause()
    setPlaying(false)
    if (fromDrawer) openerRef.current = null
    setDetails(false)
    setSelected(id)
    setStatus('')
    if (id !== 'overview') {
      setCollapsed(false)
      setVisited((p) => ({ ...p, [id]: true }))
    }
    if (fromDrawer) {
      const targetIdx = id === 'overview' ? 0 : cps.findIndex((c) => c.id === id) + 1
      requestAnimationFrame(() => chipRefs.current[targetIdx]?.focus({ preventScroll: true }))
    }
    void hapticSelection()
  }

  const onChipKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = e.key === 'ArrowRight' ? (i + 1) % chips.length : e.key === 'ArrowLeft' ? (i - 1 + chips.length) % chips.length : e.key === 'Home' ? 0 : e.key === 'End' ? chips.length - 1 : -1
    if (n === -1) return
    e.preventDefault()
    const id = chips[n].id
    selectChip(id)
    // The Overview tile only exists off Overview, so choosing it removes the focused tile: move to the first checkpoint.
    if (id === 'overview') requestAnimationFrame(() => chipRefs.current[0]?.focus({ preventScroll: true }))
    else chipRefs.current[n]?.focus()
  }

  const enterOrbit = (delta = 0, focus = false) => {
    if (stills) return
    videoRef.current?.pause()
    setPlaying(false)
    if (mode !== 'orbit') {
      setReady(false)
      setFailed(false)
      setMode('orbit')
      void warmUrls([guide.orbit.poster, guide.orbit.video], liftId)
    }
    const next = wrap(step + delta)
    if (delta) {
      setStep(next)
      spinRef.current += delta * 11
      setSpin(spinRef.current)
    }
    setStatus(`360° view, ${next * 15} degrees`)
    void hapticSelection()
    if (focus) requestAnimationFrame(() => eqDialRef.current?.focus({ preventScroll: true }))
  }

  const stepOrbit = (next: number, delta?: number) => {
    const w = wrap(next)
    const d = delta !== undefined ? delta : (((w - step + 12) % 24) + 24) % 24 - 12
    setStep(w)
    spinRef.current += d * 11
    setSpin(spinRef.current)
    seekOrbit(w)
    setStatus(`${w * 15} degrees`)
    void hapticSelection()
  }

  const togglePlay = () => {
    const v = videoRef.current
    if (!showMotion || mode !== 'rep' || !v) return
    if (!v.paused) {
      v.pause()
      setPlaying(false)
      return
    }
    v.playbackRate = rate
    if (v.ended) v.currentTime = 0
    v.play()?.catch(() => {
      if (v.error) setFailed(true)
      setPlaying(false)
    })
  }

  const setMistake = (m: boolean) => {
    if (!activeCp?.mistakeImage || isMistake === m) return
    setVisited((p) => ({ ...p, [activeCp.id]: true }))
    setMistakes((p) => ({ ...p, [activeCp.id]: m }))
    setStatus('')
    void hapticSelection()
  }

  const openDetails = (el: HTMLElement | null) => {
    videoRef.current?.pause()
    setPlaying(false)
    openerRef.current = el
    setDetails(true)
  }

  const dragHandlers = (span?: number, tapStep = false, nested = false) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (nested) e.stopPropagation()
      if (selected !== 'overview' || stills || details || e.button > 0) return
      dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, sf: step / 24, ss: spinRef.current, span: span ?? Math.max(220, e.currentTarget.clientWidth), moved: false, active: false, fromRep: mode === 'rep', sec: Math.floor(step / 6) % 4 }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (nested) e.stopPropagation()
      const d = dragRef.current
      if (!d || d.id !== e.pointerId) return
      const dx = e.clientX - d.sx
      const dy = e.clientY - d.sy
      if (!d.active) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          dragRef.current = null
          return
        }
        if (Math.abs(dx) <= 8 || Math.abs(dx) < Math.abs(dy)) return
        d.active = true
        d.moved = true
        skipStageClick.current = true
        setDragging(true)
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
        videoRef.current?.pause()
        setPlaying(false)
        if (d.fromRep) {
          setReady(false)
          setFailed(false)
          setMode('orbit')
          void warmUrls([guide.orbit.poster, guide.orbit.video], liftId)
        }
      }
      const n = wrap(Math.round(((d.sf + dx / d.span + 4) % 1) * 24))
      setStep(n)
      spinRef.current = d.ss + dx
      setSpin(spinRef.current)
      seekOrbit(n)
      const sec = Math.floor(n / 6) % 4
      if (sec !== d.sec) {
        d.sec = sec
        void hapticSelection()
      }
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (nested) e.stopPropagation()
      const d = dragRef.current
      if (!d || d.id !== e.pointerId) return
      const moved = d.moved
      dragRef.current = null
      setDragging(false)
      if (moved) {
        setStatus(`360° view, ${deg} degrees`)
        setTimeout(() => { skipStageClick.current = false }, 60)
      } else if (tapStep && mode === 'orbit' && e.clientX) {
        const r = e.currentTarget.getBoundingClientRect()
        stepOrbit(step + (e.clientX < r.left + r.width / 2 ? -1 : 1))
      }
    },
  })

  const toggleDock = (next: boolean) => {
    setCollapsed(next)
    setStatus(next ? 'Larger figure, panel collapsed' : 'Panel expanded')
    void hapticSelection()
  }

  const onEqKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') stepOrbit(step - 1, -1)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') stepOrbit(step + 1, 1)
    else if (e.key === 'PageDown') stepOrbit(step - 6, -6)
    else if (e.key === 'PageUp') stepOrbit(step + 6, 6)
    else if (e.key === 'Home') stepOrbit(0)
    else if (e.key === 'End') stepOrbit(23)
    else return
    e.preventDefault()
  }

  const copy = formGuideCoachLine(activeCp, isMistake, coachSex, coachStyle, guide.overviewCue, guide.overviewNote)
  const missingImg = activeCp ? (isMistake ? Boolean(activeCp.mistakeImage && imgErr[activeCp.mistakeImage]) : Boolean(imgErr[activeCp.correctImage])) : false
  const hasTips = Boolean(copy.detail || coaching?.refine || coaching?.adapt)
  const showDetail = tips || (coachStyle === 'explain' && Boolean(activeCp))
  const rad = (deg * Math.PI) / 180
  const dotOp = mode === 'orbit' || dragging ? (Math.cos(rad) < 0 ? 0.35 : 0.92) : 0
  const liveText = status || (selected === 'overview' ? `Overview, ${mode === 'orbit' ? `360° view, ${deg} degrees` : 'rep'}. ${copy.headline}` : `${activeCp?.label ?? ''}. ${isMistake ? 'Mistake' : 'Correct form'}: ${copy.headline}`)
  const nextCp = cpIdx >= 0 && cpIdx < cps.length - 1 ? cps[cpIdx + 1] : null

  return (
    <dialog {...dialogProps} className={`fg-dialog${hiOn ? '' : ' fg-neutral'}${collapsed && selected === 'overview' ? ' fg-expanded' : ''}`}>
      <div className="fg-main" inert={details || undefined} aria-hidden={details ? true : undefined}>
      <header className="fg-top-bar">
        <div className="fg-top-row">
          {selected === 'overview' ? (
            <span className="fg-crumb-brand">
              <svg width="24" height="24" viewBox="0 0 100 100" aria-hidden="true" className="shrink-0">
                <path d="M64.78 27.02A30 30 0 1 0 64.78 72.98" fill="none" stroke="#ededea" strokeWidth="16" />
                <rect x="73.5" y="16" width="11" height="30" rx="3" fill="#d7262e" />
                <path d="M73.5 54h11v20h8v10H73.5z" fill="#2e8b4f" />
              </svg>
              <span>Overview</span>
            </span>
          ) : (
            <button type="button" onClick={() => selectChip('overview')} className="press fg-crumb-back">
              <Icon n="back" s={16} />
              <span>Overview</span>
            </button>
          )}
          <div className="fg-top-actions">
            {selected !== 'overview' && <span className="fg-step-count">{cpIdx + 1} of {cps.length}</span>}
            {selected === 'overview' && (
              <TipBtn testId="fg-details-btn" label="Details" tip="Details" expanded={details} bottom cls="fg-icon-btn" onAct={() => openDetails(dialogRef.current?.querySelector('[data-testid="fg-details-btn"]') ?? null)}>
                <Icon n="sliders" s={19} />
              </TipBtn>
            )}
            <button type="button" onClick={onClose} aria-label="Close 3D form guide" className="press fg-icon-btn">
              <Icon n="x" />
            </button>
          </div>
        </div>
        <h2 className="fg-title truncate">{liftName}</h2>
        {muscles.summary && <p className="fg-sub-muscles truncate">{muscles.summary}</p>}
      </header>

      <div
        className={`fg-canvas${selected === 'overview' && !stills ? ' fg-canvas-turn' : ''}${dragging ? ' fg-dragging' : ''}`}
        data-testid="fg-stage"
        onContextMenu={(e) => e.preventDefault()}
        {...dragHandlers()}
        onPointerCancel={() => {
          dragRef.current = null
          setDragging(false)
        }}
        onClick={() => {
          if (skipStageClick.current) return
          if (selected === 'overview' && mode === 'rep' && showMotion) togglePlay()
          else if (activeCp?.mistakeImage) setMistake(!isMistake)
        }}
      >
        {selected === 'overview' ? (
          <>
            <img src={media.poster} alt="" decoding="async" draggable={false} className="fg-stage-media" />
            {showMotion && (
              <video
                key={media.video}
                ref={videoRef}
                src={media.video}
                data-mode={mode}
                muted
                loop={mode === 'rep'}
                playsInline
                preload="metadata"
                disablePictureInPicture
                disableRemotePlayback
                controlsList="nodownload noremoteplayback nofullscreen"
                onLoadedMetadata={() => {
                  seekRef.current = { busy: false, at: 0, want: null }
                  if (mode === 'orbit') seekOrbit(step)
                  else if (videoRef.current) videoRef.current.playbackRate = rate
                }}
                onSeeked={() => {
                  setReady(true)
                  if (mode === 'orbit') onOrbitSeeked()
                }}
                onLoadedData={() => setReady(true)}
                onPlaying={() => { setReady(true); setPlaying(true) }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onError={() => { setFailed(true); setPlaying(false) }}
                className={`fg-stage-media ${ready ? 'opacity-100' : 'opacity-0'}`}
              />
            )}

            {!stills && !failed && (
              <svg data-testid="fg-equator" className={`fg-equator${mode === 'orbit' || dragging ? ' fg-equator-live' : ''}`} viewBox="0 0 320 52" aria-hidden="true">
                <defs>
                  <linearGradient id={eqId} x1="0" x2="1" y1="0" y2="0">
                    <stop offset="0%" stopColor="#ededea" stopOpacity="0" />
                    <stop offset="20%" stopColor="#ededea" stopOpacity="0.22" />
                    <stop offset="50%" stopColor="#ededea" stopOpacity="0.34" />
                    <stop offset="80%" stopColor="#ededea" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#ededea" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path className="fg-eq-arc" d="M 20 18 A 140 24 0 0 0 300 18" stroke={`url(#${eqId})`} />
                <path className="fg-eq-echo" d="M 46 21 A 114 19 0 0 0 274 21" stroke={`url(#${eqId})`} style={{ strokeDashoffset: `${Math.round(-spin)}px` }} />
                <circle className="fg-eq-dot" r="2.6" cx={160 + 140 * Math.sin(rad)} cy={18 + 24 * Math.cos(rad)} style={{ opacity: dotOp }} />
              </svg>
            )}

            <div onPointerDown={stop} onClick={stop}>
              <TipBtn
                testId="fg-expand-btn"
                label={collapsed ? 'Default figure size' : 'Larger figure'}
                tip={collapsed ? 'Show panel' : 'Larger figure'}
                pressed={collapsed}
                bottom
                wrapCls="fg-expand-wrap"
                cls="fg-icon-btn fg-icon-circle"
                onAct={() => toggleDock(!collapsed)}
              >
                <Icon n={collapsed ? 'shrink' : 'expand'} />
              </TipBtn>
            </div>

            {!stills && !failed ? (
              mode === 'rep' ? (
                <>
                  <button type="button" data-testid="fg-play-toggle" aria-label={playing ? 'Pause rep' : 'Play rep'} onPointerDown={stop} onClick={(e) => { e.stopPropagation(); togglePlay() }} className="press fg-play-link">
                    {playing ? 'Pause' : 'Play'}
                  </button>
                  <div className="fg-eq-cue" {...dragHandlers(240, false, true)} onClick={stop}>
                    <button
                      type="button"
                      data-testid="fg-drag-cue"
                      aria-label="Drag to move or tap for 360 degree view"
                      onClick={() => !skipStageClick.current && enterOrbit(0, true)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); enterOrbit(-1, true) }
                        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); enterOrbit(1, true) }
                      }}
                      className="fg-drag-btn"
                    >
                      Drag to move
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="fg-speed-toggle"
                    aria-label={`Change playback speed, ${rate}×`}
                    onPointerDown={stop}
                    onClick={(e) => {
                      e.stopPropagation()
                      const next: PlaybackRate = rate === 1 ? 0.5 : rate === 0.5 ? 0.75 : 1
                      setRate(next)
                      if (videoRef.current) videoRef.current.playbackRate = next
                      setStatus(`Playback speed ${next}×`)
                      void hapticSelection()
                    }}
                    className="press fg-icon-btn fg-rate-btn"
                  >
                    {rate}×
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="fg-back-rep"
                    aria-label="Back to rep view"
                    onPointerDown={stop}
                    onClick={(e) => {
                      e.stopPropagation()
                      videoRef.current?.pause()
                      setPlaying(false)
                      setReady(false)
                      setFailed(false)
                      setMode('rep')
                      setStatus('Rep view, paused')
                      void hapticSelection()
                    }}
                    className="press fg-rep-link"
                  >
                    <Icon n="back" s={15} />
                    <span>Rep</span>
                  </button>
                  <div
                    ref={eqDialRef}
                    role="slider"
                    tabIndex={0}
                    data-testid="fg-eq-dial"
                    aria-label="Camera angle"
                    aria-valuemin={0}
                    aria-valuemax={345}
                    aria-valuenow={deg}
                    aria-valuetext={`${deg} degrees`}
                    onKeyDown={onEqKey}
                    {...dragHandlers(264, true, true)}
                    onClick={stop}
                    className="fg-eq-dial"
                  >
                    <output>{deg}°</output>
                  </div>
                </>
              )
            ) : (
              <div className="fg-still-bar" onPointerDown={stop} onClick={stop}>
                <span>{failed ? 'Video unavailable.' : 'Stills only'}</span>
                {failed && <button type="button" onClick={() => { setFailed(false); setReady(false) }} className="underline underline-offset-4">Retry</button>}
              </div>
            )}
          </>
        ) : activeCp ? (
          <>
            <img src={activeCp.correctImage} alt={`${activeCp.label}: correct form`} decoding="async" draggable={false} onError={() => setImgErr((p) => ({ ...p, [activeCp.correctImage]: true }))} className={`fg-stage-media ${isMistake || missingImg ? 'opacity-0' : 'opacity-100'}`} />
            {activeCp.mistakeImage && <img src={activeCp.mistakeImage} alt={`${activeCp.label}: ${activeCp.mistake ?? 'common mistake'}`} decoding="async" draggable={false} onError={() => setImgErr((p) => ({ ...p, [activeCp.mistakeImage!]: true }))} className={`fg-stage-media ${isMistake && !missingImg ? 'opacity-100' : 'opacity-0'}`} />}
            {missingImg && (
              <div className="fg-offline-fallback">
                <p className="t-strong">{isMistake ? activeCp.mistake : activeCp.label}</p>
                <p className="mt-1 t-small">Image unavailable offline. Read the cue below.</p>
              </div>
            )}
            <span data-testid="fg-status-pill" className={`fg-status-pill ${isMistake ? 'fg-status-mistake' : 'fg-status-correct'}`}>
              <Icon n={isMistake ? 'x' : 'check'} s={13} />
              <span>{isMistake ? 'Mistake' : 'Correct'}</span>
            </span>
          </>
        ) : null}
      </div>

      <section
        ref={dockRef}
        aria-label="Form checkpoints and coach cues"
        onPointerDown={(e) => {
          if (selected === 'overview' && e.button === 0) dockSwipe.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, active: false }
        }}
        onPointerMove={(e) => {
          const sw = dockSwipe.current
          if (!sw || sw.id !== e.pointerId) return
          const dx = e.clientX - sw.sx
          const dy = e.clientY - sw.sy
          if (!sw.active) {
            if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) { dockSwipe.current = null; return }
            if (Math.abs(dy) < 12 || Math.abs(dy) < Math.abs(dx) * 1.2) return
            if ((!collapsed && dy > 0) || (collapsed && dy < 0)) {
              sw.active = true
              skipDockClick.current = true
              setSwiping(true)
              try { dockRef.current?.setPointerCapture(e.pointerId) } catch {}
            } else return
          }
          setDockY(collapsed ? Math.max(-28, Math.min(0, dy)) : Math.max(0, Math.min(44, dy)))
        }}
        onPointerUp={(e) => {
          const sw = dockSwipe.current
          if (!sw || sw.id !== e.pointerId) return
          const dy = e.clientY - sw.sy
          const act = sw.active
          dockSwipe.current = null
          setSwiping(false)
          setDockY(0)
          if (act) {
            if (!collapsed && dy > 24) toggleDock(true)
            else if (collapsed && dy < -24) toggleDock(false)
            setTimeout(() => { skipDockClick.current = false }, 60)
          }
        }}
        onPointerCancel={() => { dockSwipe.current = null; setSwiping(false); setDockY(0) }}
        onClickCapture={(e) => {
          if (skipDockClick.current) { skipDockClick.current = false; e.preventDefault(); e.stopPropagation() }
        }}
        style={dockY ? { transform: `translateY(${dockY}px)` } : undefined}
        className={`fg-dock${swiping ? ' fg-dock-swiping' : ''}${selected === 'overview' ? ' fg-dock-overview' : ''}`}
      >
        {selected === 'overview' && (
          <>
            <button type="button" data-testid="fg-dock-handle" aria-expanded={!collapsed} aria-label={collapsed ? 'Expand panel' : 'Swipe down for larger figure'} onClick={() => toggleDock(!collapsed)} className="fg-dock-handle">
              <i aria-hidden="true" />
            </button>
            <div className="fg-target-row">
              <button type="button" data-testid="fg-target-btn" onClick={(e) => openDetails(e.currentTarget)} aria-label={`Muscle map, ${muscles.primary || liftName}`} className="press fg-target-btn">
                <strong className="truncate">{muscles.primary || 'Target muscles'}</strong>
                <Icon n="chev" s={14} />
              </button>
              <TipBtn
                testId="fg-highlight-btn"
                label="Muscle highlight"
                tip={`Muscle highlight · ${hiOn ? 'On' : 'Off'}`}
                pressed={hiOn}
                cls={`fg-icon-btn fg-eye-btn${hiOn ? ' fg-eye-on' : ''}`}
                onAct={() => {
                  const next = !hiOn
                  setHiOn(next)
                  setStatus(`Muscle highlights ${next ? 'on' : 'off'}. ${muscles.primary}`)
                  void hapticSelection()
                }}
              >
                <Icon n={hiOn ? 'eye' : 'hide'} s={20} />
              </TipBtn>
            </div>
          </>
        )}

        <div className="fg-dock-body" inert={collapsed && selected === 'overview'} aria-hidden={collapsed && selected === 'overview' ? true : undefined}>
          <div className="fg-dock-inner">
            {activeCp?.mistakeImage && (
              <div className="fg-state-switch" role="group" aria-label="Compare form">
                <button type="button" data-testid="fg-state-correct" aria-pressed={!isMistake} onClick={() => setMistake(false)} className={`press fg-state-btn${!isMistake ? ' fg-state-ok-on' : ''}`}>
                  <Icon n="check" s={13} /><span>Correct form</span>
                </button>
                <button type="button" data-testid="fg-state-mistake" aria-pressed={isMistake} onClick={() => setMistake(true)} className={`press fg-state-btn${isMistake ? ' fg-state-err-on' : ''}`}>
                  <Icon n="x" s={13} /><span>Common mistake</span>
                </button>
              </div>
            )}

            <div role="radiogroup" aria-label="Form checkpoint" data-testid="fg-chip-rail" className={`fg-thumb-rail${selected === 'overview' ? ' fg-thumb-rail-5' : ''}`}>
              {chips.map((c, i) => {
                const act = selected === c.id
                const m = c.cp ? Boolean(mistakes[c.cp.id] && c.cp.mistakeImage) : false
                const v = c.cp ? Boolean(visited[c.cp.id]) : false
                const ring = act ? (m ? 'fg-tile-err-on' : c.cp ? 'fg-tile-ok-on' : 'fg-tile-on') : m ? 'fg-tile-err' : v ? 'fg-tile-ok' : ''
                return (
                  <button key={c.id} ref={(el) => { chipRefs.current[i] = el }} type="button" role="radio" aria-checked={act} tabIndex={act || (selected === 'overview' && i === 0) ? 0 : -1} data-testid={`fg-chip-${c.id}`} onClick={() => selectChip(c.id)} onKeyDown={(e) => onChipKey(e, i)} className={`press fg-tile ${ring}`}>
                    <span className="fg-tile-img"><img src={c.thumb} alt="" decoding="async" draggable={false} /></span>
                    <span className="fg-tile-label">{c.label}</span>
                  </button>
                )
              })}
            </div>

            <div className={`fg-coach-card ${isMistake ? 'fg-coach-err' : activeCp ? 'fg-coach-ok' : ''}`} data-testid="fg-cue-card">
              <div className="fg-coach-head">
                {showCoach && <CoachAvatar choice={coachChoice} pose="form" size={36} testId="fg-coach-avatar" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="fg-coach-name">{showCoach ? `${COACH_NAMES[coachSex]}’s cue` : activeCp ? activeCp.label : 'Technique'}</span>
                    {showCoach && onChangeCoachStyle && (
                      <button type="button" data-testid="fg-coach-style" onClick={() => { onChangeCoachStyle(nextCoachStyle(coachStyle)); void hapticSelection() }} className="press fg-style-pill">
                        {coachStyleLabel(coachStyle)}
                      </button>
                    )}
                  </div>
                  <p className="fg-coach-cue">{copy.headline}</p>
                </div>
                {hasTips && (
                  <button type="button" aria-expanded={showDetail} aria-label={showDetail ? 'Hide coach details' : 'Show coach details'} onClick={() => setTips((x) => !x)} className="press fg-tips-btn">
                    {showDetail ? 'Less' : 'Why'}
                  </button>
                )}
              </div>
              {showDetail && (
                <div className="fg-coach-detail">
                  {copy.detail && <p>{copy.detail}</p>}
                  {!activeCp && coaching?.refine && <p>{coaching.refine}</p>}
                </div>
              )}
            </div>

            {selected === 'overview' && cps[0] ? (
              <button type="button" data-testid="fg-inspect-joints" onClick={() => selectChip(cps[0].id)} className="press fg-inspect-row">
                <span>Inspect joints</span><Icon n="arrow" s={17} />
              </button>
            ) : activeCp ? (
              <button type="button" onClick={() => selectChip(nextCp ? nextCp.id : 'overview')} className="press fg-inspect-row">
                <span>{nextCp ? `Next · ${nextCp.label}` : 'Back to Overview'}</span><Icon n="arrow" s={17} />
              </button>
            ) : null}
          </div>
        </div>
      </section>
      </div>

      {details && (
        <div className="fg-drawer-wrap" data-testid="fg-details-drawer">
          <div className="fg-drawer-shade" onClick={closeDetails} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={drawerTitleId}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                closeDetails()
              }
            }}
            className="fg-drawer"
          >
            <div className="fg-drawer-head">
              <span className="fg-drawer-grip" aria-hidden="true" />
              <div className="fg-drawer-bar">
                <h2 id={drawerTitleId} className="fg-drawer-title">{liftName}</h2>
                <button
                  ref={drawerCloseRef}
                  type="button"
                  data-testid="fg-drawer-close"
                  onClick={closeDetails}
                  aria-label="Close details"
                  className="press fg-icon-btn fg-drawer-close"
                >
                  <Icon n="x" />
                </button>
              </div>
            </div>

            {lift && (
              <div className="fg-drawer-maps">
                <figure className="fg-drawer-fig">
                  <BodyMap figure={frontFigure} view="front" levels={mapLevels} className="fg-drawer-map" />
                  <figcaption>Front</figcaption>
                </figure>
                <figure className="fg-drawer-fig">
                  <BodyMap figure={backFigure} view="back" levels={mapLevels} className="fg-drawer-map" />
                  <figcaption>Back</figcaption>
                </figure>
              </div>
            )}

            <dl className="fg-drawer-muscles">
              {muscles.primary && (
                <div className="fg-drawer-mrow">
                  <dt><span className="fg-dot fg-dot-p" aria-hidden="true" />Primary</dt>
                  <dd className="fg-m-p">{muscles.primary}</dd>
                </div>
              )}
              {muscles.secondary && (
                <div className="fg-drawer-mrow">
                  <dt><span className="fg-dot fg-dot-s" aria-hidden="true" />Secondary</dt>
                  <dd className="fg-m-s">{muscles.secondary}</dd>
                </div>
              )}
            </dl>

            <button
              type="button"
              role="switch"
              aria-checked={stills}
              data-testid="fg-stills-toggle"
              onClick={() => {
                const next = !stills
                setStills(next)
                setStatus(next ? 'Stills only on' : 'Stills only off')
                void hapticSelection()
              }}
              className="press fg-stills-row"
            >
              <span>Stills only</span>
              <span className="fg-sw" aria-hidden="true"><span className="fg-sw-k" /></span>
            </button>

            {cps.length > 0 && (
              <section aria-labelledby={checksTitleId} className="fg-drawer-checks">
                <h3 id={checksTitleId} className="fg-drawer-sub">Form checks</h3>
                <div className="fg-drawer-seg">
                  {cps.map((cp) => (
                    <button
                      key={cp.id}
                      type="button"
                      data-testid={`fg-drawer-cp-${cp.id}`}
                      onClick={() => selectChip(cp.id, true)}
                      className="press fg-seg-btn"
                    >
                      {cp.label}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <p className="fg-drawer-note">Illustrated targets. General technique — no camera, sensors, or personal assessment. Stop if you feel sharp pain.</p>
          </div>
        </div>
      )}

      <div role="status" aria-live="polite" className="sr-only">{liveText}</div>
    </dialog>
  )
}
