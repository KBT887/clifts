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

function summarizePlates(plates: readonly number[]): string {
  if (plates.length === 0) return ''
  // Compact summary when a very heavy bar carries 7+ plates per side, exact list otherwise.
  if (plates.length <= 6) return plates.join(', ')
  const counts: [number, number][] = []
  for (const p of plates) {
    const last = counts[counts.length - 1]
    if (last && last[0] === p) last[1] += 1
    else counts.push([p, 1])
  }
  return counts.map(([w, c]) => (c > 1 ? `${c}×${w}` : String(w))).join(' + ')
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

    return (
      <div className="mt-2">
        <div
          className="rounded-xl border border-line bg-surface px-2.5 pt-2 pb-2"
          role="img"
          aria-label={weight !== null ? `Plate stack for ${weight} ${unit}: ${caption}` : 'Empty barbell'}
        >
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

            {/* Total weight readout */}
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
          </svg>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="t-small text-muted" aria-live="polite">
            {caption}
          </p>
          {weight !== null && !result.loadable && onSnapWeight && (
            <div className="flex items-center gap-1.5">
              {result.below !== null && (
                <button
                  type="button"
                  onClick={() => onSnapWeight(result.below!)}
                  className="press hover-surface min-h-12 rounded-xl border border-line-strong bg-surface px-3 t-small font-semibold"
                >
                  Use {result.below} {unit}
                </button>
              )}
              {result.above !== null && (
                <button
                  type="button"
                  onClick={() => onSnapWeight(result.above!)}
                  className="press hover-surface min-h-12 rounded-xl border border-line-strong bg-surface px-3 t-small font-semibold"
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
    <div className="mt-2 rounded-xl border border-line bg-surface px-4 py-3.5">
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
