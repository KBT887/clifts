// Opt-in Apple Health (HealthKit) & Android Health Connect strength workout write-back bridge.
// Imported strictly inside native builds (__NATIVE_SHELL__ === true) and unit tests;
// tree-shaken to 0 bytes in Web PWA builds.
// Off by default, zero prompts on launch, write-only strength sessions, zero network calls.

import { registerPlugin } from '@capacitor/core'
import type { Session } from '../../db/schema'
import { buildHealthWorkoutPayload, type HealthWorkoutPayload } from './healthPayload'

export const HEALTH_SYNC_STORAGE_KEY = 'clifts.nativeHealth.v1'

export type HealthPermissionState = 'granted' | 'denied' | 'prompt' | 'unavailable'

export interface HealthSyncPref {
  enabled: boolean
  lastSyncedAt: string | null
  lastSyncedSessionId: string | null
  lastError: string | null
}

export interface NativeHealthDriver {
  platform: 'ios' | 'android'
  isAvailable: () => Promise<{ available: boolean; reason?: string }>
  checkPermission: () => Promise<HealthPermissionState>
  requestPermission: () => Promise<HealthPermissionState>
  writeStrengthWorkout: (payload: HealthWorkoutPayload) => Promise<{ written: boolean; recordId?: string }>
  openSettings?: () => Promise<void>
}

export interface HealthSyncNativePlugin {
  isAvailable: () => Promise<{ available: boolean; reason?: string }>
  checkPermission: () => Promise<{ status: HealthPermissionState }>
  requestPermission: () => Promise<{ status: HealthPermissionState }>
  writeStrengthWorkout: (opts: {
    sessionId: string
    title: string
    startAtMs: number
    endAtMs: number
    durationSeconds: number
    setCount: number
    notes?: string
  }) => Promise<{ written: boolean; recordId?: string }>
  openSettings?: () => Promise<void>
}

export interface HealthToggleResult {
  ok: boolean
  enabled: boolean
  status: HealthPermissionState
  message: string
}

const DEFAULT_PREF: HealthSyncPref = {
  enabled: false,
  lastSyncedAt: null,
  lastSyncedSessionId: null,
  lastError: null,
}

let activeDriver: NativeHealthDriver | null = null
let cachedPlugin: HealthSyncNativePlugin | null = null

export function setHealthDriver(driver: NativeHealthDriver | null): void {
  activeDriver = driver
}

export function getHealthDriver(): NativeHealthDriver | null {
  return activeDriver
}

export function healthStoreName(platform: 'ios' | 'android' | 'web'): string {
  return platform === 'ios' ? 'Apple Health' : 'Health Connect'
}

export function readHealthSyncPref(): HealthSyncPref {
  try {
    const raw = globalThis.localStorage?.getItem(HEALTH_SYNC_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREF }
    const parsed = JSON.parse(raw) as Partial<HealthSyncPref>
    return {
      enabled: parsed.enabled === true,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      lastSyncedSessionId: typeof parsed.lastSyncedSessionId === 'string' ? parsed.lastSyncedSessionId : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    }
  } catch {
    return { ...DEFAULT_PREF }
  }
}

