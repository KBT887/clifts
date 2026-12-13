import { db, type GymProfile } from './schema'
import type { UnitSystem } from './settings'

// Stable preset display order matching src/data/gymPresets.ts without pulling equipment lists into cold start.
const PRESET_ORDER: readonly string[] = ['gym_commercial', 'gym_home', 'gym_travel']

/** The presets first, in preset order, then the user's own gyms by name. */
export async function listGymProfiles(): Promise<GymProfile[]> {
  const all = await db.gymProfiles.toArray()
  const rank = (id: string) => {
    const i = PRESET_ORDER.indexOf(id)
    return i < 0 ? PRESET_ORDER.length : i
  }
  return all.sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
}

/** The active profile; the first profile when the stored id is stale; `undefined` only while the table is still empty. Never writes. */
export async function getActiveGymProfile(): Promise<GymProfile | undefined> {
  const [row, all] = await Promise.all([db.settings.get('activeGymProfileId'), listGymProfiles()])
  return all.find((p) => p.id === row?.value) ?? all[0]
}

/** What loadBar needs from a profile: `loadBar(total, bar, plates)`. */
export function barAndPlates(profile: GymProfile, unit: UnitSystem): { bar: number; plates: number[] } {
  return unit === 'lb' ? { bar: profile.barWeightLb, plates: profile.platesLb } : { bar: profile.barWeightKg, plates: profile.platesKg }
}
