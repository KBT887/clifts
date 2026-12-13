export type HeightUnit = 'ft_in' | 'cm'

export const MIN_HEIGHT_CM = 100
export const MAX_HEIGHT_CM = 250

const CM_PER_IN = 2.54
const MIN_FT = 3
const MAX_FT = 8
const MAX_IN = 11

export interface FeetInches {
  feet: number
  inches: number
}

export type HeightInput =
  | { unit: 'cm'; cm: string }
  | { unit: 'ft_in'; feet: string; inches: string }

export type ParseHeightResult =
  | { empty: true; cm: null }
  | { empty: false; cm: number }
  | { error: string }

/** Default height unit derived from lifting weight unit when no explicit height unit is saved. */
export function defaultHeightUnit(unitSystem: 'lb' | 'kg'): HeightUnit {
  return unitSystem === 'lb' ? 'ft_in' : 'cm'
}

/** Convert canonical centimetres to nearest whole feet and inches (0..11). */
export function cmToFeetInches(cm: number): FeetInches {
  const totalInches = Math.round(cm / CM_PER_IN)
  return {
    feet: Math.floor(totalInches / 12),
    inches: totalInches % 12,
  }
}

/** Convert feet and inches to canonical centimetres rounded to 0.1 cm. */
export function feetInchesToCm(feet: number, inches: number): number {
  return Number(((feet * 12 + inches) * CM_PER_IN).toFixed(1))
}

/** Format canonical centimetres in the requested height unit. */
export function formatHeight(cm: number, unit: HeightUnit): string {
  if (unit === 'cm') return `${Number(cm.toFixed(1))} cm`
  const { feet, inches } = cmToFeetInches(cm)
  return `${feet} ft ${inches} in`
}

/** Sanitize stored or imported height in cm; returns null when missing or out of canonical range. */
export function cleanHeightCm(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  if (raw < MIN_HEIGHT_CM || raw > MAX_HEIGHT_CM) return null
  return Number(raw.toFixed(1))
}

/** Sanitize stored or imported height unit preference. */
export function cleanHeightUnit(raw: unknown): HeightUnit | undefined {
  return raw === 'ft_in' || raw === 'cm' ? raw : undefined
}

/** Parse optional height input in cm or ft/in. Blank input returns `{ empty: true, cm: null }`. */
export function parseHeightCm(input: HeightInput): ParseHeightResult {
  if (input.unit === 'cm') {
    const s = input.cm.trim().replace(',', '.')
    if (s === '') return { empty: true, cm: null }
    if (!/^\d+(\.\d+)?$/.test(s)) {
      return { error: `Enter a height between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.` }
    }
    const v = Number(s)
    if (!Number.isFinite(v) || v < MIN_HEIGHT_CM || v > MAX_HEIGHT_CM) {
      return { error: `Enter a height between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.` }
    }
    return { empty: false, cm: Number(v.toFixed(1)) }
  }

  const ftStr = input.feet.trim()
  const inStr = input.inches.trim().replace(',', '.')
  if (ftStr === '' && inStr === '') return { empty: true, cm: null }
  if (ftStr === '' || !/^\d+$/.test(ftStr)) {
    return { error: `Enter feet (${MIN_FT}\u2013${MAX_FT}) and inches (0\u2013${MAX_IN}).` }
  }
  const feet = Number(ftStr)
  if (feet < MIN_FT || feet > MAX_FT) {
    return { error: `Enter feet between ${MIN_FT} and ${MAX_FT}.` }
  }
  if (inStr !== '' && !/^\d+(\.\d+)?$/.test(inStr)) {
    return { error: `Enter inches between 0 and ${MAX_IN}.` }
  }
  const inches = inStr === '' ? 0 : Number(inStr)
  if (!Number.isFinite(inches) || inches < 0 || inches > MAX_IN) {
    return { error: `Enter inches between 0 and ${MAX_IN}.` }
  }
  const cm = feetInchesToCm(feet, inches)
  if (cm < MIN_HEIGHT_CM || cm > MAX_HEIGHT_CM) {
    return { error: 'Enter a height between 3 ft 4 in and 8 ft 2 in.' }
  }
  return { empty: false, cm }
}
