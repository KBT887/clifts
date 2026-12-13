// Coaching knowledge distilled from the research consensus on training, eating and recovery.
// Lines are plain, calm and hype-free, and avoid the restricted vocabulary the plan-advice tests guard
// (no "calorie", "weight-loss", "men/women", "rpe/rir", injury/pain/physio/doctor wording, no "!").

export type InsightTopic =
  | 'volume'
  | 'strength'
  | 'recomp'
  | 'nutrition'
  | 'recovery'
  | 'beginner'
  | 'undertraining'
  | 'minimum-dose'

export interface CoachInsight {
  note: string
}

export const COACH_INSIGHTS: Record<InsightTopic, CoachInsight> = {
  volume: {
    note: 'Past roughly six to ten sets for one muscle in a single session, extra sets add very little. Spreading them across the week works better.',
  },
  strength: {
    note: 'For pure strength, two hard sets of a lift already carry most of the benefit. Train the movement often with high quality instead of adding sets.',
  },
  recomp: {
    note: 'Building muscle while losing fat works best around maintenance eating. New lifters and those returning after a break do this most easily.',
  },
  nutrition: {
    note: 'Take a protein source at every main meal and keep the daily total steady. The daily total matters more than any single meal.',
  },
  recovery: {
    note: 'Sleep decides how much of a deficit comes from fat and how much from muscle. Protect it like a training day.',
  },
  beginner: {
    note: 'In the first months, learn the lifts with loads you could repeat several more times. Technique first, numbers later.',
  },
  undertraining: {
    note: 'Most people undertrain rather than overtrain. Steady effort across weeks beats heroic single sessions.',
  },
  'minimum-dose': {
    note: 'Two full-body sessions a week, plus one short session of all-out efforts, is a minimum that still builds strength and health.',
  },
}

/** The advice lines for the given topics, in order. Pure and deterministic. */
export function insightNotes(topics: readonly InsightTopic[]): readonly string[] {
  return topics.map((topic) => COACH_INSIGHTS[topic].note)
}