// Original work written for this app: plans, splits and summaries are not taken from any other app, site or creator.
import { availableEquipment, canDo } from './equipment'
import { LIFTS } from './lifts'
import type { Exercise, PlanDay, RoutineSlot } from '../db/schema'
import { rankSimilar } from '../lib/similarLifts'

export type PlanDaysFilter = 'all' | '2-3' | '4' | '5-6'
export type CatalogFocus = 'balanced' | 'upper' | 'lower' | 'strength'

export interface CatalogSlot {
  exerciseId: string
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
}

export interface CatalogDay {
  name: string
  /** 0 = Monday ... 6 = Sunday */
  scheduleDay: number
  slots: readonly CatalogSlot[]
}

export interface CatalogPlan {
  id: string
  name: string
  daysPerWeek: 2 | 3 | 4 | 5 | 6
  focus: CatalogFocus
  summary: string
  days: readonly CatalogDay[]
}

/** One lift in a catalog plan that the active gym cannot do. `to` is null when the gym has no matching lift. */
export interface CatalogSwap {
  dayName: string
  from: string
  to: string | null
}

export interface AdaptedCatalogPlan {
  plan: CatalogPlan
  days: PlanDay[]
  swaps: CatalogSwap[]
  sessionMinutes: string
}

const slot = (
  exerciseId: string,
  targetSets: number,
  [repMin, repMax]: readonly [number, number],
  restSeconds: number,
): CatalogSlot => ({ exerciseId, targetSets, repMin, repMax, restSeconds })

