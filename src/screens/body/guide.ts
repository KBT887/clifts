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

// Gym Guide titles that describe an existing lift under a different name.
const equivalents: Record<string, string> = {
  'Barbell Bench Press - Medium Grip': 'barbell_bench_press',
  'Close-Grip Barbell Bench Press': 'barbell_close_grip_bench_press',
  'Barbell Incline Bench Press - Medium Grip': 'barbell_incline_bench_press',
  'Incline Dumbbell Press': 'dumbbell_incline_bench_press',
  'Barbell Squat': 'barbell_back_squat', 'Front Barbell Squat': 'barbell_front_squat',
  'Romanian Deadlift': 'barbell_romanian_deadlift', 'Butt Lift (Bridge)': 'glute_bridge',
  'One-Legged Cable Kickback': 'cable_glute_kickback', 'Side Lateral Raise': 'dumbbell_lateral_raise',
  'Bent Over Barbell Row': 'barbell_bent_over_row', 'One-Arm Dumbbell Row': 'dumbbell_one_arm_row',
  'Face Pull': 'cable_face_pull', 'Dumbbell Bicep Curl': 'dumbbell_curl', 'Hammer Curls': 'dumbbell_hammer_curl',
  'Standing Biceps Cable Curl': 'cable_curl', 'Reverse Barbell Curl': 'barbell_reverse_curl',
  'Cable Crossover': 'cable_chest_fly', 'Machine Bench Press': 'machine_chest_press',
  'Butterfly': 'pec_deck_fly', 'Plank': 'forearm_plank', 'Crunches': 'crunch',
  'Standing Military Press': 'barbell_overhead_press', 'Barbell Ab Rollout - On Knees': 'barbell_rollout',
}

export const guideKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '')
export function liftIndex(lifts: Exercise[]) {
  const byName = new Map<string, Exercise>()
  const byId = new Map(lifts.map(l => [l.id, l]))
  for (const lift of lifts) {
    for (const name of [lift.name, ...lift.aliases]) byName.set(guideKey(name), lift)
  }
  for (const [name, id] of Object.entries(equivalents)) {
    const lift = byId.get(id)
    if (lift) byName.set(guideKey(name), lift)
  }
  return byName
}

export function distinctMoves(moves: Move[], index: Map<string, Exercise>) {
  const seen = new Set<string>()
  return moves.flatMap(move => {
    const key = guideKey(move.n)
    const lift = index.get(key)
    const id = lift?.id ?? key
    if (seen.has(id)) return []
    seen.add(id)
    return [{ move, lift }]
  })
}

export function trackable(move: Move) {
  return ['strength', 'powerlifting', 'olympic weightlifting', 'strongman', 'plyometrics'].includes(move.k)
}

export function draftLift(move: Move): Partial<CustomLiftInput> {
  const muscle = regions.find(([name]) => name === move.m)?.[2]
  const equipment = move.e === 'body only' ? 'bodyweight' : move.e === 'e-z curl bar' ? 'barbell' : move.e
  const supported = equipment === 'bodyweight' || equipment === 'barbell' || equipment === 'machine' ||
    equipment === 'cable' || equipment === 'dumbbell'
  const required: CustomLiftInput['requiredEquipment'] = move.e === 'e-z curl bar' ? ['ez_bar'] : equipment === 'dumbbell' ? ['dumbbells']
    : equipment === 'barbell' ? ['barbell'] : equipment === 'cable' ? ['cable_station'] : []
  const setup = move.n + ' ' + move.t.join(' ')
  if (/incline bench|decline bench/i.test(setup)) required.push('adjustable_bench')
  else if (/bench/i.test(setup)) required.push('flat_bench')
  if (/squat rack|power rack/i.test(setup)) required.push('squat_rack')
  if (/pull.up bar|chin.up bar/i.test(setup)) required.push('pull_up_bar')
  if (/parallel bars|dip bars/i.test(setup)) required.push('dip_bars')
  const timed = !trackable(move) || /\b(plank|isometric|hold)\b/i.test(move.n)
  return {
    name: move.n,
    primaryMuscles: muscle ? [muscle] : [],
    equipment: supported ? equipment : undefined,
    requiredEquipment: required,
    loadMode: equipment === 'bodyweight' || !trackable(move) ? 'bodyweight_plus_extra' : 'external',
    progressionCategory: !move.c ? 'isolation' : muscle && ['glutes', 'quads', 'adductors', 'hamstrings', 'calves'].includes(muscle)
      ? 'lower_compound' : 'upper_compound',
    trackingMode: timed ? 'seconds' : 'reps',
  }
}

// On first install the worker only controls the next navigation. Keep this
// first visit offline-ready without taking over other requests in the app.
export async function guideAsset(path: string, signal?: AbortSignal) {
  const response = await fetch(path, { signal, cache: 'force-cache' })
  if (!response.ok) throw Error('Guide asset unavailable')
  if ('serviceWorker' in navigator && !navigator.serviceWorker.controller && 'caches' in window) {
    const copy = response.clone()
    await caches.open('muscle-guide').then(cache => cache.put(path, copy)).catch(() => {})
  }
  return response
}
