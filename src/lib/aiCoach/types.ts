import type { MuscleId } from '../../data/muscles'
import type { Routine } from '../../db/schema'
import type { CoachSex } from '../coach'
import type { CoachStyle } from '../coachStyle'
import type { Unit } from '../units'

export type CoachBackendId = 'apple-foundation' | 'chrome-prompt' | 'webllm' | 'local-grounded'

export type WebLlmModelId =
  | 'SmolLM2-360M-Instruct-q4f16_1-MLC'
  | 'Qwen3-0.6B-q4f16_1-MLC'
  | 'Qwen3-1.7B-q4f16_1-MLC'

export interface WebLlmModelSpec {
  id: WebLlmModelId
  label: string
  shortLabel: string
  approxDownloadMb: number
  vramMb: number
  minDeviceMemoryGb: number
  license: 'Apache-2.0'
  note: string
  recommended?: boolean
}

export const WEBLLM_MODELS: readonly WebLlmModelSpec[] = [
  {
    id: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
    label: 'SmolLM2 360M (Light)',
    shortLabel: 'SmolLM2 360M',
    approxDownloadMb: 220,
    vramMb: 376,
    minDeviceMemoryGb: 4,
    license: 'Apache-2.0',
    note: 'Fastest download (~220 MB). Best for modest laptops or Android phones.',
  },
  {
    id: 'Qwen3-0.6B-q4f16_1-MLC',
    label: 'Qwen3 0.6B (Compact)',
    shortLabel: 'Qwen3 0.6B',
    approxDownloadMb: 400,
    vramMb: 1403,
    minDeviceMemoryGb: 6,
    license: 'Apache-2.0',
    note: 'Best balance of download size (~400 MB) and calm, accurate replies.',
    recommended: true,
  },
  {
    id: 'Qwen3-1.7B-q4f16_1-MLC',
    label: 'Qwen3 1.7B (Balanced)',
    shortLabel: 'Qwen3 1.7B',
    approxDownloadMb: 1100,
    vramMb: 2037,
    minDeviceMemoryGb: 8,
    license: 'Apache-2.0',
    note: 'Richest local answers (~1.1 GB). Best on desktops and 8 GB+ laptops.',
  },
] as const

export function getWebLlmModelSpec(id: WebLlmModelId): WebLlmModelSpec {
  return WEBLLM_MODELS.find((m) => m.id === id) ?? WEBLLM_MODELS[1]
}

export const AI_COACH_DISCLOSURE =
  'Theo and Tess are invented coaches, not certified trainers or doctors. Everything runs on this device and never sends your workout log to a server.'

export const AI_COACH_PREF_KEY = 'clifts.aiCoach'

export interface AiCoachPrefs {
  /** User preference: 'auto' prefers native/Chrome AI or downloaded model, else instant log coach. */
  preferredEngine: 'auto' | 'chrome-prompt' | 'webllm' | 'local-grounded'
  selectedWebLlmModel: WebLlmModelId
  /** True after user explicitly opted into downloading/running a local model. */
  localModelEnabled: boolean
}

export const DEFAULT_AI_COACH_PREFS: AiCoachPrefs = {
  preferredEngine: 'auto',
  selectedWebLlmModel: 'Qwen3-0.6B-q4f16_1-MLC',
  localModelEnabled: false,
}

export function readAiCoachPrefs(storage?: Pick<Storage, 'getItem'> | null): AiCoachPrefs {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(AI_COACH_PREF_KEY)
    if (!raw) return { ...DEFAULT_AI_COACH_PREFS }
    const parsed = JSON.parse(raw) as Partial<AiCoachPrefs>
    const validEngine =
      parsed.preferredEngine === 'auto' ||
      parsed.preferredEngine === 'chrome-prompt' ||
      parsed.preferredEngine === 'webllm' ||
      parsed.preferredEngine === 'local-grounded'
        ? parsed.preferredEngine
        : 'auto'
    const validModel = WEBLLM_MODELS.some((m) => m.id === parsed.selectedWebLlmModel)
      ? (parsed.selectedWebLlmModel as WebLlmModelId)
      : DEFAULT_AI_COACH_PREFS.selectedWebLlmModel
    return {
      preferredEngine: validEngine,
      selectedWebLlmModel: validModel,
      localModelEnabled: parsed.localModelEnabled === true,
    }
  } catch {
    return { ...DEFAULT_AI_COACH_PREFS }
  }
}

