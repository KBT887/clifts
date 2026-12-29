import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { LiftForm } from '../../components/LiftForm'
import type { BodyFigure, Exercise } from '../../db'
import { LiftDetailsSheet } from '../library/LiftDetailsSheet'
import { matchesSearch } from '../library/filter'
import { distinctMoves, draftLift, guideAsset, liftIndex, regions, trackable, type Move } from './guide'
import { createModel } from './model'
import { examples, frame } from './guidePose'
import TrainingPrep from './TrainingPrep'

async function loadArt(view: string) {
  const image = new Image()
  const response = await guideAsset('/gym-guide/' + view + '.webp')
  image.src = URL.createObjectURL(await response.blob())
  try {
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

function Figure({ region, select }: { region: number; select: (id: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const [demo, setDemo] = useState<'off' | 'playing' | 'paused'>('off')
  const [still, setStill] = useState(false)
  const elapsed = useRef(0)
  const scrub = useRef<HTMLInputElement>(null)
  const model = useRef<ReturnType<typeof createModel> | null>(null)
  const drag = useRef<{ x: number; y: number; angle: number; offset: number; moved: boolean } | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      guideAsset('/gym-guide/body.bin', signal).then(r => r.arrayBuffer()),
      loadArt('front'), loadArt('back'),
    ]).then(([data, front, back]) => {
      if (signal.aborted) return
      model.current = createModel(canvas.current!, data, [front, back], marker.current!)
      setStatus('ready')
    }).catch(() => { if (!signal.aborted) setStatus('failed') })
    return () => {
      controller.abort()
      model.current?.dispose()
      model.current = null
    }
  }, [])

  useEffect(() => {
    const body = model.current
    if (!body) return
    body.state.selected = region
    body.state.rep = null
    setDemo('off')
    elapsed.current = 0
    body.state.angle = [4, 6, 7, 8, 9, 11, 15, 16].includes(region) ? Math.PI : 0
    body.state.zoom = 1
    body.state.y = 0
    body.draw()
  }, [region, status])

  useEffect(() => {
    const body = model.current
    if (!body) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let visible = false, request = 0, last = 0
    function tick(now: number) {
      if (!body || !visible) return
      if (now - last >= 33) {
        if (demo === 'playing') {
          elapsed.current += last ? Math.min(100, now - last) : 0
          body.state.rep = .5 - .5 * Math.cos(elapsed.current * Math.PI / 1600)
          if (scrub.current) scrub.current.value = String(Math.round(body.state.rep * 100))
        } else body.state.idle = now / 1000
        last = now
        body.draw()
      }
      request = requestAnimationFrame(tick)
    }
    function sync() {
      cancelAnimationFrame(request)
      if (!body) return
      body.state.idle = 0
      body.draw()
      if (visible && (demo === 'playing' || (demo === 'off' && !reduced.matches && !still))) {
        request = requestAnimationFrame(tick)
      }
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync() })
    observer.observe(canvas.current!)
    reduced.addEventListener('change', sync)
    return () => {
      cancelAnimationFrame(request)
      reduced.removeEventListener('change', sync)
      observer.disconnect()
    }
  }, [status, demo, still])

  function adjust(angle: number | null, zoom: number) {
    const body = model.current
    if (!body) return
    if (angle !== null) body.state.angle = angle
    body.state.zoom = Math.max(1, Math.min(2.5, body.state.zoom + zoom))
    const limit = 1 - 1 / body.state.zoom
    const focus = zoom > 0 ? -frame(region, body.state.rep, 0, 0).anchor[1] : body.state.y
    body.state.y = Math.max(-limit, Math.min(limit, focus))
    body.draw()
  }

  if (status === 'failed') return <p role="status">3D unavailable. Choose a muscle from the list.</p>
  return (
    <div>
      {status === 'loading' && <p role="status" className="t-small">Loading model...</p>}
      <div className="relative overflow-hidden rounded-xl bg-surface">
        <canvas ref={canvas} aria-label="Muscle model. Use the muscle menu below for keyboard selection."
          className="block h-[300px] w-full rounded-xl bg-surface md:h-[400px]"
          style={{ touchAction: 'none', cursor: 'grab' }}
          onContextMenu={event => event.preventDefault()}
          onPointerDown={event => {
            if (!event.isPrimary || !model.current) return
            event.currentTarget.setPointerCapture(event.pointerId)
            const { angle, y } = model.current.state
            drag.current = { x: event.clientX, y: event.clientY, angle, offset: y, moved: false }
          }}
          onPointerMove={event => {
            const start = drag.current
            const body = model.current
            if (!start || !body || !event.isPrimary) return
            const dx = event.clientX - start.x
            const dy = event.clientY - start.y
            if (!start.moved && Math.hypot(dx, dy) < 5) return
            start.moved = true
            const limit = 1 - 1 / body.state.zoom
            body.state.y = Math.min(limit, Math.max(-limit, start.offset - 2 * dy / (event.currentTarget.clientHeight * body.state.zoom)))
            body.state.angle = start.angle + dx * .016
            body.draw()
          }}
          onPointerCancel={() => { drag.current = null }}
          onPointerUp={event => {
            if (!event.isPrimary) return
            if (drag.current && !drag.current.moved) {
              const id = model.current?.pick(event.clientX, event.clientY)
              if (id && regions[id]) select(id)
            }
            drag.current = null
          }} />
        <div ref={marker} aria-hidden="true" hidden className="pointer-events-none absolute flex items-center whitespace-nowrap">
          <span className="size-2 rounded-full bg-ink" />
          <span className="h-px w-6 bg-ink" />
          <span className="rounded-md bg-ink px-2 py-1 t-small text-on-ink">{regions[region][1]}</span>
        </div>
        {status === 'ready' && demo === 'off' && <button className="press absolute bottom-1 left-2 min-h-12 px-2 t-small motion-reduce:hidden"
          onClick={() => setStill(!still)}>{still ? 'Resume idle' : 'Pause idle'}</button>}
      </div>
      {status === 'ready' && <>
        <div className="flex items-center justify-between gap-2">
          {['Front', 'Side', 'Back'].map((label, i) => (
            <button key={label} className="press min-h-12 px-2 t-strong" onClick={() => adjust(i * Math.PI / 2, 0)}>{label}</button>
          ))}
          <button aria-label="Zoom out" className="press size-12 t-title" onClick={() => adjust(null, -.5)}>-</button>
          <button aria-label="Zoom in" className="press size-12 t-title" onClick={() => adjust(null, .5)}>+</button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => {
            if (demo === 'off') adjust(examples[region].angle * Math.PI / 180, -2)
            setDemo(demo === 'playing' ? 'paused' : 'playing')
          }}>{demo === 'playing' ? 'Pause' : demo === 'paused' ? 'Resume' : 'Play'} {examples[region].name}</Button>
          <button className="press min-h-12 px-3 t-strong" onClick={() => {
            setDemo('off')
            model.current!.state.rep = null
            elapsed.current = 0
            adjust(0, -2)
          }}>Reset</button>
        </div>
        {demo !== 'off' && <input ref={scrub} aria-label="Movement position" className="h-11 w-full" type="range" defaultValue="0"
          onChange={event => {
            const rep = Number(event.target.value) / 100
            elapsed.current = Math.acos(1 - 2 * rep) * 1600 / Math.PI
            setDemo('paused')
            model.current!.state.rep = rep
            model.current!.draw()
          }} />}
        <p className="mt-2 t-small text-muted">{demo === 'off' ? 'Drag to rotate. Tap a muscle to see exercises.' : 'Slide through the movement or drag the model to rotate.'}</p>
      </>}
    </div>
  )
}

