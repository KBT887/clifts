// Original, inclusive coaching paraphrased from public fitness instruction.
// No transcript, creator wording, thumbnail or video is redistributed here.
import type { Exercise } from '../db/schema'

export interface LiftCoaching {
  /** A concrete setup or execution detail beyond the catalog's three short cues. */
  refine: string
  /** A regression, comfort option or variation that does not assume one ideal anatomy. */
  adapt: string
}

export interface CoachingGuide {
  title: string
  body: string
}

const LIFT_COACHING: Readonly<Record<string, LiftCoaching>> = {
  barbell_back_squat: {
    refine: 'Set the rack so you can unrack without tiptoeing. Plant your whole foot, keep the bar over midfoot and let your knees follow your toes. Lower with control, then drive your back into the bar.',
    adapt: 'There is no single required stance or depth. Adjust foot width, toe angle and range around balance and comfort. A goblet or machine squat is a valid alternative, not a lesser achievement.',
  },
  dumbbell_goblet_squat: {
    refine: 'Keep the weight close and your whole foot planted. Lower only as far as you can stay balanced and controlled, then press the floor away without rushing the descent.',
    adapt: 'Remove the dumbbell and practise the bodyweight pattern first. Adjust your stance and depth to feel stable; use a wall or sturdy support nearby if balance is the limiting factor.',
  },
  smith_machine_squat: {
    refine: 'Find a foot position that lets the bar travel over midfoot while your knees follow your toes. Keep the descent controlled and use the same repeatable setup on every set.',
    adapt: 'The fixed path can be a useful squat option. Adjust your stance and range for comfort rather than copying a free-bar squat exactly; you never need to earn the right to use a machine.',
  },
  barbell_deadlift: {
    refine: 'Before pulling, brace around your whole waist, take up the slack and set your upper back. Keep your arms long and the bar close, then push the floor away. Reset instead of rushing the next rep.',
    adapt: 'Conventional and sumo are both valid styles. Practise with a lighter bar or dumbbells, and use a range you can control. Bands can teach tension but are not required equipment.',
  },
  barbell_romanian_deadlift: {
    refine: 'Soften your knees, send your hips back and keep the bar close. Stop where you can keep control, then stand tall without leaning into extra lower-back extension.',
    adapt: 'Bend your knees enough to make the hinge comfortable. Shorten the range or switch to dumbbells; straight legs and touching the floor are not requirements for a useful rep.',
  },
  dumbbell_romanian_deadlift: {
    refine: 'Keep the weights close as your hips travel back. Use a knee bend that lets your upper body stay aligned, and finish tall rather than arching for extra height.',
    adapt: 'Reduce the load or range until the hinge feels controlled. Flexibility is not a pass-fail test: a shorter, comfortable rep is a useful place to build from.',
  },
  barbell_hip_thrust: {
    refine: 'Use a stable support around knee height and pad the bar over your hips. Drive to a strong hip contraction without arching for extra height; your hands steady the bar rather than lift it.',
    adapt: 'Learn with bodyweight or a floor glute bridge. Adjust foot position in small steps and use a dumbbell or Smith machine if getting a bar into position is awkward.',
  },
  dumbbell_hip_thrust: {
    refine: 'Brace the support so it cannot slide and pad the weight comfortably. Let your knees follow your toes and finish at hip extension, not maximum lower-back arch.',
    adapt: 'Start with bodyweight or a floor bridge. Small foot-position changes can improve comfort; you do not need a barbell or a particular head position to perform the pattern well.',
  },
  glute_bridge: {
    refine: 'Plant your feet and lift by driving through your hips. Pause where you feel a controlled glute contraction, then lower without dropping or forcing extra height.',
    adapt: 'Bodyweight is a complete starting option and a useful step toward hip thrusts. Adjust your feet for comfort and add load only when the same controlled range is repeatable.',
  },
  barbell_bench_press: {
    refine: 'Centre the bar and bench, wrap your thumbs and stack the bar over your forearms. Set your feet and shoulder blades. Finish the press and stabilise before guiding the bar back to the rack.',
    adapt: 'Grip width changes with arm length and comfort; do not copy someone else’s finger mark. Use appropriate rack safeties or a spotter, and reduce the load while learning the setup.',
  },
  barbell_incline_bench_press: {
    refine: 'Set the bench to a low incline near 30 degrees and place your eyes under the bar. Lower smoothly to the upper chest below your collarbone, then press back in a slight arc with steady feet.',
    adapt: 'A flatter incline or dumbbells can feel easier on the shoulders than a steep fixed bar. Adjust grip width and bench height around comfort rather than chasing one exact angle.',
  },
  barbell_close_grip_bench_press: {
    refine: 'Grip around shoulder width so your wrists stay stacked over your forearms. Keep elbows tucked near your ribs as you lower to the lower chest, then press up smoothly through the triceps.',
    adapt: 'Avoid forcing hands right next to each other; moving just inside your regular grip is enough if narrow spacing bends your wrists. Dumbbells or an EZ bar are comfortable alternatives.',
  },
  dumbbell_bench_press: {
    refine: 'Set your feet and shoulder blades before bringing the weights into position. Keep wrists stacked over forearms, lower with control and finish each rep before adjusting for the next one.',
    adapt: 'Choose a grip and elbow path that feel controlled rather than chasing one exact angle. Dumbbells allow a lighter start and a comfortable range without copying a barbell setup.',
  },
  barbell_overhead_press: {
    refine: 'Stack your wrists over your forearms and keep your ribs and pelvis controlled. Press without turning the rep into a large backbend, and lower the bar with the same control.',
    adapt: 'Use a lighter load and a comfortable range. If you add knee drive, call it a push press and train it as its own variation rather than disguising it as a strict press.',
  },
  barbell_bent_over_row: {
    refine: 'Hinge to a torso angle you can hold, brace and keep the bar close. Pull your elbows toward your hip without heaving your torso to finish the rep.',
    adapt: 'A more upright hinge or a chest-supported row can make the position comfortable. Use a secure grip that suits you; a thumbless grip is an option, not a rule.',
  },
  bodyweight_split_squat: {
    refine: 'Keep the movement deliberate rather than rushing between reps. Press through the whole front foot and use a range you can control without swaying for balance.',
    adapt: 'Hold a wall, sturdy chair or bar for support. Bodyweight and a shorter range are useful regressions; balance support is a training tool, not a sign of weakness.',
  },
  dumbbell_bulgarian_split_squat: {
    refine: 'Set the rear support at a manageable height and make each rep deliberate. Keep pressure through the whole front foot instead of bouncing or rushing the descent.',
    adapt: 'Use bodyweight, reduce the range or hold a stable support for balance. A stationary split squat is also a valid way to learn before adding the rear-foot elevation.',
  },
}

