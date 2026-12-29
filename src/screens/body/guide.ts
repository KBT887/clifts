import type { CustomLiftInput, Exercise } from '../../db'
import type { MuscleId } from '../../data/muscles'

// The array index is the region byte in body.bin. Zero is unselectable skin.
export const regions: readonly [string, string, MuscleId?][] = [
  ['', ''], ['chest', 'Chest', 'chest'], ['shoulders', 'Shoulders', 'shoulders'],
  ['biceps', 'Biceps', 'biceps'], ['triceps', 'Triceps', 'triceps'], ['forearms', 'Forearms', 'forearms'],
  ['traps', 'Traps', 'upper_back'], ['lats', 'Lats', 'lats'], ['middle back', 'Middle back', 'upper_back'],
  ['lower back', 'Lower back', 'lower_back'], ['abdominals', 'Abs', 'abs'], ['glutes', 'Glutes', 'glutes'],
  ['abductors', 'Outer hips', 'glutes'], ['quadriceps', 'Quads', 'quads'], ['adductors', 'Inner thighs', 'adductors'],
  ['hamstrings', 'Hamstrings', 'hamstrings'], ['calves', 'Calves', 'calves'], ['neck', 'Neck'],
]

export interface Move {
  n: string
  m: string
  e: string
  k: string
  c: boolean
  t: string[]
}

const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '')
export function matchLift(move: Move, lifts: Exercise[]) {
  const name = key(move.n)
  return lifts.find(lift => [lift.name, ...lift.aliases].some(alias => key(alias) === name))
}

export function draftLift(move: Move): Partial<CustomLiftInput> {
  const muscle = regions.find(([name]) => name === move.m)?.[2]
  const equipment = move.e === 'body only' ? 'bodyweight' : move.e === 'e-z curl bar' ? 'barbell' : move.e
  const supported = equipment === 'bodyweight' || equipment === 'barbell' || equipment === 'machine' ||
    equipment === 'cable' || equipment === 'dumbbell'
  return {
    name: move.n,
    primaryMuscles: muscle ? [muscle] : [],
    equipment: supported ? equipment : undefined,
    requiredEquipment: move.e === 'e-z curl bar' ? ['ez_bar'] : equipment === 'dumbbell' ? ['dumbbells']
      : equipment === 'barbell' ? ['barbell'] : equipment === 'cable' ? ['cable_station'] : [],
    loadMode: equipment === 'bodyweight' ? 'bodyweight_plus_extra' : 'external',
    progressionCategory: !move.c ? 'isolation' : muscle && ['glutes', 'quads', 'adductors', 'hamstrings', 'calves'].includes(muscle)
      ? 'lower_compound' : 'upper_compound',
    trackingMode: move.k === 'stretching' ? 'seconds' : 'reps',
  }
}
