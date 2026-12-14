import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const IS_NATIVE_BUILD = process.env.E2E_NATIVE === '1'
const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function makeExifJpegDataUrl(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1800
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#2E8B4F'
    ctx.fillRect(0, 0, 2400, 1800)
    ctx.fillStyle = '#F5F5F2'
    ctx.fillRect(100, 100, 500, 500)
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.9))
    const jpeg = new Uint8Array(await blob.arrayBuffer())
    // Splice real APP1 Exif\0\0 Orientation=6 block after SOI so we prove EXIF stripping runs on native camera captures.
    // prettier-ignore
    const app1 = [
      0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
      0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 6, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00,
    ]
    const combined = new Uint8Array(jpeg.length + app1.length)
    combined.set(jpeg.slice(0, 2), 0)
    combined.set(app1, 2)
    combined.set(jpeg.slice(2), 2 + app1.length)
    let bin = ''
    for (let i = 0; i < combined.length; i += 0x8000) {
      bin += String.fromCharCode(...combined.subarray(i, i + 0x8000))
    }
    return `data:image/jpeg;base64,${btoa(bin)}`
  })
}

test('Web PWA stays strictly isolated from native Health, Camera, and Voice modules', async ({ page }) => {
  test.skip(IS_NATIVE_BUILD, 'Web PWA isolation check runs against standard web build')
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  // Settings has no native Health & voice section on Web PWA.
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await expect(settings.getByTestId('native-health-voice-section')).toHaveCount(0)
  await settings.getByRole('button', { name: 'Close' }).click()

  // Body -> Measurements -> Photos keeps standard <input type="file"> on Web PWA.
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByTestId('photo-file')).toHaveCount(1)
  await expect(page.getByTestId('native-take-photo')).toHaveCount(0)

  // Live session has no voice mic control on Web PWA.
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(page.getByTestId('voice-mic-button')).toHaveCount(0)
})

