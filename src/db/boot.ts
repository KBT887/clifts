import { initNativeShell } from '../lib/native/bridge'
import { LIFT_CATALOG_STAMP_KEY } from './backup'
import { ensureGymProfiles } from './gym'
import { seedBuiltInLifts } from './lifts'
import { db } from './schema'

let inFlight: Promise<void> | null = null

function catalogStamp(): string | null {
  return typeof __LIFT_CATALOG_VERSION__ !== 'undefined' ? __LIFT_CATALOG_VERSION__ : null
}

async function seedCatalogIfNeeded(): Promise<void> {
  const stamp = catalogStamp()
  try {
    if (stamp && globalThis.localStorage?.getItem(LIFT_CATALOG_STAMP_KEY) === stamp && (await db.exercises.count()) > 0) {
      return
    }
  } catch {
    // Blocked localStorage falls through to idempotent seed.
  }
  await seedBuiltInLifts()
  if (stamp) {
    try {
      globalThis.localStorage?.setItem(LIFT_CATALOG_STAMP_KEY, stamp)
    } catch {
      // Non-fatal.
    }
  }
}

/**
 * Seeds built-in lifts (skipped when build catalog stamp already matches) and default gyms.
 * Deduplicated so callers that need seeded rows before a write can safely `await bootSeed()`.
 */
export function bootSeed(): Promise<void> {
  if (!inFlight) {
    inFlight = initNativeShell()
      .catch(() => {})
      .then(() => Promise.all([seedCatalogIfNeeded(), ensureGymProfiles()]))
      .then(() => undefined)
      .catch((err) => {
        inFlight = null
        throw err
      })
  }
  return inFlight
}
