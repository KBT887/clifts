// Native Face ID / Touch ID / Android BiometricPrompt adapter plugging into src/lib/appLock.ts
// via setAppLockAdapter() without touching any UI component.

import type { AppLockAdapter, BiometricResult } from '../appLock'

export interface NativeBiometricAvailable {
  isAvailable: boolean
  biometryType: number
  strongBiometryIsAvailable?: boolean
}

export interface NativeBiometricLike {
  isAvailable: (options?: { useFallback: boolean }) => Promise<NativeBiometricAvailable>
  verifyIdentity: (options?: {
    reason?: string
    title?: string
    subtitle?: string
    description?: string
    negativeButtonText?: string
    useFallback?: boolean
    maxAttempts?: number
  }) => Promise<void>
}

// Numeric constants mirror BiometryType / BiometricAuthError from @capgo/capacitor-native-biometric
// so this module stays erasable-syntax-safe and adds zero runtime enum imports.
const BIOMETRY_TOUCH_ID = 1
const BIOMETRY_FACE_ID = 2
const BIOMETRY_FINGERPRINT = 3
const BIOMETRY_FACE_AUTH = 4
const BIOMETRY_IRIS_AUTH = 5

const ERR_USER_LOCKOUT = 2
const ERR_TEMP_LOCKOUT = 4
const CANCEL_CODES = new Set([11, 15, 16, 17])

export const NATIVE_BIOMETRIC_CREDENTIAL_ID = 'native-biometric'

export function labelForBiometryType(biometryType: number, platform: 'ios' | 'android' | 'web' = 'web'): string {
  switch (biometryType) {
    case BIOMETRY_FACE_ID:
      return 'Face ID'
    case BIOMETRY_TOUCH_ID:
      return 'Touch ID'
    case BIOMETRY_FINGERPRINT:
      return 'Fingerprint'
    case BIOMETRY_FACE_AUTH:
      return 'Face unlock'
    case BIOMETRY_IRIS_AUTH:
      return 'Iris unlock'
    default:
      return platform === 'ios' ? 'Face ID' : 'Biometrics'
  }
}

function extractErrorCode(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) return null
  const rec = err as { code?: unknown; message?: unknown }
  if (typeof rec.code === 'number') return rec.code
  if (typeof rec.code === 'string' && /^\d+$/.test(rec.code)) return Number(rec.code)
  return null
}

function mapVerifyError(err: unknown, context: 'enroll' | 'verify'): BiometricResult {
  const code = extractErrorCode(err)
  if (code !== null && CANCEL_CODES.has(code)) {
    return { ok: false, cancelled: true, message: 'Verification cancelled.' }
  }
  if (code === ERR_USER_LOCKOUT || code === ERR_TEMP_LOCKOUT) {
    return { ok: false, message: 'Biometrics temporarily locked. Use your passcode or device unlock.' }
  }
  const msg = err instanceof Error ? err.message : ''
  if (/cancel|abort/i.test(msg)) {
    return { ok: false, cancelled: true, message: 'Verification cancelled.' }
  }
  return {
    ok: false,
    message:
      context === 'enroll'
        ? 'Biometrics could not be enabled on this device.'
        : 'Biometric check failed. Try again or use your passcode.',
  }
}

/** Builds an AppLockAdapter backed by native iOS LocalAuthentication / Android BiometricPrompt. */
export function createNativeBiometricAdapter(
  plugin: NativeBiometricLike,
  platform: 'ios' | 'android' | 'web' = 'ios',
): AppLockAdapter {
  let detectedLabel = platform === 'ios' ? 'Face ID' : 'Biometrics'

  return {
    get label() {
      return detectedLabel
    },
    async isAvailable(): Promise<boolean> {
      try {
        const res = await plugin.isAvailable({ useFallback: false })
        if (!res.isAvailable || res.biometryType === 0) return false
        detectedLabel = labelForBiometryType(res.biometryType, platform)
        return true
      } catch {
        return false
      }
    },
    async enroll(): Promise<BiometricResult> {
      try {
        const avail = await plugin.isAvailable({ useFallback: false })
        if (!avail.isAvailable || avail.biometryType === 0) {
          return { ok: false, message: 'Set up biometrics in your device settings first.' }
        }
        detectedLabel = labelForBiometryType(avail.biometryType, platform)
        await plugin.verifyIdentity({
          reason: `Enable ${detectedLabel} lock for C' Lifts`,
          title: `Enable ${detectedLabel}`,
          subtitle: "C' Lifts",
          description: 'Protect your Body tab and workout log on this device.',
          negativeButtonText: 'Cancel',
          useFallback: false,
          maxAttempts: 3,
        })
        return { ok: true, credentialId: NATIVE_BIOMETRIC_CREDENTIAL_ID }
      } catch (err) {
        return mapVerifyError(err, 'enroll')
      }
    },
    async verify(): Promise<BiometricResult> {
      try {
        await plugin.verifyIdentity({
          reason: `Unlock C' Lifts with ${detectedLabel}`,
          title: "Unlock C' Lifts",
          subtitle: 'Verify to view your log and photos.',
          negativeButtonText: 'Use passcode',
          useFallback: false,
          maxAttempts: 3,
        })
        return { ok: true }
      } catch (err) {
        return mapVerifyError(err, 'verify')
      }
    },
  }
}
