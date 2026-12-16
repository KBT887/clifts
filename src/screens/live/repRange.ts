import { formatTargetRange } from '../../lib/timed'

/** Muted rep range under the lift name, e.g. "5–8 reps", "8 reps", "30–45s", "5–9 reps (+1)". */
export function repRangeLabel(slot: { repMin: number; repMax: number; tempRepMaxBonus: number }, timed: boolean): string {
  const max = slot.repMax + slot.tempRepMaxBonus
  const range = formatTargetRange(slot.repMin, max, timed)
  const base = timed ? range : `${range} reps`
  if (slot.tempRepMaxBonus <= 0) return base
  return `${base} (+${slot.tempRepMaxBonus}${timed ? 's' : ''})`
}

/**
 * Title and short step text for the Weight input card. The step text keeps every detail of the old hint
 * ("5 lb" steps, "per hand", "0 = BW", "assistance") so nothing is lost when it moves between the buttons.
 */
export function weightCardText(hint: string | null, unit: string, barbell: boolean): { title: string; step: string } {
  const fallback = `${unit === 'lb' ? 5 : 2.5} ${unit}`
  if (!hint) return { title: barbell ? `Total ${unit}` : `Weight ${unit}`, step: fallback }
  const steps = /^\S+, (\S+ \S+) steps$/.exec(hint)
  if (steps) return { title: barbell ? `Total ${unit}` : `Weight ${unit}`, step: steps[1] }
  const rest = hint.startsWith(unit) ? hint.slice(unit.length).replace(/^,?\s*/, '') : hint
  return { title: `Weight ${unit}`, step: rest || fallback }
}
