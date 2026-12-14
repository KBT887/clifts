import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildHealthWorkoutPayload, MAX_HEALTH_WORKOUT_SECONDS, MIN_HEALTH_WORKOUT_SECONDS } from './healthPayload'
import {
  clearHealthSyncPref,
  disableHealthSync,
  enableHealthSync,
  getHealthDriver,
  readHealthSyncPref,
  resetHealthSyncForTests,
  setHealthDriver,
  syncCompletedWorkoutToHealth,
  type NativeHealthDriver,
} from './health'
import { captureNativeProgressPhoto, getCameraDriver, setCameraDriver, type NativeCameraDriver } from './camera'
import {
  checkVoiceAvailability,
  disableVoiceLogging,
  enableVoiceLogging,
  getVoiceDriver,
  isVoiceLoggingEnabled,
  resetVoiceLoggingForTests,
  type NativeVoiceDriver,
} from './voice'
import { bootstrapNativePlugins } from './plugins'

describe('healthPayload pure builder', () => {
  it('builds exact strength workout payload with zero invented calories or heart rate', () => {
    const payload = buildHealthWorkoutPayload(
      {
        id: 'sess_123',
        startedAt: '2026-12-14T15:00:00.000Z',
        completedAt: '2026-12-14T15:48:30.000Z',
        routineSnapshotName: 'Upper A',
        notes: 'Solid bar speed',
      },
      14,
    )
    expect(payload).toEqual({
      sessionId: 'sess_123',
      title: 'Upper A',
      startedAt: '2026-12-14T15:00:00.000Z',
      completedAt: '2026-12-14T15:48:30.000Z',
      startAtMs: Date.parse('2026-12-14T15:00:00.000Z'),
      endAtMs: Date.parse('2026-12-14T15:48:30.000Z'),
      durationSeconds: 2910,
      setCount: 14,
      activityType: 'traditionalStrengthTraining',
      notes: 'Solid bar speed',
    })
    expect('calories' in (payload as unknown as Record<string, unknown>)).toBe(false)
    expect('heartRate' in (payload as unknown as Record<string, unknown>)).toBe(false)
  })

  it('clamps ultra-short or overly long workouts and rejects 0-set or invalid timestamps', () => {
    const shortPayload = buildHealthWorkoutPayload(
      {
        id: 'sess_short',
        startedAt: '2026-12-14T15:00:00.000Z',
        completedAt: '2026-12-14T15:00:12.000Z',
        routineSnapshotName: '  ',
        notes: '',
      },
      3,
    )
    expect(shortPayload?.durationSeconds).toBe(MIN_HEALTH_WORKOUT_SECONDS)
    expect(shortPayload?.title).toBe("C' Lifts strength session")

    const longPayload = buildHealthWorkoutPayload(
      {
        id: 'sess_long',
        startedAt: '2026-12-14T00:00:00.000Z',
        completedAt: '2026-12-15T06:00:00.000Z',
        routineSnapshotName: 'Marathon',
        notes: '',
      },
      10,
    )
    expect(longPayload?.durationSeconds).toBe(MAX_HEALTH_WORKOUT_SECONDS)

    expect(
      buildHealthWorkoutPayload(
        { id: 'sess_0', startedAt: '2026-12-14T15:00:00.000Z', completedAt: '2026-12-14T15:30:00.000Z', routineSnapshotName: 'Upper A', notes: '' },
        0,
      ),
    ).toBeNull()
    expect(
      buildHealthWorkoutPayload(
        { id: 'sess_bad', startedAt: 'bad-iso', completedAt: '2026-12-14T15:30:00.000Z', routineSnapshotName: 'Upper A', notes: '' },
        5,
      ),
    ).toBeNull()
  })
})

