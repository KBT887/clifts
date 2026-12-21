// Native Capacitor plugin bootstrapper (haptics, Face ID / BiometricPrompt, StatusBar,
// SplashScreen, App lifecycle, and iOS WKWebView durability vault).
// Imported only inside native builds (__NATIVE_SHELL__ === true) and unit tests.

import { applyAppVisible, recordAppHidden, setAppLockAdapter } from '../appLock'
import { setHapticsDriver } from '../haptics'
import { createNativeBiometricAdapter, type NativeBiometricLike } from './biometric'
import { createCapacitorCameraDriver, setCameraDriver, type NativeCameraDriver } from './camera'
import { createCapacitorHealthDriver, setHealthDriver, type NativeHealthDriver } from './health'
import {
  createCapacitorRestTimerDriver,
  handleNativeRestUrlOrAction,
  setRestTimerDriver,
  type NativeRestTimerDriver,
} from './restNotifications'
import { createCapacitorVoiceDriver, setVoiceDriver, type NativeVoiceDriver } from './voice'

export interface NativePluginBundle {
  platform: 'ios' | 'android'
  haptics?: {
    selectionChanged: () => Promise<void>
    impact: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>
    notification: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>
  }
  biometric?: NativeBiometricLike
  statusBar?: {
    setStyle: (opts: { style: 'DARK' | 'LIGHT' }) => Promise<void>
    setBackgroundColor?: (opts: { color: string }) => Promise<void>
  }
  splashScreen?: {
    hide: (opts?: { fadeOutDuration?: number }) => Promise<void>
  }
  app?: {
    addListener: (
      event: 'appStateChange' | 'backButton' | 'appUrlOpen',
      cb: (payload: { isActive?: boolean; canGoBack?: boolean; url?: string }) => void,
    ) => Promise<{ remove: () => Promise<void> }>
    minimizeApp?: () => Promise<void>
  }
  restTimer?: NativeRestTimerDriver
  health?: NativeHealthDriver
  camera?: NativeCameraDriver
  voice?: NativeVoiceDriver
  onBackground?: () => void
  onRecoverVault?: () => Promise<void>
}

const IMPACT_MAP = { light: 'LIGHT', medium: 'MEDIUM', heavy: 'HEAVY' } as const
const NOTIFY_MAP = { success: 'SUCCESS', warning: 'WARNING', error: 'ERROR' } as const

function syncStatusBarTheme(statusBar: NonNullable<NativePluginBundle['statusBar']>, platform: 'ios' | 'android'): void {
  const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'dark'
  const isLight = theme === 'light'
  // Capacitor StatusBar Style.Dark = light text for dark bg; Style.Light = dark text for light bg.
  void statusBar.setStyle({ style: isLight ? 'LIGHT' : 'DARK' }).catch(() => {})
  if (platform === 'android' && statusBar.setBackgroundColor) {
    void statusBar.setBackgroundColor({ color: isLight ? '#E3E4E1' : '#1C1D1F' }).catch(() => {})
  }
}

/**
 * Android back on the topmost open <dialog>, handled like Escape: it first gets a cancelable `cancel`
 * event so its own back logic runs (e.g. the Form Guide closes its details drawer first, the update
 * screen refuses), and it is closed only when no handler prevented that. Returns true when a dialog
 * was there to take the back press.
 */
export function dismissTopmostDialog(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false
  const dialogs = Array.from(doc.querySelectorAll('dialog[open]')) as HTMLDialogElement[]
  const top = dialogs[dialogs.length - 1]
  if (!top) return false
  const proceed = typeof top.dispatchEvent === 'function' && typeof Event === 'function' ? top.dispatchEvent(new Event('cancel', { cancelable: true })) : true
  // A cancel handler may already have closed it; closing twice would fire a second close event.
  if (proceed && top.open !== false) top.close()
  return true
}

