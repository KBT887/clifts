import { useId } from 'react'
import type { UnitSystem } from '../db'
import type { LoadKind } from '../data/sample'

// Heaviest first. Same index = same colour and thickness in both units (spec section 7).
const PLATES: Record<UnitSystem, number[]> = {
  lb: [55, 45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
}
const FILL = ['--plate-red', '--plate-blue', '--plate-yellow', '--plate-green', '--plate-white', '--plate-change', '--plate-change']
const WIDTH = [4.4, 3.96, 3.3, 2.64, 1.9, 1.6, 1.3]
const HEIGHT = [26.4, 26.4, 26.4, 26.4, 26.4, 16, 12]

/** Small load glyph for lift rows: plates per side on a bar, a dumbbell, or a cable stack. 44 x 28, from Figma MiniLoad. */
export function MiniLoad({ kind, plates = [], unit }: { kind: LoadKind; plates?: number[]; unit: UnitSystem }) {
  const shade = useId()
  if (kind === 'dumbbell') {
    return (
      <svg width="44" height="28" viewBox="0 0 44 28" className="shrink-0" role="img" aria-label="Dumbbells">
        <rect x="14" y="12.5" width="16" height="3" fill="var(--metal-bar)" />
        <rect x="6" y="5" width="8" height="18" rx="2" fill="var(--line-strong)" />
        <rect x="30" y="5" width="8" height="18" rx="2" fill="var(--line-strong)" />
      </svg>
    )
  }
  if (kind === 'cable') {
    return (
      <svg width="44" height="28" viewBox="0 0 44 28" className="shrink-0" role="img" aria-label="Cable stack">
        <rect x="21.5" y="0" width="1" height="5" fill="var(--metal-bar)" />
        <rect x="13" y="5" width="18" height="6" rx="1.5" fill="var(--line-strong)" />
        <rect x="13" y="12" width="18" height="5" rx="1.5" fill="var(--line-default)" />
        <rect x="13" y="18" width="18" height="5" rx="1.5" fill="var(--line-default)" />
      </svg>
    )
  }
  const rects: { x: number; y: number; w: number; h: number; fill: string; white: boolean }[] = []
  let x = 10
  for (const p of plates) {
    const rank = Math.max(PLATES[unit].indexOf(p), 0)
    rects.push({ x, y: 14 - HEIGHT[rank] / 2, w: WIDTH[rank], h: HEIGHT[rank], fill: `var(${FILL[rank]})`, white: rank === 4 })
    x += WIDTH[rank] + 1.94
  }
  return (
    <svg width="44" height="28" viewBox="0 0 44 28" className="shrink-0" role="img" aria-label={plates.length > 0 ? `Per side: ${plates.join(', ')} ${unit}` : 'Barbell'}>
      <defs>
        <linearGradient id={shade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.3" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.65" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.38" />
        </linearGradient>
      </defs>
      <rect x="0" y="12.5" width="44" height="3" rx="1.5" fill="var(--metal-bar)" />
      {rects.map((r, i) => (
        <g key={i}>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="0.55" fill={r.fill} stroke={r.white ? 'var(--plate-white-edge)' : 'rgb(0 0 0 / 0.28)'} strokeWidth={r.white ? 0.5 : 0.22} />
          <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="0.55" fill={`url(#${shade})`} />
        </g>
      ))}
      <rect x={x + 1} y="9" width="3" height="10" rx="1" fill="var(--metal-collar)" />
    </svg>
  )
}
