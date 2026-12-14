import type { ChromePromptAvailability, DeviceAiCapabilities, WebLlmModelId } from './types'

interface BrowserLanguageModelApi {
  availability?: (opts?: { expectedOutputs?: Array<{ type: string; languages?: string[] }> }) => Promise<string>
}

interface NavigatorLike {
  userAgent?: string
  deviceMemory?: number
  gpu?: {
    requestAdapter?: () => Promise<unknown>
  }
}

function detectIosSafari(ua: string): boolean {
  const isIos = /iP(hone|ad|od)/i.test(ua) || (ua.includes('Macintosh') && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
  if (!isIos) return false
  const isNative = typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__
  return !isNative
}

function normalizeChromeStatus(raw: unknown): ChromePromptAvailability {
  if (raw === 'available' || raw === 'readily') return 'available'
  if (raw === 'downloadable' || raw === 'after-download') return 'downloadable'
  if (raw === 'downloading') return 'downloading'
  return 'unavailable'
}

export interface NativeCoachPluginBridge {
  checkAvailability: () => Promise<{ available: boolean; reason?: string }>
  generate: (opts: { systemPrompt: string; userPrompt: string }) => Promise<{ text: string }>
}

async function detectAppleFoundation(): Promise<{ available: boolean; reason: string | null }> {
  if (typeof __NATIVE_SHELL__ === 'undefined' || !__NATIVE_SHELL__) {
    return { available: false, reason: null }
  }
  try {
    const cap = (globalThis as unknown as { Capacitor?: { Plugins?: { CoachModel?: NativeCoachPluginBridge }; isNativePlatform?: () => boolean } }).Capacitor
    if (!cap?.isNativePlatform?.() || !cap.Plugins?.CoachModel) {
      return { available: false, reason: null }
    }
    const res = await cap.Plugins.CoachModel.checkAvailability()
    return { available: Boolean(res?.available), reason: res?.reason ?? null }
  } catch {
    return { available: false, reason: null }
  }
}

export function pickRecommendedWebLlmModel(deviceMemoryGb: number | null, isMobile: boolean): WebLlmModelId {
  if (isMobile) return 'SmolLM2-360M-Instruct-q4f16_1-MLC'
  if (deviceMemoryGb !== null && deviceMemoryGb <= 4) return 'SmolLM2-360M-Instruct-q4f16_1-MLC'
  return 'Qwen3-0.6B-q4f16_1-MLC'
}

/**
 * Inspect device AI capabilities strictly on-device (0 network calls).
 * Guards low-RAM mobile browsers and iPhone Safari tabs so the app never crashes from WebGPU OOM.
 */
export async function detectDeviceAiCapabilities(): Promise<DeviceAiCapabilities> {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as unknown as NavigatorLike
  const ua = typeof nav.userAgent === 'string' ? nav.userAgent : ''
  const isIosSafari = detectIosSafari(ua)
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
  const deviceMemoryGb = typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : null

  // 1. Native Apple Foundation Models (iOS 26+ Capacitor shell)
  const apple = await detectAppleFoundation()

  // 2. Chrome Built-in AI (LanguageModel API / Gemini Nano)
  let chromeStatus: ChromePromptAvailability = 'unavailable'
  try {
    const lm = (globalThis as unknown as { LanguageModel?: BrowserLanguageModelApi }).LanguageModel
    if (lm?.availability) {
      const status = await lm.availability({ expectedOutputs: [{ type: 'text', languages: ['en'] }] })
      chromeStatus = normalizeChromeStatus(status)
    }
  } catch {
    chromeStatus = 'unavailable'
  }

  // 3. WebGPU availability + iOS Safari / low-RAM mobile safety guard
  let hasWebGpu = false
  let webGpuBlockedReason: string | null = null
  const isLowMemoryMobile = isIosSafari || (isMobileUa && deviceMemoryGb !== null && deviceMemoryGb < 4)

  if (isIosSafari) {
    webGpuBlockedReason =
      'iPhone Safari limits web tab memory (~1 GB), so large model downloads are paused here to keep your workout log from reloading. Your instant offline log coach works now.'
  } else if (isLowMemoryMobile) {
    webGpuBlockedReason =
      'This phone reports under 4 GB of RAM, so large model downloads are disabled to prevent browser crashes. Your instant offline log coach works now.'
  } else if (nav.gpu?.requestAdapter) {
    try {
      const adapter = await nav.gpu.requestAdapter()
      if (adapter) {
        hasWebGpu = true
      } else {
        webGpuBlockedReason = 'WebGPU graphics acceleration is unavailable in this browser. Your instant offline log coach works now.'
      }
    } catch {
      webGpuBlockedReason = 'WebGPU graphics acceleration could not start in this browser. Your instant offline log coach works now.'
    }
  } else {
    webGpuBlockedReason = 'This browser does not support WebGPU local models yet. Your instant offline log coach works now.'
  }

  return {
    hasAppleFoundation: apple.available,
    appleStatusReason: apple.reason,
    hasChromePrompt: chromeStatus === 'available' || chromeStatus === 'downloadable' || chromeStatus === 'downloading',
    chromeStatus,
    hasWebGpu,
    isIosSafari,
    isLowMemoryMobile,
    deviceMemoryGb,
    webGpuBlockedReason,
    recommendedWebLlmModel: pickRecommendedWebLlmModel(deviceMemoryGb, isMobileUa),
  }
}
