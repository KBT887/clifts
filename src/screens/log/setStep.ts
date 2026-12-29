/** Stepper limits for a logged set's score: reps move by 1 up to 100, timed holds by 5 s up to 10 minutes. */
export const REP_STEP = { reps: { step: 1, max: 100 }, seconds: { step: 5, max: 600 } } as const

/** The next value when the stepper is pressed up (`dir` 1) or down (-1), kept within 1 and the field's maximum. */
export function stepScore(current: number, dir: 1 | -1, timed: boolean): number {
  const { step, max } = REP_STEP[timed ? 'seconds' : 'reps']
  return Math.min(max, Math.max(1, current + dir * step))
}
