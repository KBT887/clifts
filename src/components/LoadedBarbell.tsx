import { useId } from 'react'
import { barAndPlates, type Exercise, type GymProfile, type UnitSystem } from '../db'
import { primaryEquipmentId } from '../lib/liftEquipment'
import { DEFAULT_BAR, DEFAULT_PLATES, loadBar } from '../lib/plates'
import { EquipmentIcon } from './EquipmentIcon'
import { MiniLoad } from './MiniLoad'

const PLATE_RANKS: Record<UnitSystem, readonly number[]> = {
  lb: [55, 45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
}
const FILL = ['--plate-red', '--plate-blue', '--plate-yellow', '--plate-green', '--plate-white', '--plate-change', '--plate-change']
const BASE_W = [18, 17, 15, 13, 10, 8, 6.5]
const BASE_H = [94, 94, 84, 72, 56, 46, 36]

const VIEW_W = 340
const VIEW_H = 124
const CX = 170
const CY = 54
const RIGHT_START = 244
const LEFT_START = VIEW_W - RIGHT_START
const DEFAULT_SLEEVE_RIGHT = 329
const MAX_SLEEVE_RIGHT = 334.5
const MAX_STACK_W = 82
const MIN_PLATE_W = 3.5

export interface LoadedBarbellProps {
  exercise: Pick<Exercise, 'equipment' | 'requiredEquipment' | 'loadMode'>
  weight: number | null
  unit: UnitSystem
  gym: GymProfile | undefined
  onSnapWeight?: (weight: number) => void
}

function summarizePlates(plates: readonly number[], sep = ', '): string {
  if (plates.length === 0) return ''
  // Compact summary when a very heavy bar carries 7+ plates per side, exact list otherwise.
  if (plates.length <= 6) return plates.join(sep)
  const counts: [number, number][] = []
  for (const p of plates) {
    const last = counts[counts.length - 1]
    if (last && last[0] === p) last[1] += 1
    else counts.push([p, 1])
  }
  return counts.map(([w, c]) => (c > 1 ? `${c}×${w}` : String(w))).join(' + ')
}

function labelSpan(plate: number): number {
  return String(plate).length * 6.5 + 3
}

/**
 * Full symmetric Olympic bar drawn behind the plates: 28 mm steel shaft with crosshatch grip knurling,
 * centre knurl and smooth grip ring marks, machined inner sleeve-stop flanges, 50 mm brushed-chrome
 * loading sleeves with machined grooves, and recessed dark steel end caps.
 */
function OlympicBarHardware({
  steelId,
  knurlId,
  sleeveRight,
}: {
  steelId: string
  knurlId: string
  sleeveRight: number
}) {
  const sleeveLeft = VIEW_W - sleeveRight
  const sleeveW = 99 - sleeveLeft
  const shadowRx = Math.min(160, sleeveRight - CX - 6)
  const steelRect = (x: number, w: number, h: number, rx: number) => (
    <rect x={x} y={CY - h / 2} width={w} height={h} rx={rx} fill={`url(#${steelId})`} stroke="var(--hw-groove)" strokeWidth="0.9" />
  )
  const knurlRect = (x1: number, x2: number) => <rect x={x1} y={CY - 3.8} width={x2 - x1} height="7.6" fill={`url(#${knurlId})`} />
  const ring = (x: number) => <rect x={x - 1.2} y={CY - 3.8} width="2.4" height="7.6" fill={`url(#${steelId})`} />

  return (
    <g>
      {/* Soft contact shadow under the bar */}
      <ellipse cx={CX} cy={106} rx={shadowRx} ry="2.6" fill="rgb(0 0 0 / 0.16)" />

      {/* 50 mm brushed-chrome loading sleeves (drawn behind plates) */}
      {steelRect(sleeveLeft, sleeveW, 14, 2.8)}
      {steelRect(241, sleeveW, 14, 2.8)}
      {[sleeveLeft + 8, 88, 252, sleeveRight - 8].map((gx) => (
        <line key={gx} x1={gx} y1={CY - 6.1} x2={gx} y2={CY + 6.1} stroke="rgb(0 0 0 / 0.28)" strokeWidth="0.85" />
      ))}
      <line x1={sleeveLeft + 2} y1={CY - 4.9} x2={96} y2={CY - 4.9} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />
      <line x1={244} y1={CY - 4.9} x2={sleeveRight - 2} y2={CY - 4.9} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />

      {/* Recessed dark steel end caps */}
      <rect x={sleeveLeft - 3.5} y={CY - 5.5} width="4.5" height="11" rx="1.8" fill="var(--hw-steel-lo)" stroke="var(--hw-groove)" strokeWidth="0.85" />
      <rect x={sleeveRight - 1} y={CY - 5.5} width="4.5" height="11" rx="1.8" fill="var(--hw-steel-lo)" stroke="var(--hw-groove)" strokeWidth="0.85" />
      <line x1={sleeveLeft - 1.8} y1={CY - 3.6} x2={sleeveLeft - 1.8} y2={CY + 3.6} stroke="var(--hw-edge)" strokeWidth="0.7" strokeLinecap="round" opacity="0.32" />
      <line x1={sleeveRight + 1.8} y1={CY - 3.6} x2={sleeveRight + 1.8} y2={CY + 3.6} stroke="var(--hw-edge)" strokeWidth="0.7" strokeLinecap="round" opacity="0.32" />

      {/* 28 mm Olympic steel shaft: smooth base, crosshatch grip knurling, centre knurl, smooth ring marks */}
      {steelRect(104, 132, 9, 1.8)}
      {knurlRect(113, 151)}
      {knurlRect(163, 177)}
      {knurlRect(189, 227)}
      {ring(132)}
      {ring(208)}
      <line x1="106" y1={CY - 2.6} x2="234" y2={CY - 2.6} stroke="var(--hw-edge)" strokeWidth="0.8" strokeLinecap="round" opacity="0.72" />

      {/* Machined inner sleeve-stop flanges */}
      {steelRect(97, 8, 30, 2.3)}
      {steelRect(235, 8, 30, 2.3)}
      <line x1="98.8" y1={CY - 13} x2="103.2" y2={CY - 13} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />
      <line x1="236.8" y1={CY - 13} x2="241.2" y2={CY - 13} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />
      <line x1="102.2" y1={CY - 12.2} x2="102.2" y2={CY + 12.2} stroke="rgb(0 0 0 / 0.22)" strokeWidth="0.8" />
      <line x1="237.8" y1={CY - 12.2} x2="237.8" y2={CY + 12.2} stroke="rgb(0 0 0 / 0.22)" strokeWidth="0.8" />
    </g>
  )
}

function LockjawCollar({
  x,
  w,
  h,
  latchW,
  latchH,
  steelId,
}: {
  x: number
  w: number
  h: number
  latchW: number
  latchH: number
  steelId: string
}) {
  const top = CY - h / 2
  const mid = x + w / 2
  return (
    <g>
      <rect
        x={x + (w - latchW) / 2}
        y={top - latchH + 1}
        width={latchW}
        height={latchH}
        rx="1.4"
        fill={`url(#${steelId})`}
        stroke="var(--hw-groove)"
        strokeWidth="0.8"
      />
      <rect x={x} y={top} width={w} height={h} rx="2.3" fill={`url(#${steelId})`} stroke="var(--hw-groove)" strokeWidth="0.9" />
      <line x1={x + 1.5} y1={top + 1.8} x2={x + w - 1.5} y2={top + 1.8} stroke="var(--hw-edge)" strokeWidth="1" strokeLinecap="round" />
      <line x1={mid} y1={top + 2.5} x2={mid} y2={top + h - 2.5} stroke="rgb(0 0 0 / 0.34)" strokeWidth="1" />
    </g>
  )
}

/**
 * Direction D Live Set hero: full symmetric studio-lit LoadedBarbell (which doubles as the live plate calculator)
 * for barbell lifts, and matching monochrome studio hardware display for dumbbell, cable, machine & BW lifts.
 */
export function LoadedBarbell({ exercise, weight, unit, gym, onSnapWeight }: LoadedBarbellProps) {
  const uid = useId()
  const gSteelV = `${uid}-sv`
  const gShade = `${uid}-sd`
  const pKnurl = `${uid}-kn`

  if (exercise.equipment === 'barbell' && exercise.loadMode === 'external') {
    const { bar: barWeight, plates: inv } = gym ? barAndPlates(gym, unit) : { bar: DEFAULT_BAR[unit], plates: DEFAULT_PLATES[unit] }
    const effectiveTotal = weight !== null && Number.isFinite(weight) ? weight : barWeight
    const result = loadBar(effectiveTotal, barWeight, inv)
    const perSide = result.loadable ? result.perSide : []

    const rawSpecs = perSide.map((p) => {
      const rank = PLATE_RANKS[unit].indexOf(p)
      const idx = rank >= 0 ? rank : 5
      return { p, fill: `var(${FILL[idx]})`, white: idx === 4, w: BASE_W[idx], h: BASE_H[idx] }
    })

    const n = rawSpecs.length
    let gap = n > 5 ? 1.2 : 2.5
    if (n > 1 && n * MIN_PLATE_W + (n - 1) * gap > MAX_STACK_W) {
      gap = Math.max(0.5, (MAX_STACK_W - n * MIN_PLATE_W) / (n - 1))
    }
    const availPlateW = Math.max(n * MIN_PLATE_W, MAX_STACK_W - Math.max(0, n - 1) * gap)
    const rawPlateW = rawSpecs.reduce((s, sp) => s + sp.w, 0)
    let widths = rawSpecs.map((sp) => sp.w)
    if (rawPlateW > availPlateW) {
      const locked = new Array<boolean>(n).fill(false)
      let remAvail = availPlateW
      let remRaw = rawPlateW
      let changed = true
      while (changed) {
        changed = false
        const ratio = remRaw > 0 ? remAvail / remRaw : 1
        for (let i = 0; i < n; i++) {
          if (!locked[i] && rawSpecs[i].w * ratio < MIN_PLATE_W) {
            locked[i] = true
            remAvail -= MIN_PLATE_W
            remRaw -= rawSpecs[i].w
            changed = true
          }
        }
      }
      const finalRatio = remRaw > 0 ? Math.max(0, remAvail) / remRaw : 1
      widths = rawSpecs.map((sp, i) =>
        locked[i] ? MIN_PLATE_W : Math.max(MIN_PLATE_W, Math.round(sp.w * finalRatio * 10) / 10),
      )
    }

    const drawn: {
      p: number
      fill: string
      white: boolean
      w: number
      h: number
      rx: number
      leftX: number
      rightX: number
      rightLabelX: number
      leftLabelX: number
    }[] = []
    let cursor = 0
    let prevLabelRight = -Infinity
    let maxLabelRight = 0
    for (let i = 0; i < n; i++) {
      const sp = rawSpecs[i]
      const w = widths[i]
      const rightX = RIGHT_START + cursor
      const leftX = LEFT_START - cursor - w
      cursor += w + gap

      const rcx = rightX + w / 2
      const halfSpan = labelSpan(sp.p) / 2
      const rightLabelX = i === 0 ? rcx : Math.max(rcx, prevLabelRight + halfSpan + 2)
      prevLabelRight = rightLabelX + halfSpan
      maxLabelRight = Math.max(maxLabelRight, prevLabelRight)

      drawn.push({
        ...sp,
        w,
        rx: Math.min(3.2, Math.max(1.2, w * 0.24)),
        leftX,
        rightX,
        rightLabelX,
        leftLabelX: VIEW_W - rightLabelX,
      })
    }

    const stackW = n > 0 ? cursor - gap : 0
    const dense = n > 5
    const collarW = dense ? 6.5 : 8.5
    const collarH = dense ? 24 : 26
    const collarGap = dense ? 1.2 : 1.8
    const latchW = dense ? 3.8 : 4.8
    const latchH = dense ? 4.4 : 5
    const rightCollarX = RIGHT_START + stackW + collarGap
    const leftCollarX = LEFT_START - stackW - collarGap - collarW
    const sleeveRight = n > 0 ? Math.min(MAX_SLEEVE_RIGHT, Math.max(DEFAULT_SLEEVE_RIGHT, rightCollarX + collarW + 2)) : DEFAULT_SLEEVE_RIGHT
    const showPerPlateLabels = n > 0 && n <= 4 && maxLabelRight <= VIEW_W - 4

    const caption =
      weight === null
        ? `${barWeight} ${unit} bar · enter working weight below`
        : result.loadable
          ? perSide.length > 0
            ? `${barWeight} ${unit} bar + per side: ${summarizePlates(perSide)}`
            : `Empty ${barWeight} ${unit} bar`
          : `Not loadable with ${gym?.name ?? 'this gym'}'s plates`

    // v3.2 visible caption: "45 + 25 lb per side on a 45 lb bar" (the plate list leads, the bar is muted).
    const shownCaption =
      weight !== null && result.loadable && perSide.length > 0 ? (
        <>
          <span className="font-semibold text-ink">
            {summarizePlates(perSide, ' + ')} {unit} per side
          </span>{' '}
          on a {barWeight} {unit} bar
        </>
      ) : (
        caption
      )

    const renderPlate = (x: number, w: number, h: number, rx: number, fill: string, white: boolean) => {
      const top = CY - h / 2
      const specInset = Math.min(2.4, w * 0.24)
      const bevelInset = Math.min(2.0, w * 0.2)
      const padY = Math.min(5, h * 0.12)
      return (
        <>
          <rect
            x={x}
            y={top}
            width={w}
            height={h}
            rx={rx}
            fill={fill}
            stroke={white ? 'var(--plate-white-edge)' : 'rgb(0 0 0 / 0.38)'}
            strokeWidth={white ? 1.15 : 0.9}
          />
          <rect x={x} y={top} width={w} height={h} rx={rx} fill={`url(#${gShade})`} />
          <line
            x1={x + specInset}
            y1={top + padY}
            x2={x + specInset}
            y2={top + h - padY}
            stroke="rgb(255 255 255 / 0.22)"
            strokeWidth={w >= 10 ? 1.45 : 0.8}
            strokeLinecap="round"
          />
          {w >= 5.5 && (
            <line
              x1={x + w - bevelInset}
              y1={top + padY}
              x2={x + w - bevelInset}
              y2={top + h - padY}
              stroke="rgb(0 0 0 / 0.16)"
              strokeWidth={w >= 10 ? 1.05 : 0.7}
              strokeLinecap="round"
            />
          )}
        </>
      )
    }

    const labelStyle = {
      fill: 'var(--text-muted)',
      font: '700 10.5px "Archivo Variable", system-ui, sans-serif',
      fontStretch: '115%',
    } as const

    return (
      <div>
        <div
          className="px-1"
          role="img"
          aria-label={weight !== null ? `Plate stack for ${weight} ${unit}: ${caption}` : 'Empty barbell'}
        >
          <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="block h-auto w-full" aria-hidden="true">
            <defs>
              <linearGradient id={gSteelV} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--hw-steel-mid)" />
                <stop offset="0.26" stopColor="var(--hw-steel-hi)" />
                <stop offset="0.54" stopColor="var(--hw-steel-mid)" />
                <stop offset="0.84" stopColor="var(--hw-steel-lo)" />
                <stop offset="1" stopColor="var(--hw-steel-rim)" />
              </linearGradient>
              <linearGradient id={gShade} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
                <stop offset="0.18" stopColor="#fff" stopOpacity="0.1" />
                <stop offset="0.48" stopColor="#000" stopOpacity="0" />
                <stop offset="0.78" stopColor="#000" stopOpacity="0.2" />
                <stop offset="0.94" stopColor="#000" stopOpacity="0.44" />
                <stop offset="1" stopColor="#fff" stopOpacity="0.14" />
              </linearGradient>
              <pattern id={pKnurl} width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <path d="M0 0V2.2M0 0H2.2" stroke="rgb(0 0 0 / 0.42)" strokeWidth="0.7" />
              </pattern>
            </defs>

            <OlympicBarHardware steelId={gSteelV} knurlId={pKnurl} sleeveRight={sleeveRight} />

            {/* Symmetric competition bumper plates: each pair wrapped in one g[data-plate] */}
            {drawn.map((r, i) => (
              <g key={`${i}-${r.p}`} data-plate={r.p}>
                {renderPlate(r.leftX, r.w, r.h, r.rx, r.fill, r.white)}
                {renderPlate(r.rightX, r.w, r.h, r.rx, r.fill, r.white)}
                {showPerPlateLabels && (
                  <>
                    <text x={r.leftLabelX} y="120" textAnchor="middle" style={labelStyle}>
                      {r.p}
                    </text>
                    <text x={r.rightLabelX} y="120" textAnchor="middle" style={labelStyle}>
                      {r.p}
                    </text>
                  </>
                )}
              </g>
            ))}

            {/* Symmetric outer aluminum lockjaw clamp collars */}
            {n > 0 && (
              <>
                <LockjawCollar x={leftCollarX} w={collarW} h={collarH} latchW={latchW} latchH={latchH} steelId={gSteelV} />
                <LockjawCollar x={rightCollarX} w={collarW} h={collarH} latchW={latchW} latchH={latchH} steelId={gSteelV} />
              </>
            )}
          </svg>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <p className="text-center t-body text-muted" aria-live="polite">
            {shownCaption}
          </p>
          {weight !== null && !result.loadable && onSnapWeight && (
            <div className="flex items-center gap-1.5">
              {result.below !== null && (
                <button
                  type="button"
                  onClick={() => onSnapWeight(result.below!)}
                  className="press lv-key px-3 t-small font-semibold"
                >
                  Use {result.below} {unit}
                </button>
              )}
              {result.above !== null && (
                <button
                  type="button"
                  onClick={() => onSnapWeight(result.above!)}
                  className="press lv-key px-3 t-small font-semibold"
                >
                  Use {result.above} {unit}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }

  // Monochrome studio hardware hero for dumbbell, cable, machine, and bodyweight lifts.
  const equipId = primaryEquipmentId(exercise)
  const useMini = exercise.equipment === 'dumbbell' || exercise.equipment === 'cable'
  const weightLabel =
    weight === null
      ? '—'
      : exercise.loadMode === 'bodyweight_plus_extra' && weight === 0
        ? 'BW'
        : exercise.loadMode === 'bodyweight_plus_extra'
          ? `+${weight}`
          : String(weight)
  const unitLabel =
    weight === null
      ? unit
      : exercise.loadMode === 'bodyweight_plus_extra' && weight === 0
        ? ''
        : exercise.equipment === 'dumbbell' && exercise.loadMode === 'external'
          ? `${unit} ea`
          : exercise.loadMode === 'assisted'
            ? `${unit} assist`
            : unit
  const hardwareNote =
    exercise.equipment === 'dumbbell'
      ? `Per hand · ${gym?.name ?? 'Gym'} dumbbell rack`
      : exercise.loadMode === 'assisted'
        ? 'Counter-weight assistance (lower is harder)'
        : exercise.loadMode === 'bodyweight_plus_extra'
          ? 'Bodyweight + added external load'
          : exercise.equipment === 'cable' || exercise.equipment === 'machine'
            ? 'Selectorized stack load'
            : 'Bodyweight'

  return (
    <div className="rounded-[14px] border border-line bg-surface px-4 py-3.5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {useMini ? (
            <div className="flex h-12 w-20 items-center justify-center">
              <div className="scale-[1.45] origin-center">
                <MiniLoad kind={exercise.equipment === 'dumbbell' ? 'dumbbell' : 'cable'} unit={unit} weight={weight ?? undefined} />
              </div>
            </div>
          ) : equipId ? (
            <EquipmentIcon id={equipId} size={48} />
          ) : null}
          <p className="t-small text-muted">{hardwareNote}</p>
        </div>
        <span className="flex shrink-0 items-baseline gap-1 whitespace-nowrap">
          <span className="t-num-l">{weightLabel}</span>
          {unitLabel && <span className="t-small font-semibold text-muted">{unitLabel}</span>}
        </span>
      </div>
    </div>
  )
}
