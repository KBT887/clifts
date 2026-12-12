import type { DraftSet, Exercise } from '../db/schema'
import { formatSeconds, isTimedLift } from './timed'
import type { Unit } from './units'

/** Elapsed session time as m:ss, or h:mm:ss from one hour. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const ss = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Spoken form: whole minutes only, so it stays true between ticks. */
export const elapsedLabel = (ms: number): string => {
  const mins = Math.floor(Math.max(0, ms) / 60_000)
  return `Elapsed ${mins} ${mins === 1 ? 'minute' : 'minutes'}`
}

type NextLift = Pick<Exercise, 'name' | 'equipment' | 'loadMode' | 'trackingMode'>

/** Weight as the set rows show it (BW, BW + 10 lb, 40 lb ea, 30 lb assist). */
function weightText(weight: number | null, unit: Unit, lift: NextLift | undefined): string {
  if (weight === null) return ''
  if (lift?.loadMode === 'bodyweight_plus_extra') return weight === 0 ? 'BW' : `BW + ${weight} ${unit}`
  if (lift?.loadMode === 'assisted') return `${weight} ${unit} assist`
  return `${weight} ${unit}${lift?.equipment === 'dumbbell' && lift.loadMode === 'external' ? ' ea' : ''}`
}

export interface NextUpOptions {
  activeSlotIndex?: number
  labelOf?: (slotIndex: number) => string | null
}

/**
 * The line shown while resting: the next pending set after the one just logged (`fromSlot`).
 * Same lift: "Next: Set 3 · 185 lb x 6". Another lift: "Next: Lift name, set 1".
 * Paired superset partner: "Up next: A1 Lift name, set 2". Nothing pending: null.
 */
export function nextUp(
  draftSets: readonly DraftSet[],
  fromSlot: number | null,
  unit: Unit,
  liftOf: (exerciseId: string) => NextLift | undefined,
  opts?: NextUpOptions,
): string | null {
  const pending = draftSets.filter((s) => !s.completed)
  const slots = [...new Set(pending.map((s) => s.slotIndex))].sort((a, b) => a - b)
  // Follow activeSlotIndex when it still has pending sets (e.g. superset resting after A2 with A1 cued next);
  // otherwise stay on the current lift while it has sets left, or advance to the next pending lift.
  const slot =
    opts?.activeSlotIndex !== undefined && slots.includes(opts.activeSlotIndex)
      ? opts.activeSlotIndex
      : fromSlot !== null && slots.includes(fromSlot)
        ? fromSlot
        : (slots.find((i) => fromSlot === null || i > fromSlot) ?? slots[0])
  if (slot === undefined) return null
  const next = pending.filter((s) => s.slotIndex === slot).sort((a, b) => a.setOrder - b.setOrder)[0]
  const lift = liftOf(next.exerciseId)
  const inSlot = draftSets.filter((s) => s.slotIndex === slot).sort((a, b) => a.setOrder - b.setOrder)
  const label = next.setType === 'warmup' ? 'warm-up' : `set ${inSlot.filter((s) => s.setType !== 'warmup').findIndex((s) => s.id === next.id) + 1}`
  if (slot !== fromSlot) {
    const ssLabel = opts?.labelOf?.(slot)
    if (ssLabel) return `Up next: ${ssLabel} ${lift?.name ?? 'Next lift'}, ${label}`
    return `Next: ${lift?.name ?? 'Next lift'}, ${label}`
  }
  const load = weightText(next.weight, unit, lift)
  const text = `${label[0].toUpperCase()}${label.slice(1)}`
  if (isTimedLift(lift)) {
    return `Next: ${text} · ${load ? `${load} × ${formatSeconds(next.reps)}` : formatSeconds(next.reps)}`
  }
  return `Next: ${text} · ${load ? `${load} × ${next.reps}` : `${next.reps} reps`}`
}
