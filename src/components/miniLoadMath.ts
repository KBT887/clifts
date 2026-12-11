import type { UnitSystem } from '../db'

export interface DumbbellDims {
  headW: number
  headH: number
  capW: number
  bev: number
}

/** Subtle physical head proportions for a dumbbell glyph based on weight per hand (neutral medium when unset). */
export function dumbbellSize(weight: number | undefined, unit: UnitSystem): DumbbellDims {
  if (weight === undefined || weight <= 0) return { headW: 10.2, headH: 23, capW: 1.8, bev: 2.2 }
  const lb = unit === 'kg' ? weight * 2.20462 : weight
  if (lb <= 25) return { headW: 8.6, headH: 19, capW: 1.6, bev: 1.9 }
  if (lb <= 65) return { headW: 10.2, headH: 23, capW: 1.8, bev: 2.2 }
  return { headW: 11.6, headH: 26, capW: 2, bev: 2.4 }
}

/** Which of the 5 visible cable stack plates holds the selector pin (1 = top/lightest .. 5 = bottom/heaviest), or undefined when unset. */
export function cablePinPlate(weight: number | undefined, unit: UnitSystem): number | undefined {
  if (weight === undefined || weight <= 0) return undefined
  const lb = unit === 'kg' ? weight * 2.20462 : weight
  if (lb <= 25) return 1
  if (lb <= 60) return 2
  if (lb <= 95) return 3
  if (lb <= 130) return 4
  return 5
}

export interface BumperPlateSpec {
  fillVar: string
  white: boolean
  radius: number
  hubRadius: number
}

const BUMPER_RANKS: Record<UnitSystem, readonly number[]> = {
  lb: [55, 45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
}

const BUMPER_SPECS: readonly BumperPlateSpec[] = [
  { fillVar: '--plate-red', white: false, radius: 10.6, hubRadius: 3.7 },
  { fillVar: '--plate-blue', white: false, radius: 10.6, hubRadius: 3.7 },
  { fillVar: '--plate-yellow', white: false, radius: 10.2, hubRadius: 3.6 },
  { fillVar: '--plate-green', white: false, radius: 10.0, hubRadius: 3.6 },
  { fillVar: '--plate-white', white: true, radius: 9.4, hubRadius: 3.5 },
  { fillVar: '--plate-change', white: false, radius: 8.1, hubRadius: 3.3 },
  { fillVar: '--plate-change', white: false, radius: 7.0, hubRadius: 3.1 },
]

/** Competition bumper-plate colour token and disc proportions for a weight plate size (strictly Direction E). */
export function bumperPlateSpec(weight: number, unit: UnitSystem): BumperPlateSpec {
  const rank = BUMPER_RANKS[unit].indexOf(weight)
  if (rank >= 0) return BUMPER_SPECS[rank]
  return { fillVar: '--plate-change', white: false, radius: 7.4, hubRadius: 3.1 }
}
