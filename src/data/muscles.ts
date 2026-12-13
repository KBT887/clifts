export const MUSCLES = [
  { id: 'chest', name: 'Chest' },
  { id: 'shoulders', name: 'Shoulders' },
  { id: 'biceps', name: 'Biceps' },
  { id: 'triceps', name: 'Triceps' },
  { id: 'forearms', name: 'Forearms' },
  { id: 'abs', name: 'Abs' },
  { id: 'upper_back', name: 'Upper back' }, // traps, rhomboids and rear-delt rowing work count here
  { id: 'lats', name: 'Lats' },
  { id: 'lower_back', name: 'Lower back' },
  { id: 'glutes', name: 'Glutes' }, // hip abduction counts here
  { id: 'quads', name: 'Quads' },
  { id: 'hamstrings', name: 'Hamstrings' },
  { id: 'adductors', name: 'Adductors' },
  { id: 'calves', name: 'Calves' },
] as const
export type MuscleId = (typeof MUSCLES)[number]['id']

const MUSCLE_NAMES = new Map<MuscleId, string>(MUSCLES.map((m) => [m.id, m.name]))

export function muscleName(id: MuscleId): string {
  return MUSCLE_NAMES.get(id) ?? id
}

/** Human-readable primary and secondary muscle labels for lift rows, previews, and live workout cards. */
export function formatTargetMuscles(
  primary: readonly MuscleId[],
  secondary: readonly MuscleId[] = [],
): { primary: string; secondary: string; summary: string } {
  const p = primary.map(muscleName).join(', ')
  const s = secondary.map(muscleName).join(', ')
  return {
    primary: p,
    secondary: s,
    summary: p && s ? `${p} \u00b7 ${s}` : p || s,
  }
}
