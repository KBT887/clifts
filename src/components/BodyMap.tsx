import { useLayoutEffect, useRef, useState } from 'react'
import { BODY_BASE, BODY_MUSCLES, BODY_VIEWBOX, type BodyView } from '../data/bodymap'
import type { MuscleId } from '../data/muscles'

export type { BodyView }

export interface BodyMapProps {
  view: BodyView
  /** Fill strength per muscle, 0..1 (done / target). Missing means 0. */
  levels?: Partial<Record<MuscleId, number>>
  /** Muscles drawn with the selected outline. */
  selected?: readonly MuscleId[]
  /** Tile mode: draw only this muscle, at full ink, over the base silhouette. */
  only?: MuscleId
  /** When given, muscles are tappable. */
  onToggle?: (muscle: MuscleId) => void
  className?: string
}

const INK = 'var(--text-ink)'
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/** Square window around a muscle, so slivers (forearms, adductors) fill a small tile. */
function zoomBox(box: { x: number; y: number; width: number; height: number }): string {
  const side = Math.max(box.width, box.height) * 1.18 + 4
  const s = Math.max(side, 44)
  const x = Math.min(100 - s, Math.max(0, box.x + box.width / 2 - s / 2))
  const y = Math.min(200 - s, Math.max(0, box.y + box.height / 2 - s / 2))
  return `${x.toFixed(1)} ${y.toFixed(1)} ${s.toFixed(1)} ${s.toFixed(1)}`
}

/** Original front or back silhouette with one region per muscle. */
export function BodyMap({ view, levels, selected, only, onToggle, className }: BodyMapProps) {
  const muscles = BODY_MUSCLES[view]
  const ids = (only ? [only] : (Object.keys(muscles) as MuscleId[])).filter((id) => muscles[id])
  const onlyRef = useRef<SVGPathElement>(null)
  const [tileBox, setTileBox] = useState<string | null>(null)

  useLayoutEffect(() => {
    // getBBox is missing in some test DOMs; the full-body box is a fine fallback.
    const box = only ? onlyRef.current?.getBBox?.() : undefined
    setTileBox(box ? zoomBox(box) : null)
  }, [only, view])

  return (
    <svg
      viewBox={only && tileBox ? tileBox : BODY_VIEWBOX}
      className={className}
      role="img"
      aria-label={only ? undefined : view === 'front' ? 'Front view' : 'Back view'}
      aria-hidden={only ? true : undefined}
      data-view={view}
    >
      <path d={BODY_BASE[view]} fill="var(--body-base)" />
      {ids.map((id) => {
        const isSelected = selected?.includes(id) ?? false
        return (
          <path
            key={id}
            ref={only ? onlyRef : undefined}
            d={muscles[id]}
            fill={INK}
            fillOpacity={only ? 1 : 0.15 + 0.85 * clamp01(levels?.[id] ?? 0)}
            stroke={isSelected ? INK : 'none'}
            strokeWidth={isSelected ? 1.6 : 0}
            strokeLinejoin="round"
            // Pointer convenience only: the picker tiles are the keyboard and screen-reader path.
            onClick={onToggle ? () => onToggle(id) : undefined}
            style={onToggle ? { cursor: 'pointer' } : undefined}
          />
        )
      })}
    </svg>
  )
}