describe('opt-in Apple Health / Health Connect sync', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
      },
      configurable: true,
    })
    resetHealthSyncForTests()
  })

  afterEach(() => {
    resetHealthSyncForTests()
    store.clear()
  })

  it('defaults to off, requests permission only on opt-in, deduplicates session writes, and clears cleanly', async () => {
    const writeStrengthWorkout = vi.fn<NativeHealthDriver['writeStrengthWorkout']>().mockResolvedValue({ written: true, recordId: 'hk-1' })
    const requestPermission = vi.fn<NativeHealthDriver['requestPermission']>().mockResolvedValue('granted')
    const driver: NativeHealthDriver = {
      platform: 'ios',
      isAvailable: vi.fn().mockResolvedValue({ available: true }),
      checkPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission,
      writeStrengthWorkout,
    }
    setHealthDriver(driver)

    expect(readHealthSyncPref().enabled).toBe(false)
    const sampleSession = {
      id: 'sess_health_1',
      startedAt: '2026-12-14T16:00:00.000Z',
      completedAt: '2026-12-14T16:40:00.000Z',
      routineSnapshotName: 'Push Day',
      notes: '',
    }

    // Never writes while opted out.
    expect(await syncCompletedWorkoutToHealth(sampleSession, 12)).toEqual({ synced: false, reason: 'disabled' })
    expect(writeStrengthWorkout).not.toHaveBeenCalled()
    expect(requestPermission).not.toHaveBeenCalled()

    // Opt-in requests write-only permission and enables sync.
    const enabled = await enableHealthSync()
    expect(enabled.ok).toBe(true)
    expect(enabled.enabled).toBe(true)
    expect(readHealthSyncPref().enabled).toBe(true)

    // First workout write succeeds; duplicate sessionId is skipped idempotently.
    expect(await syncCompletedWorkoutToHealth(sampleSession, 12)).toEqual({ synced: true })
    expect(writeStrengthWorkout).toHaveBeenCalledTimes(1)
    expect(await syncCompletedWorkoutToHealth(sampleSession, 12)).toEqual({ synced: true, reason: 'duplicate' })
    expect(writeStrengthWorkout).toHaveBeenCalledTimes(1)
    expect(readHealthSyncPref().lastSyncedAt).not.toBeNull()

    disableHealthSync()
    expect(readHealthSyncPref().enabled).toBe(false)
    clearHealthSyncPref()
    expect(readHealthSyncPref().lastSyncedAt).toBeNull()
  })

  it('stays disabled when permission is denied or Health Connect is unavailable', async () => {
    setHealthDriver({
      platform: 'android',
      isAvailable: vi.fn().mockResolvedValue({ available: true }),
      checkPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('denied'),
      writeStrengthWorkout: vi.fn(),
    })
    const denied = await enableHealthSync()
    expect(denied.ok).toBe(false)
    expect(denied.enabled).toBe(false)
    expect(readHealthSyncPref().enabled).toBe(false)

    setHealthDriver({
      platform: 'android',
      isAvailable: vi.fn().mockResolvedValue({ available: false, reason: 'Install Health Connect.' }),
      checkPermission: vi.fn().mockResolvedValue('unavailable'),
      requestPermission: vi.fn(),
      writeStrengthWorkout: vi.fn(),
    })
    const unavail = await enableHealthSync()
    expect(unavail.ok).toBe(false)
    expect(unavail.message).toContain('Install Health Connect')
  })
})

