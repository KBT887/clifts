import { canDo, EQUIPMENT, type EquipmentId } from '../../data/equipment'
import { MUSCLES, type MuscleId } from '../../data/muscles'
import type { EquipmentKind, Exercise } from '../../db'

const MUSCLE_NAMES = new Map<MuscleId, string>(MUSCLES.map((m) => [m.id, m.name]))
const EQUIPMENT_NAMES = new Map<EquipmentId, string>(EQUIPMENT.map((e) => [e.id, e.name]))

const KIND_LABELS: Record<EquipmentKind, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  cable: 'Cable',
  machine: 'Machine',
  bodyweight: 'Bodyweight',
}

export function muscleName(id: MuscleId): string {
  return MUSCLE_NAMES.get(id) ?? id
}

export function equipmentName(id: EquipmentId): string {
  return EQUIPMENT_NAMES.get(id) ?? id
}

export function equipmentKindLabel(kind: EquipmentKind): string {
  return KIND_LABELS[kind]
}

export function formatGuidance(lift: Pick<Exercise, 'defaultRepRange' | 'defaultRestSeconds' | 'trackingMode'>): string {
  const unit = lift.trackingMode === 'seconds' ? 's' : 'reps'
  return `${lift.defaultRepRange.min} to ${lift.defaultRepRange.max} ${unit}, ${lift.defaultRestSeconds} s rest`
}

export function liftCountLabel(count: number): string {
  return count === 1 ? '1 lift' : `${count} lifts`
}

function inlineEquipmentName(name: string): string {
  // Keep acronyms and proper nouns ("EZ curl bar", "Smith machine") capitalised mid-sentence.
  if (/^(EZ|Smith)\b/.test(name)) return name
  return name.length > 0 ? name[0].toLowerCase() + name.slice(1) : name
}

export function missingEquipmentLabel(
  lift: Pick<Exercise, 'requiredEquipment'>,
  available: ReadonlySet<string> | null,
): string | null {
  if (!available) return null
  const missing = lift.requiredEquipment.filter((id) => !available.has(id))
  if (missing.length === 0) return null
  return `Needs ${missing.map((id) => inlineEquipmentName(equipmentName(id))).join(', ')}`
}

export function matchesSearch(lift: Pick<Exercise, 'name' | 'aliases'>, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (lift.name.toLowerCase().includes(q)) return true
  return lift.aliases.some((alias) => alias.toLowerCase().includes(q))
}

export interface LiftFilterOptions {
  query: string
  muscles: readonly MuscleId[]
  onlyGym: boolean
  available: ReadonlySet<string> | null
}

export function filterLifts(lifts: readonly Exercise[], opts: LiftFilterOptions): Exercise[] {
  return lifts.filter((lift) => {
    if (!matchesSearch(lift, opts.query)) return false
    if (opts.muscles.length > 0 && !lift.primaryMuscles.some((m) => opts.muscles.includes(m))) return false
    if (opts.onlyGym && opts.available && !canDo(lift, opts.available)) return false
    return true
  })
}
