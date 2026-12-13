import { LB_PER_KG, type Unit } from '../../lib/units'

const MARK_STEP = 0.25
const MARK_MAX = 3
// Weight of the next mark is rounded up to what a gym can load: 5 lb or 2.5 kg.
const LOAD_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 }

export interface StrengthRatio {
  /** Best e1RM over body weight, to two decimals. */
  ratio: number
  /** The next 0.25 mark above the ratio and the e1RM that reaches it, in the lift's unit. Null at 3x and beyond. */
  next: { mark: number; weight: number } | null
}

const usable = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** Best e1RM next to body weight. `e1rm` is in `unit`; the body weight may be logged in the other unit. Null when either number is missing. */
export function strengthRatio(a: { e1rm: number | null | undefined; unit: Unit; bodyWeight: number | null | undefined; bodyUnit: Unit }): StrengthRatio | null {
  if (!usable(a.e1rm) || !usable(a.bodyWeight)) return null
  const body = a.bodyUnit === a.unit ? a.bodyWeight : a.unit === 'lb' ? a.bodyWeight * LB_PER_KG : a.bodyWeight / LB_PER_KG
  const ratio = Math.round((a.e1rm / body) * 100) / 100
  const mark = Math.round((Math.floor(ratio / MARK_STEP + 1e-9) + 1) * MARK_STEP * 100) / 100
  if (mark > MARK_MAX) return { ratio, next: null }
  const step = LOAD_STEP[a.unit]
  // The 1e-6 keeps float noise (270.00000000000006) from jumping a whole step.
  return { ratio, next: { mark, weight: Math.ceil(mark * body / step - 1e-6) * step } }
}

/** Whole local days from a YYYY-MM-DD date to `now`. */
export function bodyWeightAgeDays(date: string, now: number): number {
  const [y, m, d] = date.split('-').map(Number)
  const today = new Date(now)
  return Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000)
}
