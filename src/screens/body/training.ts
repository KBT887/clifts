import type { Exercise, Routine } from '../../db'
import { regions } from './guide'

// Each pair is a gentle movement before lifting, then a static stretch afterwards.
export const prep = [
  ['', ''],
  ['Sweep your arms open and closed.', 'Rest a forearm on a door frame and turn away gently.'],
  ['Make small arm circles, then gradually widen them.', 'Draw one arm across your chest below shoulder height.'],
  ['Bend and straighten your elbows, palms up.', 'Extend your arm slightly behind you, palm forward.'],
  ['Reach overhead and slowly bend your elbows.', 'Bend one elbow overhead and reach down your back.'],
  ['Open and close your hands, then circle your wrists.', 'Extend one arm palm up and gently ease the fingers down.'],
  ['Roll your shoulders up, back and down.', 'Relax your shoulder and tilt your ear toward the other side.'],
  ['Reach overhead, then draw your elbows toward your sides.', 'Rest your hands on a stable counter and ease your hips back.'],
  ['Reach forward, then draw your shoulder blades together.', 'Clasp your hands in front and gently reach forward.'],
  ['Rock your pelvis gently while lying on your back.', 'Lie on your back and bring one bent knee toward your chest.'],
  ['Stand tall and alternate slow knee lifts.', 'Stand tall, reach overhead and lean slightly to one side.'],
  ['Do a few slow sit-to-stands from a sturdy chair.', 'Seated, rest one ankle above the opposite knee and lean forward.'],
  ['Hold a chair and step gently out to each side.', 'Cross one foot behind the other and lean away from the back leg.'],
  ['Do shallow bodyweight squats with support.', 'Hold a wall and bring one heel toward your seat, knees close.'],
  ['Take small side steps with soft knees.', 'Take a wide stance and shift gently to one side, keeping the other leg straight.'],
  ['Hinge gently at the hips with soft knees.', 'Place one heel forward and hinge slightly at the hips with a long back.'],
  ['Hold a wall and slowly raise and lower your heels.', 'Step one foot back and lean toward a wall with your back heel down.'],
  ['Turn your head slowly within a comfortable range.', 'Lower your chin slightly without pulling on your head.'],
]

export function plannedRegions(routine: Routine, lifts: Exercise[]) {
  const muscles = routine.slots.flatMap(s => lifts.find(l => l.id === s.exerciseId)?.primaryMuscles ?? [])
  return [...new Set(muscles.map(m => regions.findIndex(r => r[2] === m && r[0] !== 'traps')).filter(i => i > 0))]
}

// Never jump above a weight the lifter has actually tested, even on a sparse rack.
export function startingBell(rack: number[], tried: number, controlled: boolean) {
  if (!(tried > 0 && Number.isFinite(tried))) return undefined
  return rack.findLast(w => controlled ? w <= tried : w < tried)
}