export function writeAiCoachPrefs(patch: Partial<AiCoachPrefs>, storage?: Pick<Storage, 'getItem' | 'setItem'> | null): AiCoachPrefs {
  const next: AiCoachPrefs = { ...readAiCoachPrefs(storage), ...patch }
  try {
    ;(storage ?? globalThis.localStorage)?.setItem(AI_COACH_PREF_KEY, JSON.stringify(next))
  } catch {
    // Storage quota or private mode should never crash the coach sheet.
  }
  return next
}

export function clearAiCoachPrefs(storage?: Pick<Storage, 'removeItem'> | null): void {
  try {
    ;(storage ?? globalThis.localStorage)?.removeItem(AI_COACH_PREF_KEY)
  } catch {
    // Ignore storage removal errors.
  }
}

export type ChromePromptAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

export interface DeviceAiCapabilities {
  hasAppleFoundation: boolean
  appleStatusReason: string | null
  hasChromePrompt: boolean
  chromeStatus: ChromePromptAvailability
  hasWebGpu: boolean
  isIosSafari: boolean
  isLowMemoryMobile: boolean
  deviceMemoryGb: number | null
  webGpuBlockedReason: string | null
  recommendedWebLlmModel: WebLlmModelId
}

export interface CoachLiftSummary {
  exerciseId: string
  name: string
  equipment: string
  primaryMuscle: MuscleId
  targetWeight: number | null
  repRange: string
  lastSetLabel: string | null
  bestE1rm: number | null
  trend: 'up' | 'flat' | 'down' | 'new'
  consecutiveMissCount: number
  pendingResetConfirm: boolean
  avgRepsLeft: number | null
  note: string | null
  setupCue: string | null
  executionCue: string | null
  mistakeCue: string | null
}

export interface CoachMuscleSummary {
  muscle: MuscleId
  label: string
  done: number
  target: number
}

export interface CoachContextPacket {
  generatedAt: string
  unit: Unit
  firstName: string
  coachSex: CoachSex
  coachStyle: CoachStyle
  gymName: string
  availableEquipmentCount: number
  hasPlan: boolean
  todayRoutineId: string | null
  todayRoutineName: string | null
  todayEstimatedMinutes: number
  todayLiftCount: number
  isRestDay: boolean
  isEasyWeek: boolean
  easyWeekLabel: string | null
  streakWeeks: number
  sessionsThisWeek: number
  sessionsTarget: number
  totalCompletedWorkouts: number
  muscles: CoachMuscleSummary[]
  lifts: CoachLiftSummary[]
  stalledLifts: CoachLiftSummary[]
  focusedLift: CoachLiftSummary | null
}

export type CoachProposal =
  | {
      id: string
      kind: 'swap_lift'
      routineId: string
      routineName: string
      slotIndex: number
      fromExerciseId: string
      fromName: string
      toExerciseId: string
      toName: string
      reason: string
    }
  | {
      id: string
      kind: 'start_short_session'
      routineName: string
      originalMinutes: number
      shortMinutes: number
      routine: Routine
      reason: string
    }
  | {
      id: string
      kind: 'enable_easy_week'
      reason: string
    }
  | {
      id: string
      kind: 'open_lift_details'
      exerciseId: string
      exerciseName: string
      reason: string
    }

export type MedicalSeverity = 'none' | 'joint_caution' | 'urgent'

export interface CoachMessage {
  id: string
  role: 'user' | 'coach'
  text: string
  coachSex?: CoachSex
  backend?: CoachBackendId
  modelLabel?: string
  safetyTriggered?: MedicalSeverity
  proposals?: CoachProposal[]
  streaming?: boolean
  createdAt: string
}

export interface ModelDownloadProgress {
  progress: number // 0..1
  text: string
}
