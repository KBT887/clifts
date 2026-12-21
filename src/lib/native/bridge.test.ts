import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import capacitorConfig from '../../../capacitor.config'
import { getAppLockAdapter, isScopeLocked, markScopeUnlocked, resetLockMemoryState, setAppLockAdapter, writeAppLockConfig } from '../appLock'
import { hapticImpact, hapticNotification, hapticSelection, setHapticsDriver } from '../haptics'
import { createNativeBiometricAdapter, labelForBiometryType, NATIVE_BIOMETRIC_CREDENTIAL_ID, type NativeBiometricLike } from './biometric'
import { getNativePlatform, isNativeApp, setNativePlatformForTests } from './bridge'
import { bootstrapNativePlugins, dismissTopmostDialog } from './plugins'

describe('Capacitor config Guideline 4.2 contract', () => {
  it('bundles dist/ locally with zero server.url and expected bundle ID', () => {
    expect(capacitorConfig.appId).toBe('dev.ghostaistudio.clifts')
    expect(capacitorConfig.appName).toBe("C' Lifts")
    expect(capacitorConfig.webDir).toBe('dist')
    expect(capacitorConfig.server?.url).toBeUndefined()
  })
})

describe('native platform detection', () => {
  afterEach(() => {
    setNativePlatformForTests(null)
  })

  it('detects web, ios, and android safely', () => {
    expect(isNativeApp({})).toBe(false)
    expect(getNativePlatform({})).toBe('web')

    const iosHost = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } }
    expect(isNativeApp(iosHost)).toBe(true)
    expect(getNativePlatform(iosHost)).toBe('ios')

    const androidHost = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }
    expect(isNativeApp(androidHost)).toBe(true)
    expect(getNativePlatform(androidHost)).toBe('android')

    const brokenHost = {
      Capacitor: {
        isNativePlatform: () => {
          throw new Error('broken')
        },
      },
    }
    expect(isNativeApp(brokenHost)).toBe(false)
    expect(getNativePlatform(brokenHost)).toBe('web')
  })
})

describe('createNativeBiometricAdapter', () => {
  it('maps biometry types to human-readable labels', () => {
    expect(labelForBiometryType(2, 'ios')).toBe('Face ID')
    expect(labelForBiometryType(1, 'ios')).toBe('Touch ID')
    expect(labelForBiometryType(3, 'android')).toBe('Fingerprint')
    expect(labelForBiometryType(4, 'android')).toBe('Face unlock')
    expect(labelForBiometryType(5, 'android')).toBe('Iris unlock')
    expect(labelForBiometryType(6, 'android')).toBe('Biometrics')
  })

  it('enrolls and verifies cleanly and maps cancel/lockout error codes', async () => {
    const verifyIdentity = vi.fn<NativeBiometricLike['verifyIdentity']>().mockResolvedValue(undefined)
    const plugin: NativeBiometricLike = {
      isAvailable: vi.fn().mockResolvedValue({ isAvailable: true, biometryType: 2 }),
      verifyIdentity,
    }

    const adapter = createNativeBiometricAdapter(plugin, 'ios')
    expect(await adapter.isAvailable()).toBe(true)
    expect(adapter.label).toBe('Face ID')

    const enrolled = await adapter.enroll()
    expect(enrolled).toEqual({ ok: true, credentialId: NATIVE_BIOMETRIC_CREDENTIAL_ID })
    expect(await adapter.verify(NATIVE_BIOMETRIC_CREDENTIAL_ID)).toEqual({ ok: true })

    verifyIdentity.mockRejectedValueOnce({ code: 16 })
    expect(await adapter.verify(NATIVE_BIOMETRIC_CREDENTIAL_ID)).toEqual({
      ok: false,
      cancelled: true,
      message: 'Verification cancelled.',
    })

    verifyIdentity.mockRejectedValueOnce({ code: 2 })
    expect(await adapter.verify(NATIVE_BIOMETRIC_CREDENTIAL_ID)).toEqual({
      ok: false,
      message: 'Biometrics temporarily locked. Use your passcode or device unlock.',
    })
  })
})

