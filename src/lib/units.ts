export type Unit = 'lb' | 'kg'

export interface StoredWeight {
  weightKg: number
  displayWeight: number
  loggedUnit: Unit
}

export const LB_PER_KG = 2.20462262185

const round = (n: number, step: number) => Math.round(n / step) * step

/** Canonical kg value, 4 decimals. */
export function toKg(value: number, unit: Unit): number {
  return Number((unit === 'kg' ? value : value / LB_PER_KG).toFixed(4))
}

/** Build the stored triple from what the user typed. displayWeight is kept verbatim. */
export function makeStoredWeight(displayWeight: number, loggedUnit: Unit): StoredWeight {
  return { weightKg: toKg(displayWeight, loggedUnit), displayWeight, loggedUnit }
}

/**
 * Weight to show in `unit`. Same unit as logged: the exact displayWeight, so 135 lb
 * can never turn into 134.9 lb. Other unit: converted from kg (never from an earlier
 * rounded display) and rounded to what a gym can load: lb to 0.5 (smallest common
 * microplate pair is 2.5 lb per side, so 0.5 loses nothing real), kg to 0.25
 * (finer than the 1.25 kg plate, so no visible error, yet clean numbers).
 */
export function displayWeightIn(w: StoredWeight, unit: Unit): number {
  if (w.loggedUnit === unit) return w.displayWeight
  return unit === 'lb' ? round(w.weightKg * LB_PER_KG, 0.5) : round(w.weightKg, 0.25)
}

export function formatWeight(w: StoredWeight, unit: Unit): string {
  return `${displayWeightIn(w, unit)} ${unit}`
}
