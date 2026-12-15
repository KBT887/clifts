import { useId, type ReactNode } from 'react'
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
const BASE_W = [24, 22, 19, 16, 12, 9.5, 7.5]
const BASE_H = [102, 102, 102, 102, 102, 64, 50]
const BAR_KNURL = [4, 7.5, 11, 14.5, 18, 21.5, 25, 28.5, 32]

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

/**
 * Empty Olympic bar, seen whole as it sits in a rack: 50 mm sleeves with end caps, collar flanges, a 28 mm shaft with
 * crosshatch grip knurling, a smooth centre with a short centre knurl, and the two grip ring marks.
 * Proportions follow a 2.2 m bar (sleeves about 19% of the length each); thickness is exaggerated so it reads at 390 px.
 */
function EmptyBar({ uid, readout }: { uid: string; readout: ReactNode }) {
  const steel = `${uid}-ev`
  const knurl = `${uid}-kn`
  const cy = 82
  const c = 170 // shaft centre
  const steelRect = (x: number, w: number, h: number, rx: number) => (
    <rect x={x} y={cy - h / 2} width={w} height={h} rx={rx} fill={`url(#${steel})`} stroke="var(--hw-groove)" strokeWidth="0.85" />
  )
  const knurlRect = (x1: number, x2: number) => <rect x={x1} y={cy - 4} width={x2 - x1} height="8" fill={`url(#${knurl})`} />
  const ring = (x: number) => <rect x={x - 1.2} y={cy - 4} width="2.4" height="8" fill={`url(#${steel})`} />
  return (
    <svg viewBox="0 0 340 120" className="block h-auto w-full" aria-hidden="true">
      <defs>
        <linearGradient id={steel} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--hw-steel-mid)" />
          <stop offset="0.26" stopColor="var(--hw-steel-hi)" />
          <stop offset="0.54" stopColor="var(--hw-steel-mid)" />
          <stop offset="0.84" stopColor="var(--hw-steel-lo)" />
          <stop offset="1" stopColor="var(--hw-steel-rim)" />
        </linearGradient>
        <pattern id={knurl} width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V2.2M0 0H2.2" stroke="rgb(0 0 0 / 0.42)" strokeWidth="0.7" />
        </pattern>
      </defs>

      {/* Soft contact shadow under the bar */}
      <ellipse cx={c} cy={cy + 21} rx="158" ry="2.6" fill="rgb(0 0 0 / 0.16)" />

      {/* Shaft: smooth steel, then knurl zones, then the smooth ring marks cut back in */}
      {steelRect(70, 200, 9, 2)}
      {knurlRect(84, c - 29)}
      {knurlRect(c - 8, c + 8)}
      {knurlRect(c + 29, 256)}
      {ring(c - 58)}
      {ring(c + 58)}
      <line x1="71" y1={cy - 2.6} x2="269" y2={cy - 2.6} stroke="var(--hw-edge)" strokeWidth="0.8" strokeLinecap="round" opacity="0.7" />

      {/* Loading sleeves with machined grooves */}
      {steelRect(7, 58, 17, 3.2)}
      {steelRect(275, 58, 17, 3.2)}
      {[16, 58, 282, 324].map((x) => (
        <line key={x} x1={x} y1={cy - 7.5} x2={x} y2={cy + 7.5} stroke="rgb(0 0 0 / 0.28)" strokeWidth="0.9" />
      ))}
      <line x1="9" y1={cy - 5.6} x2="63" y2={cy - 5.6} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />
      <line x1="277" y1={cy - 5.6} x2="331" y2={cy - 5.6} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />

      {/* End caps */}
      <rect x="3.5" y={cy - 6.5} width="5" height="13" rx="2" fill="var(--hw-steel-lo)" stroke="var(--hw-groove)" strokeWidth="0.8" />
      <rect x="331.5" y={cy - 6.5} width="5" height="13" rx="2" fill="var(--hw-steel-lo)" stroke="var(--hw-groove)" strokeWidth="0.8" />

      {/* Collar flanges (the sleeve stops) */}
      {steelRect(64, 7, 28, 2.2)}
      {steelRect(269, 7, 28, 2.2)}
      <line x1="66" y1={cy - 12} x2="69" y2={cy - 12} stroke="var(--hw-edge)" strokeWidth="1" strokeLinecap="round" />
      <line x1="271" y1={cy - 12} x2="274" y2={cy - 12} stroke="var(--hw-edge)" strokeWidth="1" strokeLinecap="round" />

      {readout}
    </svg>
  )
}

/**
 * Direction E Live Set hero: studio-lit LoadedBarbell (which doubles as the live plate calculator)
 * for barbell lifts, and matching monochrome studio hardware display for dumbbell, cable, machine & BW lifts.
 */