describe('bootstrapNativePlugins', () => {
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
  })

  afterEach(() => {
    setAppLockAdapter(null)
    setHapticsDriver(null)
    resetLockMemoryState()
    store.clear()
  })

  it('wires haptics, native biometric AppLock, StatusBar, SplashScreen, appStateChange, and vault recovery', async () => {
    const haptics = {
      selectionChanged: vi.fn().mockResolvedValue(undefined),
      impact: vi.fn().mockResolvedValue(undefined),
      notification: vi.fn().mockResolvedValue(undefined),
    }
    const biometric: NativeBiometricLike = {
      isAvailable: vi.fn().mockResolvedValue({ isAvailable: true, biometryType: 3 }),
      verifyIdentity: vi.fn().mockResolvedValue(undefined),
    }
    const statusBar = {
      setStyle: vi.fn().mockResolvedValue(undefined),
      setBackgroundColor: vi.fn().mockResolvedValue(undefined),
    }
    const splashScreen = { hide: vi.fn().mockResolvedValue(undefined) }

    const listeners: Record<string, (payload: { isActive?: boolean; canGoBack?: boolean }) => void> = {}
    const minimizeApp = vi.fn().mockResolvedValue(undefined)
    const app = {
      addListener: vi.fn().mockImplementation(async (event: string, cb: (p: { isActive?: boolean }) => void) => {
        listeners[event] = cb
        return { remove: vi.fn().mockResolvedValue(undefined) }
      }),
      minimizeApp,
    }
    const onBackground = vi.fn()
    const onRecoverVault = vi.fn().mockResolvedValue(undefined)

    const teardown = await bootstrapNativePlugins({
      platform: 'android',
      haptics,
      biometric,
      statusBar,
      splashScreen,
      app,
      onBackground,
      onRecoverVault,
    })

    hapticSelection()
    hapticImpact('heavy')
    hapticNotification('success')
    expect(haptics.selectionChanged).toHaveBeenCalledTimes(1)
    expect(haptics.impact).toHaveBeenCalledWith({ style: 'HEAVY' })
    expect(haptics.notification).toHaveBeenCalledWith({ type: 'SUCCESS' })

    expect(await getAppLockAdapter().isAvailable()).toBe(true)
    expect(getAppLockAdapter().label).toBe('Fingerprint')
    expect(statusBar.setStyle).toHaveBeenCalledWith({ style: 'DARK' })
    expect(statusBar.setBackgroundColor).toHaveBeenCalledWith({ color: '#1C1D1F' })
    expect(onRecoverVault).toHaveBeenCalledTimes(1)
    expect(splashScreen.hide).toHaveBeenCalledWith({ fadeOutDuration: 180 })

    // App background triggers AppLock hide + vault flush; resume re-locks app with graceMs=0.
    writeAppLockConfig({ scope: 'app', graceMs: 0, credentialId: NATIVE_BIOMETRIC_CREDENTIAL_ID })
    markScopeUnlocked('app')
    expect(isScopeLocked('app')).toBe(false)
    listeners.appStateChange?.({ isActive: false })
    expect(onBackground).toHaveBeenCalledTimes(1)
    listeners.appStateChange?.({ isActive: true })
    expect(isScopeLocked('app')).toBe(true)

    // Android hardware back minimizes when no dialog is open.
    listeners.backButton?.({ canGoBack: false })
    expect(minimizeApp).toHaveBeenCalledTimes(1)

    teardown()
  })

  it('dismissTopmostDialog closes only the last open dialog', () => {
    const close1 = vi.fn()
    const close2 = vi.fn()
    const fakeDoc = {
      querySelectorAll: () => [{ close: close1 }, { close: close2 }],
    } as unknown as Document
    expect(dismissTopmostDialog(fakeDoc)).toBe(true)
    expect(close1).not.toHaveBeenCalled()
    expect(close2).toHaveBeenCalledTimes(1)
  })

  const fakeDialog = (onCancel?: (e: Event) => void) => {
    const target = new EventTarget()
    const dialog = Object.assign(target, {
      open: true,
      close: vi.fn(() => {
        dialog.open = false
      }),
    })
    if (onCancel) target.addEventListener('cancel', onCancel)
    return dialog
  }
  const docOf = (...dialogs: unknown[]) => ({ querySelectorAll: () => dialogs.filter((d) => (d as { open: boolean }).open) }) as unknown as Document

  it('dismissTopmostDialog sends a cancelable cancel first and closes when nobody prevents it', () => {
    const seen: Event[] = []
    const under = fakeDialog()
    const top = fakeDialog((e) => seen.push(e))
    expect(dismissTopmostDialog(docOf(under, top))).toBe(true)
    expect(seen).toHaveLength(1)
    expect(seen[0].type).toBe('cancel')
    expect(seen[0].cancelable).toBe(true)
    expect(top.close).toHaveBeenCalledTimes(1)
    expect(under.close).not.toHaveBeenCalled()
  })

  it('dismissTopmostDialog leaves the dialog open when its cancel handler prevents it', () => {
    let inner = true
    const top = fakeDialog((e) => {
      // e.g. the Form Guide closes its details drawer before the guide itself.
      e.preventDefault()
      inner = false
    })
    expect(dismissTopmostDialog(docOf(top))).toBe(true)
    expect(inner).toBe(false)
    expect(top.close).not.toHaveBeenCalled()
    expect(top.open).toBe(true)
  })

  it('dismissTopmostDialog does not close twice when the cancel handler already closed it', () => {
    const top = fakeDialog(() => top.close())
    expect(dismissTopmostDialog(docOf(top))).toBe(true)
    expect(top.close).toHaveBeenCalledTimes(1)
  })

  it('dismissTopmostDialog reports false with no open dialog', () => {
    expect(dismissTopmostDialog(docOf())).toBe(false)
  })
})