export const MORE_PLANS: readonly CatalogPlan[] = [
  {
    id: 'full_body_2',
    name: 'Full Body, 2 days',
    daysPerWeek: 2,
    focus: 'balanced',
    summary: 'Two compound-focused sessions that cover every major movement pattern on busy weeks.',
    days: [
      {
        name: 'Full Body A',
        scheduleDay: 0,
        slots: [
          slot('barbell_back_squat', 4, [5, 8], 180),
          slot('barbell_bench_press', 4, [5, 8], 180),
          slot('barbell_bent_over_row', 3, [6, 10], 150),
          slot('dumbbell_romanian_deadlift', 3, [8, 12], 120),
          slot('dumbbell_lateral_raise', 3, [10, 15], 75),
          slot('crunch', 3, [12, 20], 75),
        ],
      },
      {
        name: 'Full Body B',
        scheduleDay: 3,
        slots: [
          slot('barbell_deadlift', 3, [5, 8], 180),
          slot('barbell_overhead_press', 4, [5, 8], 180),
          slot('lat_pulldown', 3, [8, 12], 120),
          slot('dumbbell_bulgarian_split_squat', 3, [8, 12], 120),
          slot('dumbbell_incline_bench_press', 3, [8, 12], 120),
          slot('dumbbell_curl', 2, [8, 12], 90),
        ],
      },
    ],
  },
  {
    id: 'dumbbells_only_3',
    name: 'Dumbbells Only, 3 days',
    daysPerWeek: 3,
    focus: 'balanced',
    summary: 'Three full-body sessions built around dumbbells, a bench, and bodyweight with no machines or barbells.',
    days: [
      {
        name: 'Dumbbell A',
        scheduleDay: 0,
        slots: [
          slot('dumbbell_goblet_squat', 4, [8, 12], 120),
          slot('dumbbell_bench_press', 4, [8, 12], 120),
          slot('dumbbell_one_arm_row', 3, [8, 12], 120),
          slot('dumbbell_romanian_deadlift', 3, [8, 12], 120),
          slot('dumbbell_lateral_raise', 3, [10, 15], 75),
          slot('crunch', 3, [12, 20], 75),
        ],
      },
      {
        name: 'Dumbbell B',
        scheduleDay: 2,
        slots: [
          slot('dumbbell_bulgarian_split_squat', 3, [8, 12], 120),
          slot('dumbbell_shoulder_press', 3, [8, 12], 120),
          slot('dumbbell_chest_supported_row', 3, [8, 12], 120),
          slot('dumbbell_hip_thrust', 3, [8, 12], 120),
          slot('dumbbell_curl', 3, [8, 12], 90),
          slot('dumbbell_overhead_triceps_extension', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Dumbbell C',
        scheduleDay: 4,
        slots: [
          slot('dumbbell_incline_bench_press', 4, [8, 12], 120),
          slot('dumbbell_romanian_deadlift', 3, [8, 12], 120),
          slot('dumbbell_one_arm_row', 3, [8, 12], 120),
          slot('dumbbell_goblet_squat', 3, [8, 12], 120),
          slot('dumbbell_reverse_fly', 3, [10, 15], 75),
          slot('dumbbell_calf_raise', 3, [10, 15], 75),
        ],
      },
    ],
  },
  {
    id: 'strength_focus_3',
    name: 'Strength Focus, 3 days',
    daysPerWeek: 3,
    focus: 'strength',
    summary: 'Three sessions anchored by lower-rep barbell compounds and key support lifts.',
    days: [
      {
        name: 'Squat & Bench',
        scheduleDay: 0,
        slots: [
          slot('barbell_back_squat', 4, [5, 6], 180),
          slot('barbell_bench_press', 4, [5, 6], 180),
          slot('barbell_bent_over_row', 3, [6, 8], 150),
          slot('barbell_romanian_deadlift', 3, [6, 8], 150),
          slot('hanging_leg_raise', 3, [8, 12], 90),
        ],
      },
      {
        name: 'Deadlift & Press',
        scheduleDay: 2,
        slots: [
          slot('barbell_deadlift', 4, [5, 6], 180),
          slot('barbell_overhead_press', 4, [5, 6], 180),
          slot('pull_up', 3, [5, 8], 150),
          slot('barbell_front_squat', 3, [5, 8], 180),
          slot('barbell_close_grip_bench_press', 3, [6, 8], 150),
        ],
      },
      {
        name: 'Full Strength',
        scheduleDay: 4,
        slots: [
          slot('barbell_back_squat', 3, [5, 6], 180),
          slot('barbell_incline_bench_press', 4, [6, 8], 150),
          slot('barbell_underhand_row', 3, [6, 8], 150),
          slot('barbell_hip_thrust', 3, [6, 10], 150),
          slot('barbell_curl', 3, [8, 12], 90),
          slot('barbell_calf_raise', 3, [10, 15], 90),
        ],
      },
    ],
  },
  {
    id: 'ppl_3',
    name: 'Push / Pull / Legs, 3 days',
    daysPerWeek: 3,
    focus: 'balanced',
    summary: 'One dedicated push, pull, and legs day each week for focused work with full recovery between sessions.',
    days: [
      {
        name: 'Push',
        scheduleDay: 0,
        slots: [
          slot('barbell_bench_press', 4, [5, 8], 180),
          slot('barbell_overhead_press', 3, [6, 10], 150),
          slot('dumbbell_incline_bench_press', 3, [8, 12], 120),
          slot('cable_chest_fly', 3, [10, 15], 90),
          slot('dumbbell_lateral_raise', 3, [10, 15], 75),
          slot('cable_triceps_pushdown', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Pull',
        scheduleDay: 2,
        slots: [
          slot('barbell_bent_over_row', 4, [6, 10], 150),
          slot('lat_pulldown', 3, [8, 12], 120),
          slot('cable_seated_row', 3, [8, 12], 120),
          slot('cable_face_pull', 3, [10, 15], 75),
          slot('barbell_curl', 3, [8, 12], 90),
          slot('back_extension', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Legs',
        scheduleDay: 4,
        slots: [
          slot('barbell_back_squat', 4, [5, 8], 180),
          slot('barbell_romanian_deadlift', 3, [6, 10], 150),
          slot('leg_press', 3, [8, 12], 120),
          slot('seated_leg_curl', 3, [10, 15], 90),
          slot('standing_calf_raise', 3, [10, 15], 90),
          slot('cable_crunch', 3, [10, 15], 90),
        ],
      },
    ],
  },
  {
    id: 'upper_lower_4',
    name: 'Upper / Lower, 4 days',
    daysPerWeek: 4,
    focus: 'balanced',
    summary: 'Two upper and two lower sessions balancing primary compounds with steady accessory volume.',
    days: [
      {
        name: 'Upper A',
        scheduleDay: 0,
        slots: [
          slot('barbell_bench_press', 4, [5, 8], 180),
          slot('barbell_bent_over_row', 3, [6, 10], 150),
          slot('dumbbell_shoulder_press', 3, [8, 12], 120),
          slot('lat_pulldown', 3, [8, 12], 120),
          slot('cable_triceps_pushdown', 3, [10, 15], 90),
          slot('dumbbell_curl', 3, [8, 12], 90),
        ],
      },
      {
        name: 'Lower A',
        scheduleDay: 1,
        slots: [
          slot('barbell_back_squat', 4, [5, 8], 180),
          slot('barbell_romanian_deadlift', 3, [6, 10], 150),
          slot('leg_extension', 3, [10, 15], 90),
          slot('seated_leg_curl', 3, [10, 15], 90),
          slot('standing_calf_raise', 3, [10, 15], 90),
          slot('cable_crunch', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Upper B',
        scheduleDay: 3,
        slots: [
          slot('barbell_overhead_press', 3, [5, 8], 180),
          slot('pull_up', 3, [5, 8], 150),
          slot('dumbbell_incline_bench_press', 3, [8, 12], 120),
          slot('cable_seated_row', 3, [8, 12], 120),
          slot('cable_lateral_raise', 3, [10, 15], 75),
          slot('cable_face_pull', 3, [10, 15], 75),
        ],
      },
      {
        name: 'Lower B',
        scheduleDay: 4,
        slots: [
          slot('barbell_deadlift', 3, [5, 8], 180),
          slot('leg_press', 4, [8, 12], 120),
          slot('barbell_hip_thrust', 3, [6, 10], 150),
          slot('dumbbell_bulgarian_split_squat', 3, [8, 12], 120),
          slot('standing_calf_raise', 3, [10, 15], 90),
          slot('hanging_leg_raise', 3, [8, 12], 90),
        ],
      },
    ],
  },
  {
    id: 'push_pull_4',
    name: 'Push / Pull, 4 days',
    daysPerWeek: 4,
    focus: 'balanced',
    summary: 'Four alternating push and pull days pairing squats with pressing and hinges with pulling.',
    days: [
      {
        name: 'Push A',
        scheduleDay: 0,
        slots: [
          slot('barbell_back_squat', 4, [5, 8], 180),
          slot('barbell_bench_press', 4, [5, 8], 180),
          slot('dumbbell_shoulder_press', 3, [8, 12], 120),
          slot('leg_extension', 3, [10, 15], 90),
          slot('cable_triceps_pushdown', 3, [10, 15], 90),
          slot('standing_calf_raise', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Pull A',
        scheduleDay: 1,
        slots: [
          slot('barbell_deadlift', 3, [5, 8], 180),
          slot('pull_up', 3, [5, 8], 150),
          slot('cable_seated_row', 3, [8, 12], 120),
          slot('seated_leg_curl', 3, [10, 15], 90),
          slot('barbell_curl', 3, [8, 12], 90),
          slot('cable_crunch', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Push B',
        scheduleDay: 3,
        slots: [
          slot('leg_press', 4, [8, 12], 120),
          slot('dumbbell_incline_bench_press', 4, [8, 12], 120),
          slot('barbell_overhead_press', 3, [5, 8], 180),
          slot('pec_deck_fly', 3, [10, 15], 90),
          slot('cable_lateral_raise', 3, [10, 15], 75),
          slot('dumbbell_overhead_triceps_extension', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Pull B',
        scheduleDay: 4,
        slots: [
          slot('barbell_romanian_deadlift', 4, [6, 10], 150),
          slot('barbell_bent_over_row', 3, [6, 10], 150),
          slot('lat_pulldown', 3, [8, 12], 120),
          slot('barbell_hip_thrust', 3, [6, 10], 150),
          slot('cable_face_pull', 3, [10, 15], 75),
          slot('dumbbell_hammer_curl', 3, [8, 12], 90),
        ],
      },
    ],
  },
  {
    id: 'upper_lower_arms_5',
    name: 'Upper / Lower + Arms, 5 days',
    daysPerWeek: 5,
    focus: 'upper',
    summary: 'Four upper and lower sessions plus a fifth day focused on shoulders, arms, and core.',
    days: [
      {
        name: 'Upper A',
        scheduleDay: 0,
        slots: [
          slot('barbell_bench_press', 4, [5, 8], 180),
          slot('barbell_bent_over_row', 4, [6, 10], 150),
          slot('dumbbell_incline_bench_press', 3, [8, 12], 120),
          slot('lat_pulldown', 3, [8, 12], 120),
          slot('cable_face_pull', 3, [10, 15], 75),
        ],
      },
      {
        name: 'Lower A',
        scheduleDay: 1,
        slots: [
          slot('barbell_back_squat', 4, [5, 8], 180),
          slot('barbell_romanian_deadlift', 3, [6, 10], 150),
          slot('leg_extension', 3, [10, 15], 90),
          slot('seated_leg_curl', 3, [10, 15], 90),
          slot('standing_calf_raise', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Upper B',
        scheduleDay: 3,
        slots: [
          slot('barbell_overhead_press', 3, [5, 8], 180),
          slot('pull_up', 3, [5, 8], 150),
          slot('dumbbell_bench_press', 3, [8, 12], 120),
          slot('cable_seated_row', 3, [8, 12], 120),
          slot('pec_deck_fly', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Lower B',
        scheduleDay: 4,
        slots: [
          slot('barbell_deadlift', 3, [5, 8], 180),
          slot('leg_press', 4, [8, 12], 120),
          slot('barbell_hip_thrust', 3, [6, 10], 150),
          slot('dumbbell_bulgarian_split_squat', 3, [8, 12], 120),
          slot('standing_calf_raise', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Arms & Shoulders',
        scheduleDay: 5,
        slots: [
          slot('dumbbell_shoulder_press', 3, [8, 12], 120),
          slot('cable_lateral_raise', 3, [10, 15], 75),
          slot('ez_bar_curl', 3, [8, 12], 90),
          slot('cable_triceps_pushdown', 3, [10, 15], 90),
          slot('dumbbell_reverse_fly', 3, [10, 15], 75),
          slot('hanging_leg_raise', 3, [8, 12], 90),
        ],
      },
    ],
  },
  {
    id: 'ppl_6',
    name: 'Push / Pull / Legs, 6 days',
    daysPerWeek: 6,
    focus: 'balanced',
    summary: 'Twice-weekly push, pull, and legs rotation for higher weekly volume in shorter focused sessions.',
    days: [
      {
        name: 'Push A',
        scheduleDay: 0,
        slots: [
          slot('barbell_bench_press', 4, [5, 8], 180),
          slot('dumbbell_incline_bench_press', 3, [8, 12], 120),
          slot('cable_chest_fly', 3, [10, 15], 90),
          slot('cable_lateral_raise', 3, [10, 15], 75),
          slot('cable_triceps_pushdown', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Pull A',
        scheduleDay: 1,
        slots: [
          slot('barbell_bent_over_row', 4, [6, 10], 150),
          slot('lat_pulldown', 3, [8, 12], 120),
          slot('cable_face_pull', 3, [10, 15], 75),
          slot('barbell_curl', 3, [8, 12], 90),
          slot('back_extension', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Legs A',
        scheduleDay: 2,
        slots: [
          slot('barbell_back_squat', 4, [5, 8], 180),
          slot('barbell_romanian_deadlift', 3, [6, 10], 150),
          slot('leg_extension', 3, [10, 15], 90),
          slot('standing_calf_raise', 3, [10, 15], 90),
          slot('cable_crunch', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Push B',
        scheduleDay: 3,
        slots: [
          slot('barbell_overhead_press', 4, [5, 8], 180),
          slot('dumbbell_bench_press', 3, [8, 12], 120),
          slot('pec_deck_fly', 3, [10, 15], 90),
          slot('dumbbell_lateral_raise', 3, [10, 15], 75),
          slot('dumbbell_overhead_triceps_extension', 3, [10, 15], 90),
        ],
      },
      {
        name: 'Pull B',
        scheduleDay: 4,
        slots: [
          slot('pull_up', 3, [5, 8], 150),
          slot('cable_seated_row', 3, [8, 12], 120),
          slot('reverse_pec_deck_fly', 3, [10, 15], 75),
          slot('dumbbell_hammer_curl', 3, [8, 12], 90),
          slot('hanging_leg_raise', 3, [8, 12], 90),
        ],
      },
      {
        name: 'Legs B',
        scheduleDay: 5,
        slots: [
          slot('barbell_deadlift', 3, [5, 8], 180),
          slot('leg_press', 4, [8, 12], 120),
          slot('barbell_hip_thrust', 3, [6, 10], 150),
          slot('seated_leg_curl', 3, [10, 15], 90),
          slot('standing_calf_raise', 3, [10, 15], 90),
        ],
      },
    ],
  },
]

export function filterCatalogPlans(plans: readonly CatalogPlan[], filter: PlanDaysFilter): CatalogPlan[] {
  if (filter === 'all') return [...plans]
  if (filter === '2-3') return plans.filter((p) => p.daysPerWeek <= 3)
  if (filter === '4') return plans.filter((p) => p.daysPerWeek === 4)
  return plans.filter((p) => p.daysPerWeek >= 5)
}

/** Estimated session duration range in minutes (5-min general ramp + 2-min opener warmup + work and rest). */
export function estimateCatalogMinutes(days: readonly { slots: readonly Pick<CatalogSlot, 'targetSets' | 'restSeconds'>[] }[]): string {
  if (days.length === 0) return '0 min'
  let minMins = Infinity
  let maxMins = 0
  for (const day of days) {
    let secs = 420
    for (const s of day.slots) {
      secs += s.targetSets * (40 + s.restSeconds)
    }
    const mins = secs / 60
    if (mins < minMins) minMins = mins
    if (mins > maxMins) maxMins = mins
  }
  const low = Math.max(15, Math.floor(minMins / 5) * 5)
  const high = Math.max(low + 5, Math.ceil(maxMins / 5) * 5)
  return `${low}\u2013${high} min`
}

/**
 * Pure and deterministic: adapts a ready-made catalog plan to the active gym's equipment.
 * Any lift the gym cannot do is swapped to the closest available lift sharing primaryMuscles[0]
 * (or training that primary muscle if none share primaryMuscles[0]), with swaps recorded for preview.
 */
export function adaptCatalogPlan(
  plan: CatalogPlan,
  gym: { readonly equipmentIds: readonly string[] } | undefined,
  lifts: readonly Exercise[] = LIFTS,
): AdaptedCatalogPlan {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const available = gym ? availableEquipment(gym.equipmentIds) : null
  const swaps: CatalogSwap[] = []
  const days: PlanDay[] = []

  for (const day of plan.days) {
    const usedIds = new Set<string>()
    const slots: RoutineSlot[] = []

    for (const spec of day.slots) {
      const wanted = byId.get(spec.exerciseId)
      if (!wanted) continue

      let chosen: Exercise | null = null
      if ((!available || canDo(wanted, available)) && !usedIds.has(wanted.id)) {
        chosen = wanted
      } else if (available) {
        const primary = wanted.primaryMuscles[0]
        const samePrimary = lifts.filter(
          (l) => l.id !== wanted.id && !usedIds.has(l.id) && canDo(l, available) && l.primaryMuscles[0] === primary,
        )
        if (samePrimary.length > 0) {
          chosen = rankSimilar(wanted, samePrimary)[0]!.lift
        } else if (primary) {
          const related = lifts.filter(
            (l) =>
              l.id !== wanted.id &&
              !usedIds.has(l.id) &&
              canDo(l, available) &&
              (l.primaryMuscles.includes(primary) || l.secondaryMuscles.includes(primary)),
          )
          if (related.length > 0) {
            chosen = rankSimilar(wanted, related)[0]!.lift
          }
        }
      }

      if (chosen) {
        usedIds.add(chosen.id)
        slots.push({
          exerciseId: chosen.id,
          order: slots.length,
          targetSets: spec.targetSets,
          repMin: spec.repMin,
          repMax: spec.repMax,
          restSeconds: spec.restSeconds,
        })
        if (chosen.id !== wanted.id) {
          swaps.push({ dayName: day.name, from: wanted.id, to: chosen.id })
        }
      } else {
        swaps.push({ dayName: day.name, from: wanted.id, to: null })
      }
    }

    // Safety net so a sparse gym never ends up with an empty training day.
    if (slots.length === 0 && available) {
      const firstWanted = byId.get(day.slots[0]?.exerciseId ?? '')
      const doable = lifts.filter((l) => !usedIds.has(l.id) && canDo(l, available))
      const fallback = rankSimilar(firstWanted, doable)[0]?.lift
      if (fallback) {
        usedIds.add(fallback.id)
        slots.push({
          exerciseId: fallback.id,
          order: 0,
          targetSets: 3,
          repMin: fallback.defaultRepRange.min,
          repMax: fallback.defaultRepRange.max,
          restSeconds: fallback.defaultRestSeconds,
        })
      }
    }

    days.push({ name: day.name, scheduleDay: day.scheduleDay, slots })
  }

  return {
    plan,
    days,
    swaps,
    sessionMinutes: estimateCatalogMinutes(days),
  }
}
