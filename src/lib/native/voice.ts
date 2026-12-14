// Opt-in native on-device voice set logging bridge.
// Imported strictly inside native builds (__NATIVE_SHELL__ === true) and unit tests;
// tree-shaken to 0 bytes in Web PWA builds.
// Off by default, never listens automatically, prefers on-device speech recognition,
// and always passes transcripts through parseVoiceSet + 1-tap confirmation UI.

import { registerPlugin } from '@capacitor/core'

export const VOICE_LOGGING_STORAGE_KEY = 'clifts.nativeVoice.v1'
export const VOICE_PREF_CHANGE_EVENT = 'clifts-voice-pref-change'

export type VoicePermissionState = 'granted' | 'denied' | 'prompt' | 'unavailable'
export type VoiceListeningState = 'idle' | 'listening'

export interface VoiceAvailability {
  available: boolean
  onDeviceSupported: boolean
  reason?: string
}

export interface VoiceTranscriptEvent {
  transcript: string
  isFinal: boolean
}

export interface NativeVoiceDriver {
  isAvailable: () => Promise<VoiceAvailability>
  checkPermission: () => Promise<VoicePermissionState>
  requestPermission: () => Promise<VoicePermissionState>
  start: (opts?: { language?: string; preferOnDevice?: boolean }) => Promise<{ started: boolean; onDevice?: boolean }>
  stop: () => Promise<void>
  addTranscriptListener: (cb: (ev: VoiceTranscriptEvent) => void) => Promise<() => void>
  addStateListener: (cb: (state: VoiceListeningState) => void) => Promise<() => void>
  addErrorListener: (cb: (message: string) => void) => Promise<() => void>
}

export interface VoiceSetNativePlugin {
  isAvailable: () => Promise<VoiceAvailability>
  checkPermission: () => Promise<{ status: VoicePermissionState }>
  requestPermission: () => Promise<{ status: VoicePermissionState }>
  start: (opts?: { language?: string; preferOnDevice?: boolean }) => Promise<{ started: boolean; onDevice?: boolean }>
  stop: () => Promise<void>
  addListener: (
    eventName: 'voicePartial' | 'voiceFinal' | 'voiceState' | 'voiceError',
    listenerFunc: (payload: { transcript?: string; state?: VoiceListeningState; message?: string }) => void,
  ) => Promise<{ remove: () => Promise<void> }>
}

export interface VoiceToggleResult {
  ok: boolean
  enabled: boolean
  status: VoicePermissionState
  onDeviceSupported: boolean
  message: string
}

let activeDriver: NativeVoiceDriver | null = null
let cachedPlugin: VoiceSetNativePlugin | null = null

export function setVoiceDriver(driver: NativeVoiceDriver | null): void {
  activeDriver = driver
}

export function getVoiceDriver(): NativeVoiceDriver | null {
  return activeDriver
}

function notifyPrefChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(VOICE_PREF_CHANGE_EVENT))
  }
}

export function isVoiceLoggingEnabled(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(VOICE_LOGGING_STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw) as { enabled?: boolean }
    return parsed.enabled === true
  } catch {
    return false
  }
}

export function writeVoiceLoggingEnabled(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(VOICE_LOGGING_STORAGE_KEY, JSON.stringify({ enabled }))
  } catch {
    // Non-fatal.
  }
  notifyPrefChange()
}

export function clearVoiceLoggingPref(): void {
  try {
    globalThis.localStorage?.removeItem(VOICE_LOGGING_STORAGE_KEY)
  } catch {
    // Non-fatal.
  }
  notifyPrefChange()
}

export function resetVoiceLoggingForTests(): void {
  activeDriver = null
  clearVoiceLoggingPref()
}