export function LoadedBarbell({ exercise, weight, unit, gym, onSnapWeight }: LoadedBarbellProps) {
  const uid = useId()
  const gSteelV = `${uid}-sv`
  const gShade = `${uid}-sd`

  if (exercise.equipment === 'barbell' && exercise.loadMode === 'external') {
    const { bar: barWeight, plates: inv } = gym ? barAndPlates(gym, unit) : { bar: DEFAULT_BAR[unit], plates: DEFAULT_PLATES[unit] }
    const effectiveTotal = weight !== null && Number.isFinite(weight) ? weight : barWeight
    const result = loadBar(effectiveTotal, barWeight, inv)
    const perSide = result.loadable ? result.perSide : []

    const startX = 48.5
    const maxStackW = 258
    const rawSpecs = perSide.map((p) => {
      const rank = PLATE_RANKS[unit].indexOf(p)
      const idx = rank >= 0 ? rank : 5
      return { p, fill: `var(${FILL[idx]})`, white: idx === 4, w: BASE_W[idx], h: BASE_H[idx] }
    })
    const gap = rawSpecs.length > 7 ? 1.2 : 2
    const rawTotal = rawSpecs.reduce((s, sp) => s + sp.w, 0) + Math.max(0, rawSpecs.length - 1) * gap
    const scale = rawTotal > maxStackW ? maxStackW / rawTotal : 1

    const drawn: { p: number; fill: string; white: boolean; w: number; h: number; x: number; lx: number }[] = []
    let cursorX = startX
    let lastLabelX = -99
    for (const sp of rawSpecs) {
      const w = Math.max(6, Math.round(sp.w * scale * 10) / 10)
      const px = cursorX
      cursorX += w + gap
      const lx = Math.max(px + w / 2, lastLabelX + 28)
      lastLabelX = lx
      drawn.push({ ...sp, x: px, w, lx })
    }
    const collarX = Math.min(cursorX + 1.5, 318)
    // Keep the top-right weight readout completely clear when 7+ plates reach the right half of the sleeve.
    const heavyStack = drawn.length > 0 && collarX + 11 > 215
    const cy = heavyStack ? 96 : 62
    const viewH = heavyStack ? 162 : 144
    const showPerPlateLabels = !heavyStack && drawn.length > 0 && drawn.length <= 8 && lastLabelX <= 332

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

    const readout = (
      <text
        x="335"
        y="34"
        textAnchor="end"
        style={{ fill: 'var(--text-ink)', font: '800 36px "Archivo Variable", system-ui, sans-serif', fontStretch: '125%', letterSpacing: '-0.8px' }}
      >
        {weight !== null ? weight : '—'}
        <tspan dx="4" style={{ fontSize: '15px', fontWeight: 600, fill: 'var(--text-muted)', letterSpacing: 0 }}>
          {unit}
        </tspan>
      </text>
    )

    return (
      <div>
        <div
          className="px-1"
          role="img"
          aria-label={weight !== null ? `Plate stack for ${weight} ${unit}: ${caption}` : 'Empty barbell'}
        >
          {drawn.length === 0 ? (
            <EmptyBar uid={uid} readout={readout} />
          ) : (
          <svg viewBox={`0 0 340 ${viewH}`} className="block h-auto w-full" aria-hidden="true">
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
                <stop offset="0.2" stopColor="#fff" stopOpacity="0.08" />
                <stop offset="0.5" stopColor="#000" stopOpacity="0" />
                <stop offset="0.78" stopColor="#000" stopOpacity="0.18" />
                <stop offset="0.94" stopColor="#000" stopOpacity="0.44" />
                <stop offset="1" stopColor="#fff" stopOpacity="0.12" />
              </linearGradient>
            </defs>

            {/* 28 mm knurled Olympic shaft */}
            <rect x="0.5" y={cy - 5.5} width="37" height="11" rx="2.2" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.9" />
            <g stroke="rgb(0 0 0 / 0.34)" strokeWidth="1.1">
              {BAR_KNURL.map((kx) => (
                <line key={kx} x1={kx} y1={cy - 4.6} x2={kx} y2={cy + 4.6} />
              ))}
            </g>

            {/* 50 mm brushed-chrome loading sleeve */}
            <rect x="46" y={cy - 8.5} width="290" height="17" rx="3.8" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.9" />
            <line x1="48" y1={cy - 6.5} x2="333" y2={cy - 6.5} stroke="var(--hw-edge)" strokeWidth="1.2" strokeLinecap="round" />

            {/* Machined sleeve stop flange */}
            <rect x="36.5" y={cy - 18.5} width="10.5" height="37" rx="2.6" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.9" />
            <line x1="38.5" y1={cy - 16.5} x2="45" y2={cy - 16.5} stroke="var(--hw-edge)" strokeWidth="1.1" strokeLinecap="round" />

            {/* Competition bumper plates */}
            {drawn.map((r, i) => (
              <g key={`${i}-${r.p}`} data-plate={r.p}>
                <rect
                  x={r.x}
                  y={cy - r.h / 2}
                  width={r.w}
                  height={r.h}
                  rx="3.2"
                  fill={r.fill}
                  stroke={r.white ? 'var(--plate-white-edge)' : 'rgb(0 0 0 / 0.38)'}
                  strokeWidth={r.white ? 1.2 : 0.9}
                />
                <rect x={r.x} y={cy - r.h / 2} width={r.w} height={r.h} rx="3.2" fill={`url(#${gShade})`} />
                <line
                  x1={r.x + 2.2}
                  y1={cy - r.h / 2 + 5}
                  x2={r.x + 2.2}
                  y2={cy + r.h / 2 - 5}
                  stroke="rgb(255 255 255 / 0.18)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                {showPerPlateLabels && (
                  <text
                    x={r.lx}
                    y="137"
                    textAnchor="middle"
                    style={{ fill: 'var(--text-ink)', font: '800 12.5px "Archivo Variable", system-ui, sans-serif', fontStretch: '125%' }}
                  >
                    {r.p}
                  </text>
                )}
              </g>
            ))}

            {/* Aluminum lockjaw clamp collar */}
            <rect x={collarX + 2.4} y={cy - 22.5} width="6.2" height="6.2" rx="1.6" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.85" />
            <rect x={collarX} y={cy - 17.5} width="11" height="35" rx="2.6" fill={`url(#${gSteelV})`} stroke="var(--hw-groove)" strokeWidth="0.95" />
            <line x1={collarX + 5.5} y1={cy - 15.5} x2={collarX + 5.5} y2={cy + 15.5} stroke="rgb(0 0 0 / 0.34)" strokeWidth="1.1" />

            {readout}
          </svg>
          )}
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
