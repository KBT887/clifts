// Original work written for this app: templates and splits are not taken from any other app, site or creator.

export interface TemplateSlot {
  /** Preferred lift id first, followed by same-primary-muscle alternatives for gyms lacking equipment. */
  lifts: readonly string[]
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
}

export interface TemplateDay {
  name: string
  slots: readonly TemplateSlot[]
}

export interface WeeklyTemplate {
  id: string
  name: string
  days: readonly TemplateDay[]
}

const slot = (
  lifts: readonly string[],
  targetSets: number,
  [repMin, repMax]: readonly [number, number],
  restSeconds: number,
): TemplateSlot => ({ lifts, targetSets, repMin, repMax, restSeconds })

// Ordered lift chains grouped by movement pattern; every chain shares one primaryMuscles[0].
const BACK_SQUAT = ['barbell_back_squat', 'smith_machine_squat', 'leg_press', 'dumbbell_goblet_squat', 'dumbbell_bulgarian_split_squat', 'bodyweight_split_squat']
const FRONT_SQUAT = ['barbell_front_squat', 'barbell_back_squat', 'smith_machine_squat', 'leg_press', 'dumbbell_goblet_squat', 'bodyweight_split_squat']
const LEG_PRESS = ['leg_press', 'smith_machine_squat', 'barbell_front_squat', 'dumbbell_goblet_squat', 'dumbbell_bulgarian_split_squat', 'bodyweight_split_squat']
const SPLIT_SQUAT = ['dumbbell_bulgarian_split_squat', 'dumbbell_goblet_squat', 'leg_press', 'smith_machine_squat', 'barbell_front_squat', 'bodyweight_split_squat']
const LEG_EXT = ['leg_extension', 'dumbbell_bulgarian_split_squat', 'dumbbell_goblet_squat', 'leg_press', 'smith_machine_squat', 'bodyweight_split_squat']

const DEADLIFT = ['barbell_deadlift', 'barbell_romanian_deadlift', 'dumbbell_romanian_deadlift', 'seated_leg_curl']
const RDL = ['barbell_romanian_deadlift', 'dumbbell_romanian_deadlift', 'barbell_deadlift', 'seated_leg_curl']
const LEG_CURL = ['seated_leg_curl', 'dumbbell_romanian_deadlift', 'barbell_romanian_deadlift']

const HIP_THRUST = ['barbell_hip_thrust', 'dumbbell_hip_thrust', 'glute_bridge', 'single_leg_glute_bridge', 'cable_glute_kickback']
const GLUTE_KICKBACK = ['cable_glute_kickback', 'dumbbell_hip_thrust', 'barbell_hip_thrust', 'single_leg_glute_bridge', 'glute_bridge']
const ADDUCTION = ['cable_hip_adduction']
const BACK_EXT = ['back_extension', 'barbell_good_morning', 'floor_back_extension']
const CALF_RAISE = ['standing_calf_raise', 'dumbbell_calf_raise', 'barbell_calf_raise', 'bodyweight_calf_raise']

const BENCH = ['barbell_bench_press', 'dumbbell_bench_press', 'machine_chest_press', 'dip', 'assisted_dip', 'push_up']
const BB_INCLINE = ['barbell_incline_bench_press', 'dumbbell_incline_bench_press', 'dumbbell_bench_press', 'machine_chest_press', 'dip', 'push_up']
const DB_INCLINE = ['dumbbell_incline_bench_press', 'barbell_incline_bench_press', 'machine_chest_press', 'dumbbell_bench_press', 'dip', 'push_up']
const DB_BENCH = ['dumbbell_bench_press', 'machine_chest_press', 'barbell_bench_press', 'dip', 'assisted_dip', 'push_up']
const CABLE_FLY = ['cable_chest_fly', 'pec_deck_fly', 'dumbbell_incline_bench_press', 'dumbbell_bench_press', 'dip', 'push_up']
const PEC_DECK = ['pec_deck_fly', 'cable_chest_fly', 'dumbbell_incline_bench_press', 'dumbbell_bench_press', 'dip', 'push_up']

