import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { LiftForm } from '../../components/LiftForm'
import type { BodyFigure, Exercise } from '../../db'
import { LiftDetailsSheet } from '../library/LiftDetailsSheet'
import { draftLift, matchLift, regions, type Move } from './guide'
import { createModel } from './model'

// On first install the worker only controls the next navigation. Keep this
// first visit offline-ready without taking over other requests in the app.
async function guideAsset(path: string, signal?: AbortSignal) {
  const response = await fetch(path, { signal, cache: 'force-cache' })
  if (!response.ok) throw Error('Guide asset unavailable')
  if ('serviceWorker' in navigator && !navigator.serviceWorker.controller && 'caches' in window) {
    const copy = response.clone()
    await caches.open('muscle-guide').then(cache => cache.put(path, copy)).catch(() => {})
  }
  return response
}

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
      model.current = createModel(canvas.current!, data, [front, back])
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
    body.draw()
  }, [region, status])

  function adjust(angle: number | null, zoom: number) {
    const body = model.current
    if (!body) return
    if (angle !== null) body.state.angle = angle
    body.state.zoom = Math.max(1, Math.min(2.5, body.state.zoom + zoom))
    if (body.state.zoom === 1) body.state.y = 0
    body.draw()
  }

  if (status === 'failed') return <p role="status">3D unavailable. Choose a muscle from the list.</p>
  return (
    <div>
      {status === 'loading' && <p role="status" className="t-small">Loading model...</p>}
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
      {status === 'ready' && <>
        <div className="flex items-center justify-between gap-2">
          {['Front', 'Side', 'Back'].map((label, i) => (
            <button key={label} className="press min-h-12 px-2 t-strong" onClick={() => adjust(i * Math.PI / 2, 0)}>{label}</button>
          ))}
          <button aria-label="Zoom out" className="press size-12 t-title" onClick={() => adjust(null, -.5)}>-</button>
          <button aria-label="Zoom in" className="press size-12 t-title" onClick={() => adjust(null, .5)}>+</button>
        </div>
        <p className="t-small text-muted">Drag to rotate. Tap a muscle to see exercises.</p>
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
    setExpanded(false)
  }
  const [group, label] = regions[region]
  const results = (moves ?? []).filter(m => m.m === group && (!gear || m.e === gear))
    .map(move => ({ move, lift: matchLift(move, lifts) }))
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
        <h2 className="mt-4 t-title" aria-live="polite">{label} {moves && '(' + results.length + ')'}</h2>
        {!moves ? <p role="status">Loading exercises...</p> : !moves.length ? <p role="status">Connect to download exercises.</p>
          : !results.length ? <button className="min-h-12 t-strong" onClick={() => setGear('')}>No matches. Show all equipment</button>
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
                <Button variant="secondary" className="mt-3" onClick={() => lift ? setDetail(lift) : setDraft(move)}>
                  {lift ? 'View ' + lift.name : 'Add to my lifts'}
                </Button>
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
