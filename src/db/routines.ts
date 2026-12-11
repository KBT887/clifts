// CONTRACT STUB (Milestone 2). The signatures and comments are the agreed interface: keep them, replace the bodies.
import type { Settings } from './index'
import type { PlanDay, Routine } from './schema'

const NOT_BUILT = 'Routines are not built yet.'

/** The user's routines (isTemplate false), ordered by their earliest schedule day (unscheduled last), then by name. */
export async function listRoutines(): Promise<Routine[]> {
  throw new Error(NOT_BUILT)
}

/**
 * Create (no id) or update. Validates and rejects with a readable Error. Slot `order` is rewritten 0..n-1.
 * One routine per day: any day in `scheduleDays` is taken away from the routine that had it, in the same transaction.
 */
export async function saveRoutine(input: Omit<Routine, 'id' | 'isTemplate'> & { id?: string }): Promise<Routine> {
  void input
  throw new Error(NOT_BUILT)
}

export async function deleteRoutine(id: string): Promise<void> {
  void id
  throw new Error(NOT_BUILT)
}

/** Planner strip: put `routineId` on `day` (0 = Monday), or `null` to make it a rest day. One routine per day. */
export async function assignDay(day: number, routineId: string | null): Promise<void> {
  void day
  void routineId
  throw new Error(NOT_BUILT)
}

/** Onboarding save: replaces every user routine with the matched plan and stores settings.onboardingProfile, in one transaction. */
export async function replacePlan(days: readonly PlanDay[], profile: NonNullable<Settings['onboardingProfile']>): Promise<Routine[]> {
  void days
  void profile
  throw new Error(NOT_BUILT)
}
