import { useId } from 'react'
import type { UnitSystem } from '../db'
import type { LoadKind } from '../data/sample'
import { cablePinPlate, dumbbellSize } from './miniLoadMath'

// Heaviest first. Same index = same colour and thickness in both units (spec section 7).
const PLATES: Record<UnitSystem, number[]> = {
  lb: [55, 45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
}
const FILL = ['--plate-red', '--plate-blue', '--plate-yellow', '--plate-green', '--plate-white', '--plate-change', '--plate-change']
const WIDTH = [5.4, 4.8, 4.0, 3.3, 2.5, 2.0, 1.6]
const HEIGHT = [28, 28, 28, 28, 28, 17, 13]

const STACK_PLATES = 5
const STACK_TOP = 6.2
const STACK_H = 3.5
const STACK_STEP = 4.45
const DB_KNURL = [20.4, 21.8, 23.2, 24.6, 26, 27.4, 28.8, 30.2, 31.6]
const BAR_KNURL = [2.2, 3.6, 5, 6.4, 7.8, 9.2]

function headPath(x: number, y: number, w: number, h: number, bev: number): string {
  const r = x + w
  const b = y + h
  return `M${x + bev} ${y}H${r - bev}L${r} ${y + bev}V${b - bev}L${r - bev} ${b}H${x + bev}L${x} ${b - bev}V${y + bev}Z`
}

function SteelGradV({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="var(--hw-steel-mid)" />
      <stop offset="0.26" stopColor="var(--hw-steel-hi)" />
      <stop offset="0.54" stopColor="var(--hw-steel-mid)" />
      <stop offset="0.84" stopColor="var(--hw-steel-lo)" />
      <stop offset="1" stopColor="var(--hw-steel-rim)" />
    </linearGradient>
  )
}

/** Realistic physical load glyph for lift rows: competition bumper barbell, urethane pro dumbbell, or pin-loaded cable stack. */
export function MiniLoad({
  kind,
  plates = [],
  unit,
  weight,
}: {
  kind: LoadKind
  plates?: number[]
  unit: UnitSystem
  weight?: number
}) {
  const uid = useId()
  const gSteelV = `${uid}-sv`

  if (kind === 'dumbbell') {
    const gRubber = `${uid}-rb`
    const gEndCap = `${uid}-ec`
    const { headW, headH, capW, bev } = dumbbellSize(weight, unit)
    const cy = 16
    const top = cy - headH / 2
    const innerGap = 18.4
    const leftX = 26 - innerGap / 2 - headW
    const rightX = 26 + innerGap / 2
    const capH = headH - 4.4
    const capY = cy - capH / 2
    const leftCapX = leftX - capW
    const rightCapX = rightX + headW
    const collarW = 2.4
    const leftCollarX = leftX + headW
    const rightCollarX = rightX - collarW

    return (
      <svg width="52" height="32" viewBox="0 0 52 32" className="shrink-0" role="img" aria-label="Dumbbells">
        <defs>
          <SteelGradV id={gSteelV} />
          <linearGradient id={gRubber} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--hw-rubber-rim)" />
            <stop offset="0.18" stopColor="var(--hw-rubber-hi)" />
            <stop offset="0.46" stopColor="var(--hw-rubber-mid)" />
            <stop offset="0.82" stopColor="var(--hw-rubber-lo)" />
            <stop offset="1" stopColor="var(--hw-rubber-rim)" />
          </linearGradient>
          <linearGradient id={gEndCap} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--hw-rubber-mid)" />
            <stop offset="0.24" stopColor="var(--hw-rubber-hi)" />
            <stop offset="0.6" stopColor="var(--hw-rubber-lo)" />
            <stop offset="1" stopColor="var(--hw-rubber-mid)" />
          </linearGradient>
        </defs>

        <ellipse cx={leftX + headW / 2} cy={top + headH + 1.1} rx={headW * 0.52} ry="1.2" fill="rgb(0 0 0 / 0.28)" />
        <ellipse cx={rightX + headW / 2} cy={top + headH + 1.1} rx={headW * 0.52} ry="1.2" fill="rgb(0 0 0 / 0.28)" />

        <path
          d={`M${leftCollarX + collarW - 0.3} 14.3Q26 13.4 ${rightCollarX + 0.3} 14.3V17.7Q26 18.6 ${leftCollarX + collarW - 0.3} 17.7Z`}
          fill={`url(#${gSteelV})`}
          stroke="var(--hw-groove)"
          strokeWidth="0.45"
        />
        <g stroke="rgb(0 0 0 / 0.34)" strokeWidth="0.55">
          {DB_KNURL.map((kx) => (
            <line key={kx} x1={kx} y1="14.25" x2={kx} y2="17.75" />
          ))}
        </g>
        <line x1="19.5" y1="14.2" x2="19.5" y2="17.8" stroke="var(--hw-steel-hi)" strokeOpacity="0.65" strokeWidth="0.55" />
        <line x1="32.5" y1="14.2" x2="32.5" y2="17.8" stroke="var(--hw-steel-hi)" strokeOpacity="0.65" strokeWidth="0.55" />

        <rect x={leftCollarX} y="12.1" width={collarW} height="7.8" rx="0.7" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.45" />
        <rect x={rightCollarX} y="12.1" width={collarW} height="7.8" rx="0.7" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.45" />

        <path
          d={`M${leftCapX + 0.8} ${capY}H${leftX + 0.4}V${capY + capH}H${leftCapX + 0.8}L${leftCapX} ${capY + capH - 1.2}V${capY + 1.2}Z`}
          fill={`url(#${gEndCap})`}
          stroke="var(--hw-groove)"
          strokeWidth="0.45"
        />
        <path
          d={`M${rightCapX - 0.4} ${capY}H${rightCapX + capW - 0.8}L${rightCapX + capW} ${capY + 1.2}V${capY + capH - 1.2}L${rightCapX + capW - 0.8} ${capY + capH}H${rightCapX - 0.4}Z`}
          fill={`url(#${gEndCap})`}
          stroke="var(--hw-groove)"
          strokeWidth="0.45"
        />

        <path d={headPath(leftX, top, headW, headH, bev)} fill={`url(#${gRubber})`} stroke="var(--hw-groove)" strokeWidth="0.55" />
        <path d={headPath(rightX, top, headW, headH, bev)} fill={`url(#${gRubber})`} stroke="var(--hw-groove)" strokeWidth="0.55" />

        <line x1={leftX + bev} y1={top + 0.75} x2={leftX + headW - bev} y2={top + 0.75} stroke="var(--hw-edge)" strokeWidth="0.75" strokeLinecap="round" />
        <line x1={rightX + bev} y1={top + 0.75} x2={rightX + headW - bev} y2={top + 0.75} stroke="var(--hw-edge)" strokeWidth="0.75" strokeLinecap="round" />
        <line x1={leftX + headW - 0.8} y1={top + bev} x2={leftX + headW - 0.8} y2={top + headH - bev} stroke="rgb(255 255 255 / 0.14)" strokeWidth="0.65" />
        <line x1={rightX + 0.8} y1={top + bev} x2={rightX + 0.8} y2={top + headH - bev} stroke="rgb(255 255 255 / 0.14)" strokeWidth="0.65" />
        <line x1={leftX + 1.1} y1={top + bev + 0.4} x2={leftX + 1.1} y2={top + headH - bev - 0.4} stroke="rgb(0 0 0 / 0.28)" strokeWidth="0.55" />
        <line x1={rightX + headW - 1.1} y1={top + bev + 0.4} x2={rightX + headW - 1.1} y2={top + headH - bev - 0.4} stroke="rgb(0 0 0 / 0.28)" strokeWidth="0.55" />
      </svg>
    )
  }

  if (kind === 'cable') {
    const gSteelH = `${uid}-sh`
    const gStackOn = `${uid}-so`
    const gStackOff = `${uid}-sf`
    const pinned = cablePinPlate(weight, unit)
    const pinIdx = pinned ?? 2
    const pinY = STACK_TOP + (pinIdx - 1) * STACK_STEP + STACK_H / 2

    return (
      <svg width="52" height="32" viewBox="0 0 52 32" className="shrink-0" role="img" aria-label="Cable stack">
        <defs>
          <SteelGradV id={gSteelV} />
          <linearGradient id={gSteelH} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--hw-steel-lo)" />
            <stop offset="0.34" stopColor="var(--hw-steel-hi)" />
            <stop offset="0.65" stopColor="var(--hw-steel-mid)" />
            <stop offset="1" stopColor="var(--hw-steel-lo)" />
          </linearGradient>
          <linearGradient id={gStackOn} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--hw-stack-hi)" />
            <stop offset="0.32" stopColor="var(--hw-stack-mid)" />
            <stop offset="1" stopColor="var(--hw-stack-lo)" />
          </linearGradient>
          <linearGradient id={gStackOff} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--hw-stack-rest-hi)" />
            <stop offset="0.35" stopColor="var(--hw-stack-rest-mid)" />
            <stop offset="1" stopColor="var(--hw-stack-rest-lo)" />
          </linearGradient>
        </defs>

        <rect x="14.2" y="2" width="2.1" height="27.2" rx="0.6" fill={`url(#${gSteelH})`} />
        <rect x="34.1" y="2" width="2.1" height="27.2" rx="0.6" fill={`url(#${gSteelH})`} />

        <rect x="24.4" y="0" width="1.6" height="4.4" fill={`url(#${gSteelH})`} />
        <rect x="22.6" y="3.4" width="5.2" height="3.1" rx="0.9" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.45" />
        <circle cx="25.2" cy="4.95" r="0.65" fill="var(--hw-steel-lo)" />

        <rect x="10" y="28.7" width="30.4" height="2.1" rx="0.8" fill={`url(#${gStackOff})`} stroke="var(--hw-groove)" strokeWidth="0.45" />

        {Array.from({ length: STACK_PLATES }, (_, i) => {
          const plateNum = i + 1
          const y = STACK_TOP + i * STACK_STEP
          const engaged = pinned === undefined || plateNum <= pinned
          const isSelected = plateNum === pinIdx
          return (
            <g key={plateNum}>
              <rect
                x="10.7"
                y={y}
                width="29"
                height={STACK_H}
                rx="0.95"
                fill={`url(#${engaged ? gStackOn : gStackOff})`}
                stroke="var(--hw-groove)"
                strokeWidth="0.5"
              />
              <line
                x1="11.8"
                y1={y + 0.55}
                x2="38.6"
                y2={y + 0.55}
                stroke="var(--hw-edge)"
                strokeOpacity={engaged ? 0.95 : 0.35}
                strokeWidth="0.55"
                strokeLinecap="round"
              />
              <circle
                cx="25.2"
                cy={y + STACK_H / 2}
                r={isSelected ? 1.05 : 0.85}
                fill={isSelected ? `url(#${gSteelV})` : 'rgb(0 0 0 / 0.58)'}
                stroke={isSelected ? 'var(--hw-groove)' : 'rgb(255 255 255 / 0.16)'}
                strokeWidth="0.35"
              />
            </g>
          )
        })}

        <rect x="39.5" y={pinY - 0.9} width="3.5" height="1.8" rx="0.4" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.4" />
        <rect x="42.4" y={pinY - 2.35} width="5.6" height="4.7" rx="1.45" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.5" />
        <line x1="44" y1={pinY - 1.55} x2="44" y2={pinY + 1.55} stroke="rgb(0 0 0 / 0.28)" strokeWidth="0.55" />
        <line x1="46.1" y1={pinY - 1.55} x2="46.1" y2={pinY + 1.55} stroke="rgb(0 0 0 / 0.28)" strokeWidth="0.55" />
      </svg>
    )
  }

  const gShade = `${uid}-sd`
  const rects: { x: number; y: number; w: number; h: number; fill: string; white: boolean }[] = []
  let x = 14.3
  for (const p of plates) {
    const rank = Math.max(PLATES[unit].indexOf(p), 0)
    rects.push({ x, y: 16 - HEIGHT[rank] / 2, w: WIDTH[rank], h: HEIGHT[rank], fill: `var(${FILL[rank]})`, white: rank === 4 })
    x += WIDTH[rank] + 1.0
  }
  const collarX = Math.min(x + 0.5, 45.6)

  return (
    <svg width="52" height="32" viewBox="0 0 52 32" className="shrink-0" role="img" aria-label={plates.length > 0 ? `Per side: ${plates.join(', ')} ${unit}` : 'Barbell'}>
      <defs>
        <SteelGradV id={gSteelV} />
        <linearGradient id={gShade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
          <stop offset="0.2" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="0.5" stopColor="#000" stopOpacity="0" />
          <stop offset="0.78" stopColor="#000" stopOpacity="0.18" />
          <stop offset="0.94" stopColor="#000" stopOpacity="0.44" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.12" />
        </linearGradient>
      </defs>

      <rect x="0.6" y="14.6" width="11.2" height="2.8" rx="0.8" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.4" />
      <g stroke="rgb(0 0 0 / 0.3)" strokeWidth="0.5">
        {BAR_KNURL.map((kx) => (
          <line key={kx} x1={kx} y1="14.8" x2={kx} y2="17.2" />
        ))}
      </g>

      <rect x="13.2" y="14.1" width="37.4" height="3.8" rx="1.2" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.45" />
      <rect x="11.4" y="11.2" width="2.4" height="9.6" rx="0.7" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.45" />

      {rects.map((r, i) => (
        <g key={i}>
          <rect
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            rx="0.75"
            fill={r.fill}
            stroke={r.white ? 'var(--plate-white-edge)' : 'rgb(0 0 0 / 0.34)'}
            strokeWidth={r.white ? 0.55 : 0.35}
          />
          <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="0.75" fill={`url(#${gShade})`} />
          <line x1={r.x + 0.65} y1={r.y + 1.2} x2={r.x + 0.65} y2={r.y + r.h - 1.2} stroke="rgb(255 255 255 / 0.16)" strokeWidth="0.5" />
        </g>
      ))}

      <rect x={collarX + 0.7} y="9.5" width="2" height="2" rx="0.5" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.4" />
      <rect x={collarX} y="10.8" width="3.5" height="10.4" rx="0.9" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.45" />
      <line x1={collarX + 1.75} y1="11.4" x2={collarX + 1.75} y2="20.6" stroke="rgb(0 0 0 / 0.32)" strokeWidth="0.5" />
    </svg>
  )
}