interface Props {
  lifts: Exercise[]
  figure: BodyFigure | undefined
  requireLegal: RequireLegal
}

const field = 'min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-2 t-body text-ink'

export default function MuscleGuide({ lifts, figure, requireLegal }: Props) {
  const [region, setRegion] = useState(1)
  const [gear, setGear] = useState('')
  const [query, setQuery] = useState('')
  const [moves, setMoves] = useState<Move[] | null>(null)
  const [draft, setDraft] = useState<Move | null>(null)
  const [detail, setDetail] = useState<Exercise | null>(null)
  const [editing, setEditing] = useState<Exercise | null>(null)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    if (import.meta.env.PROD && 'serviceWorker' in navigator && !navigator.serviceWorker.controller) {
      void guideAsset(import.meta.url).catch(() => {})
    }
    guideAsset('/gym-guide/exercises.json', controller.signal).then(r => r.json())
      .then(setMoves).catch(() => { if (!controller.signal.aborted) setMoves([]) })
    return () => controller.abort()
  }, [])

  function select(id: number) {
    setRegion(id)
    setQuery('')
    setExpanded(false)
  }
  const [group, label] = regions[region]
  const index = useMemo(() => liftIndex(lifts), [lifts])
  const results = distinctMoves((moves ?? []).filter(m => m.m === group && (!gear || m.e === gear)), index)
    .filter(({ move, lift }) => matchesSearch({ name: move.n, aliases: lift ? [lift.name, ...lift.aliases] : [] }, query))
    .sort((a, b) => Number(!!b.lift) - Number(!!a.lift) || Number(b.move.k === 'strength') - Number(a.move.k === 'strength'))
  const equipment = [...new Set(moves?.map(m => m.e))].sort()
  return (
    <div className="pane-2 mt-4">
      <div className="pane-sticky min-w-0"><Figure region={region} select={select} /></div>
      <div className="min-w-0">
        <div className="mt-3 flex gap-2">
          <select aria-label="Muscle" className={field} value={region} onChange={e => select(Number(e.target.value))}>
            {regions.map(([name, text], i) => i > 0 && <option key={name} value={i}>{text}</option>)}
          </select>
          <select aria-label="Equipment" className={field} value={gear} onChange={e => { setGear(e.target.value); setExpanded(false) }}>
            <option value="">All equipment</option>
            {equipment.map(e => <option key={e} value={e}>{e === 'body only' ? 'Bodyweight' : e[0].toUpperCase() + e.slice(1)}</option>)}
          </select>
        </div>
        <TrainingPrep key={region} region={region} lifts={lifts} />
        <input type="search" className={field + ' mt-2 w-full'} aria-label="Search exercises" placeholder={'Search ' + label.toLowerCase() + ' exercises'}
          value={query} onChange={e => { setQuery(e.target.value); setExpanded(false) }} />
        <h2 className="mt-4 t-title" aria-live="polite">{label} {moves && '(' + results.length + ')'}</h2>
        {!moves ? <p role="status">Loading exercises...</p> : !moves.length ? <p role="status">Connect to download exercises.</p>
          : !results.length ? <button className="min-h-12 t-strong" onClick={() => { setGear(''); setQuery('') }}>No matches. Clear filters</button>
          : (expanded ? results : results.slice(0, 8)).map(({ move, lift }) => {
            return (
              <details key={move.n} className="border-b border-line py-2">
                <summary className="min-h-12 cursor-pointer py-2 t-strong">
                  {move.n}
                  <span className="block t-small text-muted">{move.e} · {move.k}</span>
                </summary>
                {!move.t.length && <p className="t-body text-muted">No instructions supplied.</p>}
                <ol className="list-decimal space-y-2 pl-5 t-body">
                  {move.t.map((step, i) => <li key={i}>{step}</li>)}
                </ol>
                <a className="inline-flex min-h-12 items-center t-strong underline" target="_blank" rel="noreferrer"
                  href={'https://www.youtube.com/results?search_query=' + encodeURIComponent(move.n + ' exercise form')}>
                  Search YouTube for {move.n}
                </a>
                {trackable(move) && <Button variant="secondary" className="mt-3" onClick={() => lift ? setDetail(lift) : setDraft(move)}>
                  {lift ? 'View ' + lift.name : 'Add to my lifts'}
                </Button>}
              </details>
            )
          })}
        {!expanded && results.length > 8 && <Button variant="secondary" className="mt-3" onClick={() => setExpanded(true)}>Show all {results.length}</Button>}
      </div>
      <LiftDetailsSheet lift={detail} figure={figure} onClose={() => setDetail(null)} requireLegal={requireLegal}
        onEdit={lift => { setDetail(null); setEditing(lift) }} />
      {(draft || editing) && <LiftForm open lift={editing} draft={draft ? draftLift(draft) : undefined}
        requireLegal={requireLegal} onClose={() => { setDraft(null); setEditing(null) }} />}
    </div>
  )
}