const OHP = ['barbell_overhead_press', 'dumbbell_shoulder_press', 'machine_shoulder_press', 'pike_push_up']
const DB_PRESS = ['dumbbell_shoulder_press', 'machine_shoulder_press', 'barbell_overhead_press', 'pike_push_up']
const LATERAL = ['cable_lateral_raise', 'dumbbell_lateral_raise', 'barbell_upright_row', 'machine_shoulder_press', 'pike_push_up']

const BB_ROW = ['barbell_bent_over_row', 'dumbbell_chest_supported_row', 'cable_seated_row', 'cable_face_pull', 'dumbbell_reverse_fly', 'reverse_pec_deck_fly', 'prone_y_raise']
const CABLE_ROW = ['cable_seated_row', 'dumbbell_chest_supported_row', 'barbell_bent_over_row', 'cable_face_pull', 'reverse_pec_deck_fly', 'dumbbell_reverse_fly', 'prone_y_raise']
const PULLDOWN = ['lat_pulldown', 'pull_up', 'assisted_pull_up', 'chin_up', 'dumbbell_one_arm_row', 'barbell_underhand_row']
const PULL_UP = ['pull_up', 'lat_pulldown', 'assisted_pull_up', 'chin_up', 'dumbbell_one_arm_row', 'barbell_underhand_row']
const UNDERHAND_ROW = ['barbell_underhand_row', 'pull_up', 'lat_pulldown', 'assisted_pull_up', 'dumbbell_one_arm_row', 'chin_up']

const CGBP = ['barbell_close_grip_bench_press', 'barbell_skullcrusher', 'dumbbell_overhead_triceps_extension', 'cable_triceps_pushdown']
const PUSHDOWN = ['cable_triceps_pushdown', 'dumbbell_overhead_triceps_extension', 'barbell_skullcrusher', 'barbell_close_grip_bench_press']
const OH_TRI = ['dumbbell_overhead_triceps_extension', 'cable_triceps_pushdown', 'barbell_skullcrusher', 'barbell_close_grip_bench_press']

const BB_CURL = ['barbell_curl', 'ez_bar_curl', 'dumbbell_curl', 'cable_curl', 'dumbbell_hammer_curl']
const DB_CURL = ['dumbbell_curl', 'cable_curl', 'ez_bar_curl', 'barbell_curl', 'dumbbell_hammer_curl']
const HAMMER_CURL = ['dumbbell_hammer_curl', 'cable_curl', 'ez_bar_curl', 'barbell_curl', 'dumbbell_curl']
const CABLE_CURL = ['cable_curl', 'dumbbell_curl', 'ez_bar_curl', 'barbell_curl', 'dumbbell_hammer_curl']

const CABLE_CRUNCH = ['cable_crunch', 'barbell_rollout', 'dumbbell_side_bend', 'crunch', 'lying_leg_raise']
const LEG_RAISE = ['hanging_leg_raise', 'cable_crunch', 'barbell_rollout', 'lying_leg_raise', 'crunch']

