export type RepsLeft = 0 | 1 | 2 | 3

export interface EffortOption {
  readonly value: RepsLeft
  readonly label: string
  readonly long: string
}

export const EFFORT_OPTIONS: readonly EffortOption[] = [
  { value: 0, label: '0', long: '0 left' },
  { value: 1, label: '1', long: '1 left' },
  { value: 2, label: '2', long: '2 left' },
  { value: 3, label: '3+', long: '3+ left' },
] as const

/** Validates an integer effort rating in 0..10 (clamping 4..10 to 3 = "3+"). Invalid values return null. */
export function cleanRepsLeft(raw: unknown): RepsLeft | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 10) return null
  return (raw >= 3 ? 3 : raw) as RepsLeft
}

/** Converts an imported numeric 5..10 rating column to plain RepsLeft (0..3). Out-of-range or blank returns null. */
export function rpeToRepsLeft(raw: unknown): RepsLeft | null {
  let n: number
  if (typeof raw === 'number') {
    n = raw
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    n = Number(trimmed.replace(',', '.'))
  } else {
    return null
  }
  if (!Number.isFinite(n) || n < 5 || n > 10) return null
  if (n >= 9.5) return 0
  if (n >= 8.5) return 1
  if (n >= 7.5) return 2
  return 3
}

/** Formats a stored effort value as a plain badge label ("0 left", "1 left", "2 left", "3+ left"), or null if unrated/invalid. */
export function formatRepsLeft(value: number | null | undefined): string | null {
  if (value === 0 || value === 1 || value === 2 || value === 3) {
    return EFFORT_OPTIONS[value].long
  }
  return null
}