export function writeHealthSyncPref(patch: Partial<HealthSyncPref>): HealthSyncPref {
  const next: HealthSyncPref = { ...readHealthSyncPref(), ...patch }
  try {
    globalThis.localStorage?.setItem(HEALTH_SYNC_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Non-fatal if storage is blocked.
  }
  return next
}

export function clearHealthSyncPref(): void {
  try {
    globalThis.localStorage?.removeItem(HEALTH_SYNC_STORAGE_KEY)
  } catch {
    // Non-fatal.
  }
}

export function resetHealthSyncForTests(): void {
  activeDriver = null
  clearHealthSyncPref()
}

export async function checkHealthAvailability(): Promise<{ available: boolean; reason?: string; permission: HealthPermissionState }> {
  const driver = activeDriver
  if (!driver) return { available: false, reason: 'Native health bridge unavailable.', permission: 'unavailable' }
  try {
    const avail = await driver.isAvailable()
    if (!avail.available) return { available: false, reason: avail.reason, permission: 'unavailable' }
    const permission = await driver.checkPermission()
    return { available: true, permission }
  } catch {
    return { available: false, reason: 'Could not reach the health store on this device.', permission: 'unavailable' }
  }
}

/**
 * Opts into strength workout write-back: verifies availability, requests write-only permission,
 * and enables sync only when authorized.
 */
export async function enableHealthSync(): Promise<HealthToggleResult> {
  const driver = activeDriver
  if (!driver) {
    return { ok: false, enabled: false, status: 'unavailable', message: 'Health sync is available in the iOS and Android apps.' }
  }
  const storeName = healthStoreName(driver.platform)
  try {
    const avail = await driver.isAvailable()
    if (!avail.available) {
      writeHealthSyncPref({ enabled: false, lastError: avail.reason ?? null })
      return {
        ok: false,
        enabled: false,
        status: 'unavailable',
        message: avail.reason ?? `${storeName} is not available on this device.`,
      }
    }
    const status = await driver.requestPermission()
    if (status === 'granted') {
      writeHealthSyncPref({ enabled: true, lastError: null })
      return {
        ok: true,
        enabled: true,
        status,
        message: `Completed strength workouts will save to ${storeName}.`,
      }
    }
    writeHealthSyncPref({ enabled: false, lastError: null })
    return {
      ok: false,
      enabled: false,
      status,
      message: `${storeName} workout write access was not granted. You can enable it in system Settings.`,
    }
  } catch {
    writeHealthSyncPref({ enabled: false })
    return {
      ok: false,
      enabled: false,
      status: 'denied',
      message: `Could not request ${storeName} permission right now.`,
    }
  }
}

export function disableHealthSync(): HealthSyncPref {
  return writeHealthSyncPref({ enabled: false, lastError: null })
}

export async function openNativeHealthSettings(): Promise<boolean> {
  if (!activeDriver?.openSettings) return false
  try {
    await activeDriver.openSettings()
    return true
  } catch {
    return false
  }
}

/**
 * Writes a newly finished strength workout to Apple Health / Health Connect when opt-in sync is enabled.
 * Deduplicates by sessionId and never throws so workout completion always stays rock-solid.
 */
export async function syncCompletedWorkoutToHealth(
  session: Pick<Session, 'id' | 'startedAt' | 'completedAt' | 'routineSnapshotName' | 'notes'>,
  loggedCount: number,
): Promise<{ synced: boolean; reason?: string }> {
  const pref = readHealthSyncPref()
  if (!pref.enabled) return { synced: false, reason: 'disabled' }
  if (pref.lastSyncedSessionId === session.id) return { synced: true, reason: 'duplicate' }

  const driver = activeDriver
  if (!driver) return { synced: false, reason: 'no-driver' }

  const payload = buildHealthWorkoutPayload(session, loggedCount)
  if (!payload) return { synced: false, reason: 'invalid-payload' }

  try {
    const res = await driver.writeStrengthWorkout(payload)
    if (res.written) {
      writeHealthSyncPref({
        lastSyncedAt: new Date().toISOString(),
        lastSyncedSessionId: session.id,
        lastError: null,
      })
      return { synced: true }
    }
    const storeName = healthStoreName(driver.platform)
    writeHealthSyncPref({ lastError: `Could not write workout to ${storeName}. Check permissions in Settings.` })
    return { synced: false, reason: 'not-written' }
  } catch {
    const storeName = healthStoreName(driver.platform)
    writeHealthSyncPref({ lastError: `Could not write workout to ${storeName}.` })
    return { synced: false, reason: 'error' }
  }
}

function getHealthSyncPlugin(): HealthSyncNativePlugin {
  if (!cachedPlugin) {
    cachedPlugin = registerPlugin<HealthSyncNativePlugin>('HealthSync')
  }
  return cachedPlugin
}

/** Creates the live Capacitor 9 driver backed by first-party `HealthSync` (HealthKit / Health Connect). */
export function createCapacitorHealthDriver(platform: 'ios' | 'android'): NativeHealthDriver {
  const plugin = getHealthSyncPlugin()
  return {
    platform,
    isAvailable: () => plugin.isAvailable(),
    checkPermission: async () => (await plugin.checkPermission()).status,
    requestPermission: async () => (await plugin.requestPermission()).status,
    writeStrengthWorkout: (payload) =>
      plugin.writeStrengthWorkout({
        sessionId: payload.sessionId,
        title: payload.title,
        startAtMs: payload.startAtMs,
        endAtMs: payload.endAtMs,
        durationSeconds: payload.durationSeconds,
        setCount: payload.setCount,
        ...(payload.notes ? { notes: payload.notes } : {}),
      }),
    openSettings: plugin.openSettings ? () => plugin.openSettings!() : undefined,
  }
}