export const COACHING_GUIDES: readonly CoachingGuide[] = [
  {
    title: 'Strength and muscle are different targets',
    body: 'For strength, practise the main lift with heavier, controlled reps and enough rest. For muscle, a broad range of loads can work when sets are challenging. Failure, soreness and a pump are not required.',
  },
  {
    title: 'Progress is more than adding weight',
    body: 'Build through load, reps, sets, better control or a more useful range. Keep most working sets about 1–3 controlled reps short of failure, and add only what your recovery and schedule support.',
  },
  {
    title: 'If fat loss is your goal',
    body: 'Scale weight can fluctuate with water, stored carbohydrate and training. Look at longer trends alongside strength, energy and how you feel rather than reacting to one weigh-in. Keep resistance training and seek qualified nutrition guidance for a sustainable plan.',
  },
  {
    title: 'Make the movement fit you',
    body: 'Your sex or body shape does not determine your plan. Adjust grip, stance, range, support and equipment around your own control and comfort. Variations and assisted versions are valid training, not consolation prizes.',
  },
]

/** Built-in exercises receive researched additions; custom exercise text remains entirely user-authored. */
export function liftCoachingFor(lift: Pick<Exercise, 'id' | 'isCustom'>): LiftCoaching | undefined {
  return lift.isCustom ? undefined : LIFT_COACHING[lift.id]
}