export async function checkVoiceAvailability(): Promise<VoiceAvailability & { permission: VoicePermissionState }> {
  const driver = activeDriver
  if (!driver) {
    return { available: false, onDeviceSupported: false, reason: 'Voice logging is available in the iOS and Android apps.', permission: 'unavailable' }
  }
  try {
    const avail = await driver.isAvailable()
    if (!avail.available) return { ...avail, permission: 'unavailable' }
    const permission = await driver.checkPermission()
    return { ...avail, permission }
  } catch {
    return { available: false, onDeviceSupported: false, reason: 'Speech recognition is unavailable on this device.', permission: 'unavailable' }
  }
}

/** Opts into tap-to-speak voice set logging after verifying availability and mic/speech permission. */
export async function enableVoiceLogging(): Promise<VoiceToggleResult> {
  const driver = activeDriver
  if (!driver) {
    return {
      ok: false,
      enabled: false,
      status: 'unavailable',
      onDeviceSupported: false,
      message: 'Voice set logging is available in the iOS and Android apps.',
    }
  }
  try {
    const avail = await driver.isAvailable()
    if (!avail.available) {
      writeVoiceLoggingEnabled(false)
      return {
        ok: false,
        enabled: false,
        status: 'unavailable',
        onDeviceSupported: false,
        message: avail.reason ?? 'Speech recognition is not available on this device.',
      }
    }
    const status = await driver.requestPermission()
    if (status === 'granted') {
      writeVoiceLoggingEnabled(true)
      return {
        ok: true,
        enabled: true,
        status,
        onDeviceSupported: avail.onDeviceSupported,
        message: avail.onDeviceSupported
          ? 'On-device voice logging enabled. Tap the mic on any active set to speak.'
          : 'Voice logging enabled. Tap the mic on any active set to speak.',
      }
    }
    writeVoiceLoggingEnabled(false)
    return {
      ok: false,
      enabled: false,
      status,
      onDeviceSupported: avail.onDeviceSupported,
      message: 'Microphone or speech recognition permission was not granted.',
    }
  } catch {
    writeVoiceLoggingEnabled(false)
    return {
      ok: false,
      enabled: false,
      status: 'denied',
      onDeviceSupported: false,
      message: 'Could not request speech permission right now.',
    }
  }
}

export function disableVoiceLogging(): void {
  writeVoiceLoggingEnabled(false)
  void activeDriver?.stop().catch(() => {})
}

function getVoiceSetPlugin(): VoiceSetNativePlugin {
  if (!cachedPlugin) {
    cachedPlugin = registerPlugin<VoiceSetNativePlugin>('VoiceSet')
  }
  return cachedPlugin
}

/** Creates the live Capacitor 9 driver backed by first-party `VoiceSet` (iOS SFSpeechRecognizer / Android SpeechRecognizer). */
export function createCapacitorVoiceDriver(): NativeVoiceDriver {
  const plugin = getVoiceSetPlugin()
  return {
    isAvailable: () => plugin.isAvailable(),
    checkPermission: async () => (await plugin.checkPermission()).status,
    requestPermission: async () => (await plugin.requestPermission()).status,
    start: (opts) => plugin.start({ preferOnDevice: true, ...opts }),
    stop: () => plugin.stop(),
    async addTranscriptListener(cb) {
      const [h1, h2] = await Promise.all([
        plugin.addListener('voicePartial', (p) => {
          if (typeof p.transcript === 'string') cb({ transcript: p.transcript, isFinal: false })
        }),
        plugin.addListener('voiceFinal', (p) => {
          if (typeof p.transcript === 'string') cb({ transcript: p.transcript, isFinal: true })
        }),
      ])
      return () => {
        void h1.remove().catch(() => {})
        void h2.remove().catch(() => {})
      }
    },
    async addStateListener(cb) {
      const h = await plugin.addListener('voiceState', (p) => {
        if (p.state === 'listening' || p.state === 'idle') cb(p.state)
      })
      return () => void h.remove().catch(() => {})
    },
    async addErrorListener(cb) {
      const h = await plugin.addListener('voiceError', (p) => {
        if (typeof p.message === 'string' && p.message) cb(p.message)
      })
      return () => void h.remove().catch(() => {})
    },
  }
}