/** Wires injected native Capacitor plugins into C' Lifts' haptics, AppLock, theme, lifecycle, and durability vault. */
export async function bootstrapNativePlugins(bundle: NativePluginBundle): Promise<() => void> {
  const cleanups: (() => void)[] = []

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.native = bundle.platform
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('appinstalled'))
  }

  if (bundle.haptics) {
    const h = bundle.haptics
    setHapticsDriver({
      selection: () => h.selectionChanged(),
      impact: (style) => h.impact({ style: IMPACT_MAP[style] }),
      notification: (type) => h.notification({ type: NOTIFY_MAP[type] }),
    })
    cleanups.push(() => setHapticsDriver(null))
  }

  if (bundle.biometric) {
    const adapter = createNativeBiometricAdapter(bundle.biometric, bundle.platform)
    setAppLockAdapter(adapter)
    void adapter.isAvailable().catch(() => {})
    cleanups.push(() => setAppLockAdapter(null))
  }

  if (bundle.statusBar) {
    const sb = bundle.statusBar
    syncStatusBarTheme(sb, bundle.platform)
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      const obs = new MutationObserver(() => syncStatusBarTheme(sb, bundle.platform))
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      cleanups.push(() => obs.disconnect())
    }
  }

  if (bundle.app) {
    const appPlugin = bundle.app
    const stateHandle = await appPlugin.addListener('appStateChange', ({ isActive }) => {
      if (isActive === false) {
        recordAppHidden()
        bundle.onBackground?.()
      } else if (isActive === true) {
        applyAppVisible()
      }
    })
    cleanups.push(() => void stateHandle.remove().catch(() => {}))

    try {
      const urlHandle = await appPlugin.addListener('appUrlOpen', ({ url }) => {
        if (url) handleNativeRestUrlOrAction(null, url, 'deep-link')
      })
      cleanups.push(() => void urlHandle.remove().catch(() => {}))
    } catch {
      // Optional listener when host app double omits appUrlOpen.
    }

    if (bundle.platform === 'android') {
      const backHandle = await appPlugin.addListener('backButton', () => {
        if (dismissTopmostDialog()) return
        if (typeof location !== 'undefined' && location.hash) {
          history.back()
          return
        }
        void appPlugin.minimizeApp?.().catch(() => {})
      })
      cleanups.push(() => void backHandle.remove().catch(() => {}))
    }
  }

  if (bundle.restTimer) {
    await setRestTimerDriver(bundle.restTimer)
    cleanups.push(() => {
      void setRestTimerDriver(null)
    })
  }

  if (bundle.health) {
    setHealthDriver(bundle.health)
    cleanups.push(() => setHealthDriver(null))
  }

  if (bundle.camera) {
    setCameraDriver(bundle.camera)
    cleanups.push(() => setCameraDriver(null))
  }

  if (bundle.voice) {
    setVoiceDriver(bundle.voice)
    cleanups.push(() => setVoiceDriver(null))
  }

  if (bundle.onRecoverVault) {
    await bundle.onRecoverVault().catch(() => {})
  }

  if (bundle.splashScreen) {
    void bundle.splashScreen.hide({ fadeOutDuration: 180 }).catch(() => {})
  }

  return () => {
    for (const fn of cleanups) fn()
  }
}

/** Loads real Capacitor runtime plugins and wires them into the app (native builds only). */
export async function loadAndBootstrapCapacitor(platform: 'ios' | 'android'): Promise<void> {
  const [{ Haptics }, { StatusBar }, { SplashScreen }, { App }, { NativeBiometric }, vaultMod] = await Promise.all([
    import('@capacitor/haptics'),
    import('@capacitor/status-bar'),
    import('@capacitor/splash-screen'),
    import('@capacitor/app'),
    import('@capgo/capacitor-native-biometric'),
    import('./vault'),
  ])

  const [fsDriver, restDriver, cameraDriver] = await Promise.all([
    vaultMod.createCapacitorVaultDriver(),
    createCapacitorRestTimerDriver(platform),
    createCapacitorCameraDriver(),
  ])
  const healthDriver = createCapacitorHealthDriver(platform)
  const voiceDriver = createCapacitorVoiceDriver()
  vaultMod.setVaultDriver(fsDriver)

  await bootstrapNativePlugins({
    platform,
    haptics: {
      selectionChanged: () => Haptics.selectionChanged(),
      impact: ({ style }) => Haptics.impact({ style: style as never }),
      notification: ({ type }) => Haptics.notification({ type: type as never }),
    },
    biometric: NativeBiometric,
    statusBar: {
      setStyle: ({ style }) => StatusBar.setStyle({ style: style as never }),
      setBackgroundColor: (opts) => StatusBar.setBackgroundColor(opts),
    },
    splashScreen: SplashScreen,
    app: {
      addListener: (event, cb) => App.addListener(event as never, cb as never),
      minimizeApp: () => App.minimizeApp(),
    },
    restTimer: restDriver,
    health: healthDriver,
    camera: cameraDriver,
    voice: voiceDriver,
    onBackground: () => {
      void vaultMod.mirrorVaultNow('background').catch(() => {})
    },
    onRecoverVault: async () => {
      await vaultMod.recoverVaultIfEvicted()
    },
  })
}
