// First-visit sample day (no plan yet). Weights are never stored here: they come from progression or the light start.

export type LoadKind = 'barbell' | 'dumbbell' | 'cable'

/** One first-visit sample lift: display name and scheme, plus the slot the sample session builds from it. */
export interface SampleLift {
  name: string
  scheme: string
  exerciseId: string
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
}

export const SAMPLE_TODAY = {
  gym: 'Commercial Gym',
  title: 'Upper A',
  subtitle: 'Week 3 of 4-day Upper/Lower',
  facts: ['45 min', '5 lifts', 'Hypertrophy'],
  volume: [
    { muscle: 'Chest', done: 6, target: 12 },
    { muscle: 'Shoulders', done: 4, target: 10 },
    { muscle: 'Triceps', done: 3, target: 8 },
    { muscle: 'Upper back', done: 9, target: 12 },
  ],
  lifts: [
    { name: 'Barbell Bench Press', scheme: '3 × 6–8', exerciseId: 'barbell_bench_press', targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120 },
    { name: 'Dumbbell Incline Press', scheme: '3 × 8–12', exerciseId: 'dumbbell_incline_bench_press', targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120 },
    { name: 'Seated Cable Row', scheme: '3 × 10–12', exerciseId: 'cable_seated_row', targetSets: 3, repMin: 10, repMax: 12, restSeconds: 120 },
    { name: 'Cable Lateral Raise', scheme: '3 × 12–15', exerciseId: 'cable_lateral_raise', targetSets: 3, repMin: 12, repMax: 15, restSeconds: 75 },
    { name: 'Rope Triceps Pushdown', scheme: '3 × 10–12', exerciseId: 'cable_triceps_pushdown', targetSets: 3, repMin: 10, repMax: 12, restSeconds: 90 },
  ] satisfies SampleLift[],
}