test('Native shell: Apple Health opt-in write-back, EXIF-stripped camera capture, and voice set logging confirmation', async ({ page }) => {
  test.skip(!IS_NATIVE_BUILD, 'Runs against native bundle (E2E_NATIVE=1)')
  await page.setViewportSize({ width: 390, height: 844 })

  // Install a realistic Capacitor 9 native bridge mock before app boot so registerPlugin() dispatches natively.
  await page.addInitScript(() => {
    const listeners = new Map<string, Map<string, (data: unknown) => void>>()
    const vaultFiles = new Map<string, string>()
    const healthWrites: unknown[] = []
    let healthPermission = 'prompt'
    let voicePermission = 'prompt'
    let nextCbId = 1
    let cameraDataUrl = ''

    const emit = (plugin: string, event: string, data: unknown) => {
      const bucket = listeners.get(`${plugin}:${event}`)
      if (!bucket) return
      for (const fn of bucket.values()) fn(data)
    }

    ;(window as unknown as Record<string, unknown>).__CLIFTS_SIM__ = {
      healthWrites,
      setCameraDataUrl: (url: string) => {
        cameraDataUrl = url
      },
      emitVoice: (event: 'voicePartial' | 'voiceFinal' | 'voiceState' | 'voiceError', payload: unknown) => {
        emit('VoiceSet', event, payload)
      },
    }

    const header = (name: string, promiseMethods: string[], callbackMethods: string[] = []) => ({
      name,
      methods: [
        ...promiseMethods.map((m) => ({ name: m, rtype: 'promise' })),
        ...callbackMethods.map((m) => ({ name: m, rtype: 'callback' })),
      ],
    })

    const PluginHeaders = [
      header('Haptics', ['selectionChanged', 'impact', 'notification']),
      header('StatusBar', ['setStyle', 'setBackgroundColor']),
      header('SplashScreen', ['hide']),
      header('App', ['minimizeApp', 'removeListener'], ['addListener']),
      header('NativeBiometric', ['isAvailable', 'verifyIdentity']),
      header('Filesystem', ['mkdir', 'readFile', 'writeFile', 'rename', 'deleteFile', 'readdir', 'stat']),
      header('LocalNotifications', ['checkPermissions', 'requestPermissions', 'registerActionTypes', 'createChannel', 'schedule', 'cancel', 'removeDeliveredNotifications', 'removeListener'], ['addListener']),
      header('RestTimerLive', ['isSupported', 'startOrUpdate', 'end', 'consumePendingAction', 'removeListener'], ['addListener']),
      header('HealthSync', ['isAvailable', 'checkPermission', 'requestPermission', 'writeStrengthWorkout', 'openSettings']),
      header('Camera', ['takePhoto', 'chooseFromGallery', 'checkPermissions', 'requestPermissions']),
      header('VoiceSet', ['isAvailable', 'checkPermission', 'requestPermission', 'start', 'stop', 'removeListener'], ['addListener']),
    ]

    const nativePromise = async (plugin: string, method: string, options: Record<string, unknown> = {}) => {
      if (plugin === 'NativeBiometric') {
        if (method === 'isAvailable') return { isAvailable: true, biometryType: 2 }
        return {}
      }
      if (plugin === 'Filesystem') {
        const path = String(options.path ?? '')
        if (method === 'mkdir') return {}
        if (method === 'writeFile') {
          vaultFiles.set(path, String(options.data ?? ''))
          return { uri: path }
        }
        if (method === 'readFile') {
          if (!vaultFiles.has(path)) throw new Error('ENOENT')
          return { data: vaultFiles.get(path) }
        }
        if (method === 'rename') {
          const from = String(options.from ?? '')
          const to = String(options.to ?? '')
          vaultFiles.set(to, vaultFiles.get(from) ?? '')
          vaultFiles.delete(from)
          return {}
        }
        if (method === 'deleteFile') {
          vaultFiles.delete(path)
          return {}
        }
        if (method === 'stat') {
          if (!vaultFiles.has(path)) throw new Error('ENOENT')
          return { type: 'file', size: (vaultFiles.get(path) ?? '').length }
        }
        if (method === 'readdir') return { files: [] }
      }
      if (plugin === 'LocalNotifications') {
        if (method === 'checkPermissions' || method === 'requestPermissions') return { display: 'granted' }
        return {}
      }
      if (plugin === 'RestTimerLive') {
        if (method === 'isSupported') return { supported: true }
        if (method === 'startOrUpdate') return { active: true }
        return {}
      }
      if (plugin === 'HealthSync') {
        if (method === 'isAvailable') return { available: true, platform: 'ios' }
        if (method === 'checkPermission') return { status: healthPermission }
        if (method === 'requestPermission') {
          healthPermission = 'granted'
          return { status: 'granted' }
        }
        if (method === 'writeStrengthWorkout') {
          healthWrites.push(options)
          return { written: true, recordId: `hk-${healthWrites.length}` }
        }
        return {}
      }
      if (plugin === 'Camera') {
        if (method === 'takePhoto') {
          return { type: 0, thumbnail: cameraDataUrl, saved: false }
        }
        if (method === 'chooseFromGallery') {
          return { results: [{ type: 0, thumbnail: cameraDataUrl, saved: false }] }
        }
        return {}
      }
      if (plugin === 'VoiceSet') {
        if (method === 'isAvailable') return { available: true, onDeviceSupported: true }
        if (method === 'checkPermission') return { status: voicePermission }
        if (method === 'requestPermission') {
          voicePermission = 'granted'
          return { status: 'granted' }
        }
        if (method === 'start') {
          emit('VoiceSet', 'voiceState', { state: 'listening' })
          return { started: true, onDevice: true }
        }
        if (method === 'stop') {
          emit('VoiceSet', 'voiceState', { state: 'idle' })
          return {}
        }
        return {}
      }
      if (method === 'removeListener') {
        const key = `${plugin}:${String(options.eventName ?? '')}`
        listeners.get(key)?.delete(String(options.callbackId ?? ''))
        return {}
      }
      return {}
    }

    const nativeCallback = (plugin: string, method: string, options: Record<string, unknown>, cb: (data: unknown) => void) => {
      const id = String(nextCbId++)
      if (method === 'addListener') {
        const key = `${plugin}:${String(options?.eventName ?? '')}`
        if (!listeners.has(key)) listeners.set(key, new Map())
        listeners.get(key)!.set(id, cb)
      }
      return id
    }

    ;(window as unknown as { webkit: unknown }).webkit = {
      messageHandlers: { bridge: { postMessage: () => {} } },
    }
    ;(window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
      PluginHeaders,
      nativePromise,
      nativeCallback,
      Plugins: {},
    }
  })

  await openApp(page)

  // Seed our EXIF-tagged 2400x1800 rotated camera photo into the native camera mock.
  const exifDataUrl = await makeExifJpegDataUrl(page)
  await page.evaluate((url) => {
    ;(window as unknown as { __CLIFTS_SIM__: { setCameraDataUrl: (u: string) => void } }).__CLIFTS_SIM__.setCameraDataUrl(url)
  }, exifDataUrl)

  // 1. Settings: opt into Apple Health & Voice set logging (both start OFF by default).
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByTestId('health-sync-badge')).toHaveText('Off')
  await expect(settings.getByTestId('voice-logging-badge')).toHaveText('Off')

  await settings.getByRole('switch', { name: 'Apple Health' }).click()
  await expect(settings.getByTestId('health-sync-badge')).toHaveText('On')
  await expect(settings.getByTestId('settings-health-status')).toContainText('Apple Health')

  await settings.getByRole('switch', { name: 'Voice set logging' }).click()
  await expect(settings.getByTestId('voice-logging-badge')).toHaveText('On · On-device')
  await expect(settings.getByTestId('settings-voice-status')).toContainText('On-device')

  // Verify native Privacy Policy discloses Apple Health, EXIF-stripped Camera, and on-device Voice.
  await settings.getByRole('link', { name: 'Privacy Policy' }).click()
  const privacy = page.getByRole('dialog', { name: 'Privacy Policy' })
  await expect(privacy.getByText('Apple Health, Health Connect, camera, and voice (native app)')).toBeVisible()
  await privacy.getByRole('button', { name: 'Close' }).click()
  await settings.getByRole('button', { name: 'Close' }).click()

  // 2. Body -> Measurements -> Photos: native camera capture passes through EXIF-stripping preparePhoto().
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByTestId('native-take-photo')).toBeVisible()
  await page.getByTestId('native-take-photo').click()

  const addSheet = page.getByRole('dialog', { name: 'Add photo' })
  await expect(addSheet.getByRole('img', { name: 'The photo to add' })).toBeVisible()
  await addSheet.getByRole('button', { name: 'Save photo' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(addSheet).toBeHidden()

  // Confirm stored JPEG has ZERO EXIF bytes and upright rotated 1200x1600 dimensions.
  const storedPhoto = await page.evaluate(
    () =>
      new Promise<{ width: number; height: number; exif: boolean }>((resolve, reject) => {
        const req = indexedDB.open('CLiftsDB')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction('progressPhotos').objectStore('progressPhotos').getAll()
          all.onsuccess = async () => {
            const row = all.result[0]
            const bytes = new Uint8Array(await row.image.arrayBuffer())
            const text = new TextDecoder('latin1').decode(bytes)
            req.result.close()
            resolve({ width: row.width, height: row.height, exif: text.includes('Exif\0\0') })
          }
        }
      }),
  )
  expect(storedPhoto).toEqual({ width: 1200, height: 1600, exif: false })

  // 3. Live workout: voice set logging ALWAYS shows 1-tap confirmation chip and NEVER silently mutates Dexie.
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const micBtn = page.getByTestId('voice-mic-button')
  await expect(micBtn).toBeVisible()
  await micBtn.click()
  await expect(micBtn).toHaveAttribute('aria-pressed', 'true')

  // Speak "one eighty five for eight": confirmation chip appears, Set 1 is STILL unlogged.
  await page.evaluate(() => {
    const sim = (window as unknown as { __CLIFTS_SIM__: { emitVoice: (e: string, p: unknown) => void } }).__CLIFTS_SIM__
    sim.emitVoice('voiceFinal', { transcript: 'one eighty five for eight' })
  })
  await expect(page.getByTestId('voice-confirm-chip')).toBeVisible()
  await expect(page.getByTestId('voice-confirm-summary')).toHaveText('185 lb × 8')
  await expect(page.getByTestId('voice-confirm-heard')).toContainText('one eighty five for eight')
  await expect(page.getByRole('button', { name: 'Log set 1' })).toBeVisible() // NOT silently logged!

  // Cancel discards proposal with zero Dexie writes.
  await page.getByTestId('voice-confirm-cancel').click()
  await expect(page.getByTestId('voice-confirm-chip')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Log set 1' })).toBeVisible()

  // Speak again and tap 1-tap "Log set" confirmation button -> logs Set 1 at 185 lb x 8 & starts rest timer!
  await micBtn.click()
  await page.evaluate(() => {
    const sim = (window as unknown as { __CLIFTS_SIM__: { emitVoice: (e: string, p: unknown) => void } }).__CLIFTS_SIM__
    sim.emitVoice('voiceFinal', { transcript: '185 for 8' })
  })
  await expect(page.getByTestId('voice-confirm-chip')).toBeVisible()
  await page.getByTestId('voice-confirm-log').click()
  await expect(page.getByTestId('voice-confirm-chip')).toBeHidden()
  await expect(page.getByTestId('rest-countdown')).toBeVisible()
  await expect(page.getByText('185 lb × 8')).toBeVisible()

  // 4. Finish early -> Apple Health writeStrengthWorkout fires once with exact timestamps & zero calories/HR.
  await page.getByRole('button', { name: /Finish early/ }).click()
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __CLIFTS_SIM__: { healthWrites: unknown[] } }).__CLIFTS_SIM__.healthWrites.length),
    )
    .toBe(1)

  const [written] = await page.evaluate(
    () => (window as unknown as { __CLIFTS_SIM__: { healthWrites: Record<string, unknown>[] } }).__CLIFTS_SIM__.healthWrites,
  )
  expect(written.setCount).toBe(1)
  expect(typeof written.sessionId).toBe('string')
  expect(typeof written.startAtMs).toBe('number')
  expect(typeof written.endAtMs).toBe('number')
  expect(Number(written.endAtMs)).toBeGreaterThan(Number(written.startAtMs))
  expect(written.calories).toBeUndefined()
  expect(written.heartRate).toBeUndefined()
})