export const TEMPLATES: readonly WeeklyTemplate[] = [
  {
    id: 'full_body_3',
    name: '3-Day Full Body',
    days: [
      {
        name: 'Full Body A',
        slots: [
          slot(BACK_SQUAT, 4, [5, 8], 180),
          slot(BENCH, 4, [5, 8], 180),
          slot(BB_ROW, 3, [6, 10], 150),
          slot(RDL, 3, [6, 10], 150),
          slot(LATERAL, 3, [10, 15], 75),
          slot(CABLE_CRUNCH, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Full Body B',
        slots: [
          slot(DEADLIFT, 3, [5, 8], 180),
          slot(DB_INCLINE, 4, [8, 12], 120),
          slot(PULLDOWN, 3, [8, 12], 120),
          slot(LEG_PRESS, 3, [8, 12], 120),
          slot(DB_PRESS, 3, [8, 12], 120),
          slot(CALF_RAISE, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Full Body C',
        slots: [
          slot(OHP, 3, [5, 8], 180),
          slot(HIP_THRUST, 4, [6, 10], 150),
          slot(DB_BENCH, 3, [8, 12], 120),
          slot(CABLE_ROW, 3, [8, 12], 120),
          slot(SPLIT_SQUAT, 3, [8, 12], 120),
          slot(LEG_CURL, 3, [10, 15], 90),
        ],
      },
    ],
  },
  {
    id: 'upper_lower_4',
    name: '4-Day Upper/Lower (Balanced)',
    days: [
      {
        name: 'Upper A',
        slots: [
          slot(BENCH, 4, [5, 8], 180),
          slot(BB_ROW, 3, [6, 10], 150),
          slot(DB_INCLINE, 3, [8, 12], 120),
          slot(PULLDOWN, 2, [8, 12], 120),
          slot(LATERAL, 3, [10, 15], 75),
          slot(PUSHDOWN, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Lower A',
        slots: [
          slot(BACK_SQUAT, 4, [5, 8], 180),
          slot(RDL, 3, [6, 10], 150),
          slot(HIP_THRUST, 3, [6, 10], 150),
          slot(LEG_EXT, 3, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
          slot(CABLE_CRUNCH, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Upper B',
        slots: [
          slot(DB_PRESS, 3, [8, 12], 120),
          slot(PULL_UP, 3, [5, 8], 150),
          slot(DB_BENCH, 3, [8, 12], 120),
          slot(CABLE_ROW, 2, [8, 12], 120),
          slot(CABLE_FLY, 2, [10, 15], 90),
          slot(DB_CURL, 3, [8, 12], 90),
        ],
      },
      {
        name: 'Lower B',
        slots: [
          slot(DEADLIFT, 3, [5, 8], 180),
          slot(LEG_PRESS, 4, [8, 12], 120),
          slot(LEG_CURL, 3, [10, 15], 90),
          slot(GLUTE_KICKBACK, 3, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
          slot(LEG_RAISE, 3, [8, 12], 90),
        ],
      },
    ],
  },
  {
    id: 'lower_glute_4',
    name: '4-Day Lower/Glute Emphasis',
    days: [
      {
        name: 'Lower A',
        slots: [
          slot(BACK_SQUAT, 4, [5, 8], 180),
          slot(HIP_THRUST, 4, [6, 10], 150),
          slot(RDL, 3, [6, 10], 150),
          slot(LEG_EXT, 3, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
          slot(CABLE_CRUNCH, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Upper',
        slots: [
          slot(BENCH, 3, [5, 8], 180),
          slot(BB_ROW, 3, [6, 10], 150),
          slot(DB_PRESS, 3, [8, 12], 120),
          slot(PULLDOWN, 3, [8, 12], 120),
          slot(PUSHDOWN, 2, [10, 15], 90),
          slot(DB_CURL, 2, [8, 12], 90),
        ],
      },
      {
        name: 'Lower B',
        slots: [
          slot(DEADLIFT, 3, [5, 8], 180),
          slot(SPLIT_SQUAT, 3, [8, 12], 120),
          slot(LEG_CURL, 4, [10, 15], 90),
          slot(GLUTE_KICKBACK, 3, [10, 15], 90),
          slot(ADDUCTION, 3, [10, 15], 90),
          slot(LEG_RAISE, 3, [8, 12], 90),
        ],
      },
      {
        name: 'Glute & Upper',
        slots: [
          slot(HIP_THRUST, 4, [6, 10], 150),
          slot(LEG_PRESS, 3, [8, 12], 120),
          slot(DB_INCLINE, 3, [8, 12], 120),
          slot(CABLE_ROW, 3, [8, 12], 120),
          slot(LATERAL, 3, [10, 15], 75),
          slot(CALF_RAISE, 3, [10, 15], 90),
        ],
      },
    ],
  },
  {
    id: 'pure_strength_4',
    name: '4-Day Pure Strength',
    days: [
      {
        name: 'Squat & Lower',
        slots: [
          slot(BACK_SQUAT, 4, [5, 8], 180),
          slot(RDL, 3, [6, 10], 150),
          slot(HIP_THRUST, 3, [6, 10], 150),
          slot(LEG_EXT, 3, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
          slot(LEG_RAISE, 3, [8, 12], 90),
        ],
      },
      {
        name: 'Bench & Upper',
        slots: [
          slot(BENCH, 4, [5, 8], 180),
          slot(BB_ROW, 3, [6, 10], 150),
          slot(BB_INCLINE, 3, [6, 10], 150),
          slot(PULLDOWN, 2, [8, 12], 120),
          slot(LATERAL, 3, [10, 15], 75),
          slot(PUSHDOWN, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Deadlift & Lower',
        slots: [
          slot(DEADLIFT, 4, [5, 8], 180),
          slot(FRONT_SQUAT, 3, [5, 8], 180),
          slot(HIP_THRUST, 3, [6, 10], 150),
          slot(LEG_CURL, 3, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
          slot(CABLE_CRUNCH, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Press & Upper',
        slots: [
          slot(OHP, 4, [5, 8], 180),
          slot(PULL_UP, 2, [5, 8], 150),
          slot(CGBP, 3, [6, 10], 150),
          slot(CABLE_ROW, 2, [8, 12], 120),
          slot(DB_BENCH, 3, [8, 12], 120),
          slot(BB_CURL, 3, [8, 12], 90),
        ],
      },
    ],
  },
  {
    id: 'ppl_ul_5_6',
    name: '5/6-Day Push-Pull-Legs / Upper-Lower',
    // Days 0..4 form the 5-day PPL/Upper-Lower split; days 0,1,2,5,6,7 form the 6-day PPL x 2 split.
    days: [
      {
        name: 'Push A',
        slots: [
          slot(BENCH, 3, [5, 8], 180),
          slot(DB_INCLINE, 3, [8, 12], 120),
          slot(CABLE_FLY, 2, [10, 15], 90),
          slot(LATERAL, 3, [10, 15], 75),
          slot(PUSHDOWN, 3, [10, 15], 90),
          slot(CABLE_CRUNCH, 2, [10, 15], 90),
        ],
      },
      {
        name: 'Pull A',
        slots: [
          slot(BB_ROW, 3, [6, 10], 150),
          slot(PULLDOWN, 2, [8, 12], 120),
          slot(BACK_EXT, 2, [10, 15], 90),
          slot(BB_CURL, 3, [8, 12], 90),
          slot(HAMMER_CURL, 2, [8, 12], 90),
          slot(CABLE_CRUNCH, 2, [10, 15], 90),
        ],
      },
      {
        name: 'Legs A',
        slots: [
          slot(BACK_SQUAT, 4, [5, 8], 180),
          slot(RDL, 3, [6, 10], 150),
          slot(HIP_THRUST, 3, [6, 10], 150),
          slot(LEG_EXT, 3, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
        ],
      },
      {
        name: 'Upper',
        slots: [
          slot(OHP, 3, [5, 8], 180),
          slot(PULL_UP, 2, [5, 8], 150),
          slot(DB_BENCH, 4, [8, 12], 120),
          slot(CABLE_ROW, 2, [8, 12], 120),
          slot(LATERAL, 2, [10, 15], 75),
          slot(DB_CURL, 3, [8, 12], 90),
        ],
      },
      {
        name: 'Lower',
        slots: [
          slot(DEADLIFT, 3, [5, 8], 180),
          slot(LEG_PRESS, 4, [8, 12], 120),
          slot(LEG_CURL, 3, [10, 15], 90),
          slot(GLUTE_KICKBACK, 2, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
          slot(LEG_RAISE, 2, [8, 12], 90),
        ],
      },
      {
        name: 'Push B',
        slots: [
          slot(OHP, 3, [5, 8], 180),
          slot(DB_BENCH, 4, [8, 12], 120),
          slot(PEC_DECK, 2, [10, 15], 90),
          slot(LATERAL, 2, [10, 15], 75),
          slot(OH_TRI, 3, [10, 15], 90),
          slot(CABLE_CRUNCH, 2, [10, 15], 90),
        ],
      },
      {
        name: 'Pull B',
        slots: [
          slot(UNDERHAND_ROW, 2, [6, 10], 150),
          slot(CABLE_ROW, 2, [8, 12], 120),
          slot(BACK_EXT, 2, [10, 15], 90),
          slot(DB_CURL, 3, [8, 12], 90),
          slot(CABLE_CURL, 2, [10, 15], 75),
          slot(CABLE_CRUNCH, 2, [10, 15], 90),
        ],
      },
      {
        name: 'Legs B',
        slots: [
          slot(DEADLIFT, 3, [5, 8], 180),
          slot(LEG_PRESS, 4, [8, 12], 120),
          slot(LEG_CURL, 3, [10, 15], 90),
          slot(GLUTE_KICKBACK, 2, [10, 15], 90),
          slot(CALF_RAISE, 3, [10, 15], 90),
        ],
      },
    ],
  },
]
