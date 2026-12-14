import type { NativeCoachPluginBridge } from './capabilities'
import { runChromePrompt } from './chromePrompt'
import { formatContextForPrompt, type RawCoachData } from './context'
import { buildSystemPrompt, detectMedicalTrigger, sanitizeCoachReply } from './guardrails'
import { generateLocalGroundedReply } from './localFallback'
import { buildCoachProposals } from './proposals'
import {
  getWebLlmModelSpec,
  type AiCoachPrefs,
  type CoachBackendId,
  type CoachProposal,
  type DeviceAiCapabilities,
  type MedicalSeverity,
  type ModelDownloadProgress,
} from './types'
import { checkCachedWebLlmModels, getLoadedWebLlmModelId, runWebLlmPrompt } from './webllmClient'

export interface CoachTurnResult {
  text: string
  backend: CoachBackendId
  modelLabel: string
  safetyTriggered: MedicalSeverity
  proposals: CoachProposal[]
  fallbackNote?: string
}

async function runAppleFoundation(systemPrompt: string, userPrompt: string): Promise<string> {
  const cap = (globalThis as unknown as { Capacitor?: { Plugins?: { CoachModel?: NativeCoachPluginBridge } } }).Capacitor
  if (!cap?.Plugins?.CoachModel) throw new Error('Apple Foundation Models plugin unavailable.')
  const res = await cap.Plugins.CoachModel.generate({ systemPrompt, userPrompt })
  return res.text
}

/**
 * Resolve which private on-device backend should answer right now, prioritizing:
 * 1. Native iOS 26 Apple Foundation Models (when running in Capacitor on supported iPhone/iPad)
 * 2. User-downloaded local WebGPU model (when enabled & cached/loaded)
 * 3. Chrome 148+ Built-in AI (Gemini Nano, 0 MB download)
 * 4. Instant grounded local log analyzer (works on 100% of phones & browsers with 0 ms latency)
 */
export async function resolveActiveBackend(
  caps: DeviceAiCapabilities,
  prefs: AiCoachPrefs,
  cachedModels?: readonly string[],
): Promise<{ backend: CoachBackendId; modelLabel: string }> {
  if (prefs.preferredEngine === 'local-grounded') {
    return { backend: 'local-grounded', modelLabel: 'Log analysis · Offline' }
  }
  if (caps.hasAppleFoundation && prefs.preferredEngine === 'auto') {
    return { backend: 'apple-foundation', modelLabel: 'Apple On-Device AI' }
  }
  if (prefs.preferredEngine === 'chrome-prompt' && caps.hasChromePrompt) {
    return { backend: 'chrome-prompt', modelLabel: 'Chrome Built-in AI' }
  }
  if (prefs.localModelEnabled && caps.hasWebGpu) {
    const cached = cachedModels ?? (await checkCachedWebLlmModels())
    if (getLoadedWebLlmModelId() === prefs.selectedWebLlmModel || cached.includes(prefs.selectedWebLlmModel)) {
      const spec = getWebLlmModelSpec(prefs.selectedWebLlmModel)
      return { backend: 'webllm', modelLabel: `${spec.shortLabel} · Offline` }
    }
  }
  if (prefs.preferredEngine === 'auto' && caps.hasChromePrompt && caps.chromeStatus === 'available') {
    return { backend: 'chrome-prompt', modelLabel: 'Chrome Built-in AI' }
  }
  return { backend: 'local-grounded', modelLabel: 'Log analysis · Offline' }
}

/**
 * Execute one coaching turn 100% on-device:
 * - Deterministic safety classification + deterministic active-gym proposals always run locally
 * - Streams natural-language coaching from the active on-device model (or instant grounded fallback)
 * - Sanitizes EVERY output through docs/coach-persona.md rules before returning
 */
export async function runCoachTurn(opts: {
  question: string
  data: RawCoachData
  caps: DeviceAiCapabilities
  prefs: AiCoachPrefs
  cachedModels?: readonly string[]
  signal?: AbortSignal
  onStreamToken?: (safePartial: string) => void
  onModelProgress?: (p: ModelDownloadProgress) => void
}): Promise<CoachTurnResult> {
  const question = opts.question.trim()
  const { packet } = opts.data
  const safetyTriggered = detectMedicalTrigger(question)
  const proposals = buildCoachProposals(question, opts.data)
  const fallbackText = generateLocalGroundedReply(question, packet, proposals, safetyTriggered)

  const resolved = await resolveActiveBackend(opts.caps, opts.prefs, opts.cachedModels)

  if (resolved.backend === 'local-grounded') {
    return {
      text: fallbackText,
      backend: 'local-grounded',
      modelLabel: resolved.modelLabel,
      safetyTriggered,
      proposals,
    }
  }

  const contextBlock = formatContextForPrompt(packet)
  const systemPrompt = buildSystemPrompt(packet.coachSex, packet.coachStyle, packet, contextBlock)
  const sanitizePartial = (raw: string) =>
    raw
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '')
      .replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/!+/g, '.')
      .trim()

  try {
    let raw = ''
    if (resolved.backend === 'apple-foundation') {
      raw = await runAppleFoundation(systemPrompt, question)
    } else if (resolved.backend === 'chrome-prompt') {
      raw = await runChromePrompt({
        systemPrompt,
        userPrompt: question,
        signal: opts.signal,
        onToken: (acc) => opts.onStreamToken?.(sanitizePartial(acc)),
      })
    } else if (resolved.backend === 'webllm') {
      raw = await runWebLlmPrompt({
        modelId: opts.prefs.selectedWebLlmModel,
        systemPrompt,
        userPrompt: question,
        onToken: (acc) => opts.onStreamToken?.(sanitizePartial(acc)),
        onProgress: opts.onModelProgress,
      })
    }

    const clean = sanitizeCoachReply(raw, {
      coachSex: packet.coachSex,
      medicalSeverity: safetyTriggered,
      fallbackText,
    })

    return {
      text: clean,
      backend: resolved.backend,
      modelLabel: resolved.modelLabel,
      safetyTriggered,
      proposals,
    }
  } catch (err) {
    // Graceful, zero-crash degradation to grounded local log analysis.
    const reason = err instanceof Error ? err.message : 'On-device model could not finish.'
    return {
      text: fallbackText,
      backend: 'local-grounded',
      modelLabel: 'Log analysis · Offline',
      safetyTriggered,
      proposals,
      fallbackNote: `Switched to instant local log analysis (${reason}).`,
    }
  }
}