describe('native camera progress photo bridge', () => {
  afterEach(() => {
    setCameraDriver(null)
  })

  it('converts native webPath or base64 thumbnail into a File and maps cancel/denied/simulator errors', async () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    const driver: NativeCameraDriver = {
      takePhoto: vi.fn().mockResolvedValue({ webPath: 'capacitor://localhost/_capacitor_file_/photo.jpg' }),
      chooseFromGallery: vi.fn().mockResolvedValue({ thumbnail: btoa('fake-jpeg') }),
      fetchBlob: vi.fn().mockResolvedValue(new Blob([jpegBytes], { type: 'image/jpeg' })),
    }
    setCameraDriver(driver)

    const camRes = await captureNativeProgressPhoto('camera')
    expect(camRes.status).toBe('ok')
    if (camRes.status === 'ok') {
      expect(camRes.file.name).toBe('clifts-progress-photo.jpg')
      expect(camRes.file.size).toBe(4)
    }

    const galRes = await captureNativeProgressPhoto('gallery')
    expect(galRes.status).toBe('ok')

    vi.mocked(driver.takePhoto).mockRejectedValueOnce({ code: 'OS-PLUG-CAMR-0006', message: 'User cancelled' })
    expect(await captureNativeProgressPhoto('camera')).toEqual({ status: 'cancelled' })

    vi.mocked(driver.takePhoto).mockRejectedValueOnce({ code: 'OS-PLUG-CAMR-0003', message: 'Permission denied' })
    const denied = await captureNativeProgressPhoto('camera')
    expect(denied.status).toBe('error')
    if (denied.status === 'error') expect(denied.message).toContain('Camera access is turned off')

    vi.mocked(driver.takePhoto).mockRejectedValueOnce({ message: 'Camera not available while running in Simulator' })
    const sim = await captureNativeProgressPhoto('camera')
    expect(sim.status).toBe('error')
    if (sim.status === 'error') expect(sim.message).toContain('Choose photo')
  })
})

describe('opt-in native voice set logging & bootstrap wiring', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
      },
      configurable: true,
    })
    resetVoiceLoggingForTests()
  })

  afterEach(() => {
    resetVoiceLoggingForTests()
    setHealthDriver(null)
    setCameraDriver(null)
    store.clear()
  })

  it('defaults to off, enables on granted permission, stops cleanly on disable, and wires through bootstrapNativePlugins', async () => {
    const stop = vi.fn().mockResolvedValue(undefined)
    const voiceDriver: NativeVoiceDriver = {
      isAvailable: vi.fn().mockResolvedValue({ available: true, onDeviceSupported: true }),
      checkPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
      start: vi.fn().mockResolvedValue({ started: true, onDevice: true }),
      stop,
      addTranscriptListener: vi.fn().mockResolvedValue(() => {}),
      addStateListener: vi.fn().mockResolvedValue(() => {}),
      addErrorListener: vi.fn().mockResolvedValue(() => {}),
    }
    const healthDriver: NativeHealthDriver = {
      platform: 'ios',
      isAvailable: vi.fn().mockResolvedValue({ available: true }),
      checkPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
      writeStrengthWorkout: vi.fn().mockResolvedValue({ written: true }),
    }
    const cameraDriver: NativeCameraDriver = {
      takePhoto: vi.fn().mockResolvedValue({}),
      chooseFromGallery: vi.fn().mockResolvedValue(null),
    }

    const teardown = await bootstrapNativePlugins({
      platform: 'ios',
      health: healthDriver,
      camera: cameraDriver,
      voice: voiceDriver,
    })

    expect(getHealthDriver()).toBe(healthDriver)
    expect(getCameraDriver()).toBe(cameraDriver)
    expect(getVoiceDriver()).toBe(voiceDriver)
    expect(isVoiceLoggingEnabled()).toBe(false)

    const avail = await checkVoiceAvailability()
    expect(avail).toMatchObject({ available: true, onDeviceSupported: true, permission: 'prompt' })

    const res = await enableVoiceLogging()
    expect(res.ok).toBe(true)
    expect(res.onDeviceSupported).toBe(true)
    expect(isVoiceLoggingEnabled()).toBe(true)

    disableVoiceLogging()
    expect(isVoiceLoggingEnabled()).toBe(false)
    expect(stop).toHaveBeenCalledTimes(1)

    teardown()
    expect(getHealthDriver()).toBeNull()
    expect(getCameraDriver()).toBeNull()
    expect(getVoiceDriver()).toBeNull()
  })
})
