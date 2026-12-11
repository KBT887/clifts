// Static preview data for the Today screen until the progression engine lands (Milestone 3).
import type { UnitSystem } from '../db'

export type LoadKind = 'barbell' | 'dumbbell' | 'cable'

export interface SampleLoad {
  weight: number
  /** Plates per side, heaviest first. Barbell only. */
  plates?: number[]
  note: string
}

export interface SampleLift {
  name: string
  scheme: string
  kind: LoadKind
  load: Record<UnitSystem, SampleLoad>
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
    {
      name: 'Barbell Bench Press',
      scheme: '3 × 6–8',
      kind: 'barbell',
      load: {
        lb: { weight: 185, plates: [45, 25], note: 'Hit 8, 8, 8 at 180 last time, so +5 lb' },
        kg: { weight: 85, plates: [25, 5, 2.5], note: 'Hit 8, 8, 8 at 82.5 last time, so +2.5 kg' },
      },
    },
    {
      name: 'Dumbbell Incline Press',
      scheme: '3 × 8–12',
      kind: 'dumbbell',
      load: {
        lb: { weight: 55, note: 'Got 10, 9, 9. Same weight, beat one set by a rep' },
        kg: { weight: 24, note: 'Got 10, 9, 9. Same weight, beat one set by a rep' },
      },
    },
    {
      name: 'Seated Cable Row',
      scheme: '3 × 10–12',
      kind: 'cable',
      load: {
        lb: { weight: 140, note: 'Hit 12, 12, 12, so +5 lb' },
        kg: { weight: 62.5, note: 'Hit 12, 12, 12, so +2.5 kg' },
      },
    },
    {
      name: 'Cable Lateral Raise',
      scheme: '3 × 12–15',
      kind: 'cable',
      load: {
        lb: { weight: 15, note: 'First time at 15. Aim for 12 clean reps' },
        kg: { weight: 7.5, note: 'First time at 7.5. Aim for 12 clean reps' },
      },
    },
    {
      name: 'Rope Triceps Pushdown',
      scheme: '3 × 10–12',
      kind: 'cable',
      load: {
        lb: { weight: 50, note: 'Hold and build: 11, 10, 10 last time' },
        kg: { weight: 22.5, note: 'Hold and build: 11, 10, 10 last time' },
      },
    },
  ] satisfies SampleLift[],
}
