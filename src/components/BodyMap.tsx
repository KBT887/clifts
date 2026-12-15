import { useEffect, useLayoutEffect, useState } from 'react'
import { loadFigure, type BodyView, type Figure, type FigureArt, type ViewArt } from '../data/bodyart'
import type { MuscleId } from '../data/muscles'

export type { BodyView, Figure }

export interface BodyMapProps {
  /** Which body to draw. Undefined draws the empty box (settings still loading). */
  figure: Figure | undefined
  /** Full-figure view. Ignored in tile mode, which uses the muscle's own tile view. */
  view?: BodyView
  /** Fill strength per muscle, 0..1 (done / target). Missing means 0. */
  levels?: Partial<Record<MuscleId, number>>
  /** Muscles drawn with the selected ring. */
  selected?: readonly MuscleId[]
  /** Tile mode: the figure at rest with this muscle at full ink, cropped to the muscle. */
  only?: MuscleId
  /** When given, muscles are tappable. */
  onToggle?: (muscle: MuscleId) => void
  /** High-contrast sculpted rendering with separation halo for the onboarding showcase cards. */
  highContrast?: boolean
  className?: string
}

const INK = 'var(--text-ink)'
const REST = 0.15
const SVG_NS = 'http://www.w3.org/2000/svg'
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

const cache = new Map<Figure, FigureArt>()
const pending = new Map<Figure, Promise<FigureArt>>()
function load(figure: Figure): Promise<FigureArt> {
  let p = pending.get(figure)
  if (!p) {
    p = loadFigure(figure).then((art) => (cache.set(figure, art), art))
    p.catch(() => pending.delete(figure)) // let a later mount retry
    pending.set(figure, p)
  }
  return p
}

/** The figure's art, or undefined until its lazy chunk has loaded. Later mounts get it on the first render. */
function useFigureArt(figure: Figure | undefined): FigureArt | undefined {
  const [, setLoaded] = useState(0)
  const art = figure ? cache.get(figure) : undefined
  useEffect(() => {
    if (!figure || art) return
    let live = true
    load(figure).then(
      () => live && setLoaded((n) => n + 1),
      (e: unknown) => console.error(e),
    )
    return () => {
      live = false
    }
  }, [figure, art])
  return art
}

// One hidden copy of each figure view per page; every tile <use>s it instead of mounting ~90 paths.
const shared = new Map<string, { count: number; el: SVGSVGElement }>()
function useSharedView(id: string, view: ViewArt | undefined) {
  useLayoutEffect(() => {
    if (!view) return
    let entry = shared.get(id)
    if (!entry) {
      const el = document.createElementNS(SVG_NS, 'svg')
      el.setAttribute('aria-hidden', 'true')
      el.setAttribute('width', '0')
      el.setAttribute('height', '0')
      el.style.position = 'absolute'
      const paths = (list: readonly string[]) => list.map((d) => `<path d="${d}"/>`).join('')
      const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
      // Paths are our own generated data (src/data/bodyart), never user input. The id can come from settings.
      el.innerHTML =
        `<g id="${escapeAttr(id)}"><g fill="var(--body-base)"><path d="${view.silhouette}"/>${paths(view.detail)}</g>` +
        `<g fill="var(--text-ink)" fill-opacity="${REST}">${paths(Object.values(view.muscles).flat())}${paths(view.detail)}</g></g>`
      document.body.append(el)
      entry = { count: 0, el }
      shared.set(id, entry)
    }
    const owned = entry
    owned.count++
    return () => {
      if (--owned.count > 0) return
      owned.el.remove()
      shared.delete(id)
    }
  }, [id, view])
}

/**
 * Anatomical front or back figure, shaded per muscle, or one muscle's tile crop.
 * Works anywhere: `<BodyMap figure="female" view="front" className="h-[240px] w-[120px]" />` draws one
 * figure at rest (keep the box 1:2; every view's viewBox is 1:2, so all figures stand at the same height).
 */
export function BodyMap({ figure, view = 'front', levels, selected, only, onToggle, highContrast = false, className }: BodyMapProps) {
  const art = useFigureArt(figure)
  const tile = only ? art?.tiles[only] : undefined
  const sharedId = `bodyart-${figure}-${tile?.view}`
  useSharedView(sharedId, tile && art ? art[tile.view] : undefined)

  if (only) {
    return (
      <svg viewBox={tile?.box} className={className} aria-hidden="true" data-figure={figure}>
        {tile && art && (
          <>
            <use href={`#${sharedId}`} />
            <g fill={INK}>
              {art[tile.view].muscles[only]?.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
          </>
        )}
      </svg>
    )
  }

  const v = art?.[view]
  const muscles = v ? (Object.entries(v.muscles) as [MuscleId, string[]][]) : []
  return (
    <svg
      viewBox={v?.viewBox}
      className={className}
      role="img"
      aria-label={view === 'front' ? 'Front view' : 'Back view'}
      data-view={view}
      data-figure={figure}
    >
      {v && (
        <>
          {highContrast && (
            <g fill="none" stroke="var(--body-contrast-halo)" strokeWidth={30} strokeLinejoin="round">
              <path d={v.silhouette} />
              {v.detail.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
          )}
          {/* The outline leaves out the head on some views, so the detail parts get the base tone too. */}
          <g fill={highContrast ? 'var(--body-contrast-base)' : 'var(--body-base)'}>
            <path d={v.silhouette} />
            {v.detail.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          {/* All rings before all fills: each fill covers the inner half of its own stroke, so a
              many-part muscle reads as one outlined group with the ring running through its grooves. */}
          {muscles
            .filter(([id]) => selected?.includes(id))
            .map(([id, paths]) => (
              <g key={id} className="bodyart-ring" fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round">
                {paths.map((d) => (
                  <path key={d} d={d} vectorEffect="non-scaling-stroke" />
                ))}
              </g>
            ))}
          {muscles.map(([id, paths]) => (
            <g
              key={id}
              className="bodyart-fill"
              fill={highContrast ? 'var(--body-contrast-muscle)' : INK}
              style={{
                fillOpacity: highContrast ? 0.96 : REST + (1 - REST) * clamp01(levels?.[id] ?? 0),
                cursor: onToggle ? 'pointer' : undefined,
              }}
              // Pointer convenience only: the picker tiles are the keyboard and screen-reader path.
              onClick={onToggle ? () => onToggle(id) : undefined}
            >
              {paths.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
          ))}
          <g fill={highContrast ? 'var(--body-contrast-detail)' : INK} fillOpacity={highContrast ? 1 : REST}>
            {v.detail.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        </>
      )}
    </svg>
  )
}
