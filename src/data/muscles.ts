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
