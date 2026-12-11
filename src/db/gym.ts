// CONTRACT STUB (Milestone 2). The signatures and comments are the agreed interface: keep them, replace the bodies.
import type { UnitSystem } from './index'
import type { GymProfile } from './schema'

const NOT_BUILT = 'Gym profiles are not built yet.'

/** Boot: when the table is empty, add the three GYM_PRESETS as profiles (same ids, default weights) and make the first active. Idempotent. */
export async function ensureGymProfiles(): Promise<void> {
  throw new Error(NOT_BUILT)
}

/** The presets first, in preset order, then the user's own gyms by name. */
export async function listGymProfiles(): Promise<GymProfile[]> {
  throw new Error(NOT_BUILT)
}

/** The active profile; the first profile when the stored id is stale; `undefined` only while the table is still empty. Never writes. */
export async function getActiveGymProfile(): Promise<GymProfile | undefined> {
  throw new Error(NOT_BUILT)
}

/** Stores settings.activeGymProfileId. Rejects for an unknown id. */
export async function setActiveGymProfile(id: string): Promise<void> {
  void id
  throw new Error(NOT_BUILT)
}

/** A new gym. Copies equipment and weights from `copyFromId`, else starts with nothing checked and the default weights. */
export async function createGymProfile(name: string, copyFromId?: string): Promise<GymProfile> {
  void name
  void copyFromId
  throw new Error(NOT_BUILT)
}

/** Validates the whole profile after the patch and saves it. Rejects with a readable Error. */
export async function updateGymProfile(id: string, patch: Partial<Omit<GymProfile, 'id'>>): Promise<GymProfile> {
  void id
  void patch
  throw new Error(NOT_BUILT)
}

/** Refuses to delete the last profile. Deleting the active one activates another. */
export async function deleteGymProfile(id: string): Promise<void> {
  void id
  throw new Error(NOT_BUILT)
}

/** What loadBar needs from a profile: `loadBar(total, bar, plates)`. */
export function barAndPlates(profile: GymProfile, unit: UnitSystem): { bar: number; plates: number[] } {
  return unit === 'lb' ? { bar: profile.barWeightLb, plates: profile.platesLb } : { bar: profile.barWeightKg, plates: profile.platesKg }
}
