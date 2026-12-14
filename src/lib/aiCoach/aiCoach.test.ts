import { describe, expect, it, vi } from 'vitest'
import type { Exercise, GymProfile, Routine } from '../../db/schema'
import { pickRecommendedWebLlmModel } from './capabilities'
import { formatContextForPrompt, type RawCoachData } from './context'
import { resolveActiveBackend, runCoachTurn } from './engine'
import {
  JOINT_CAUTION_LINE,
  URGENT_MEDICAL_LINE,
  buildSystemPrompt,
  detectMedicalTrigger,
  sanitizeCoachReply,
} from './guardrails'
import { generateLocalGroundedReply } from './localFallback'
import { buildCoachProposals } from './proposals'
import {
  DEFAULT_AI_COACH_PREFS,
  WEBLLM_MODELS,
  clearAiCoachPrefs,
  readAiCoachPrefs,
  writeAiCoachPrefs,
  type CoachContextPacket,
  type DeviceAiCapabilities,
} from './types'

const BENCH: Exercise = {
  id: 'barbell_bench_press',
  name: 'Barbell bench press',
  aliases: [],
  equipment: 'barbell',
  requiredEquipment: ['barbell', 'flat_bench'],
  loadMode: 'external',
  progressionCategory: 'upper_compound',
  primaryMuscles: ['chest'],
  secondaryMuscles: ['triceps', 'shoulders'],
  defaultRepRange: { min: 6, max: 8 },
  defaultRestSeconds: 150,
  cues: {
    setup: 'Eyes under the bar, shoulder blades pinned back.',
    execution: 'Lower to mid-chest under control and press straight up.',
    mistake: 'Bouncing the bar off the chest.',
  },
  isCustom: false,
}

const DB_BENCH: Exercise = {
  id: 'dumbbell_bench_press',
  name: 'Dumbbell bench press',
  aliases: [],
  equipment: 'dumbbell',
  requiredEquipment: ['dumbbells', 'flat_bench'],
  loadMode: 'external',
  progressionCategory: 'upper_compound',
  primaryMuscles: ['chest'],
  secondaryMuscles: ['triceps', 'shoulders'],
  defaultRepRange: { min: 8, max: 12 },
  defaultRestSeconds: 120,
  cues: null,
  isCustom: false,
}

const MACHINE_CHEST: Exercise = {
  id: 'chest_press_machine',
  name: 'Machine chest press',
  aliases: [],
  equipment: 'machine',
  requiredEquipment: ['chest_press_machine'],
  loadMode: 'external',
  progressionCategory: 'upper_compound',
  primaryMuscles: ['chest'],
  secondaryMuscles: ['triceps'],
  defaultRepRange: { min: 8, max: 12 },
  defaultRestSeconds: 90,
  cues: null,
  isCustom: false,
}

const ROW: Exercise = {
  id: 'cable_seated_row',
  name: 'Seated cable row',
  aliases: [],
  equipment: 'cable',
  requiredEquipment: ['cable_station'],
  loadMode: 'external',
  progressionCategory: 'upper_compound',
  primaryMuscles: ['upper_back'],
  secondaryMuscles: ['biceps'],
  defaultRepRange: { min: 10, max: 12 },
  defaultRestSeconds: 90,
  cues: null,
  isCustom: false,
}

const CURL: Exercise = {
  id: 'dumbbell_curl',
  name: 'Dumbbell curl',
  aliases: [],
  equipment: 'dumbbell',
  requiredEquipment: ['dumbbells'],
  loadMode: 'external',
  progressionCategory: 'isolation',
  primaryMuscles: ['biceps'],
  secondaryMuscles: [],
  defaultRepRange: { min: 10, max: 15 },
  defaultRestSeconds: 60,
  cues: null,
  isCustom: false,
}

function makeFixture(overrides?: Partial<CoachContextPacket>, gymEquipment: string[] = ['barbell', 'dumbbells', 'flat_bench']): RawCoachData {
  const gym: GymProfile = {
    id: 'gym_home',
    name: 'Home Gym',
    equipmentIds: gymEquipment,
    barWeightLb: 45,
    barWeightKg: 20,
    platesLb: [45, 25, 10, 5, 2.5],
    platesKg: [20, 10, 5, 2.5, 1.25],
    dumbbellWeightsLb: [10, 15, 20, 25, 30, 35, 40, 45, 50],
    dumbbellWeightsKg: [5, 10, 15, 20],
    autoWarmupSets: true,
  }
  const routine: Routine = {
    id: 'r_upper',
    name: 'Upper A',
    isTemplate: false,
    scheduleDays: [0, 3],
    slots: [
      { exerciseId: BENCH.id, order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 150 },
      { exerciseId: ROW.id, order: 1, targetSets: 3, repMin: 10, repMax: 12, restSeconds: 90 },
      { exerciseId: CURL.id, order: 2, targetSets: 3, repMin: 10, repMax: 15, restSeconds: 60 },
    ],
  }
  const benchSummary = {
    exerciseId: BENCH.id,
    name: BENCH.name,
    equipment: BENCH.equipment,
    primaryMuscle: 'chest' as const,
    targetWeight: 185,
    repRange: '6-8',
    lastSetLabel: '185 lb x 6',
    bestE1rm: 222,
    trend: 'flat' as const,
    consecutiveMissCount: 2,
    pendingResetConfirm: true,
    avgRepsLeft: 0.3,
    note: null,
    setupCue: BENCH.cues!.setup,
    executionCue: BENCH.cues!.execution,
    mistakeCue: BENCH.cues!.mistake,
  }
  const packet: CoachContextPacket = {
    generatedAt: '2026-12-14T15:00:00.000Z',
    unit: 'lb',
    firstName: 'Kelvin',
    coachSex: 'male',
    coachStyle: 'explain',
    gymName: gym.name,
    availableEquipmentCount: gymEquipment.length,
    hasPlan: true,
    todayRoutineId: routine.id,
    todayRoutineName: routine.name,
    todayEstimatedMinutes: 35,
    todayLiftCount: 3,
    isRestDay: false,
    isEasyWeek: false,
    easyWeekLabel: null,
    streakWeeks: 4,
    sessionsThisWeek: 2,
    sessionsTarget: 4,
    totalCompletedWorkouts: 18,
    muscles: [
      { muscle: 'chest', label: 'Chest', done: 6, target: 12 },
      { muscle: 'upper_back', label: 'Upper back', done: 3, target: 10 },
    ],
    lifts: [benchSummary],
    stalledLifts: [benchSummary],
    focusedLift: null,
    ...overrides,
  }
  return {
    packet,
    gym,
    routines: [routine],
    todayRoutine: routine,
    exercises: [BENCH, DB_BENCH, MACHINE_CHEST, ROW, CURL],
    hiddenSwapLifts: [],
  }
}

describe('on-device AI guardrails & persona enforcement', () => {
  it('classifies urgent injury/pain vs joint discomfort accurately', () => {
    expect(detectMedicalTrigger('I felt sharp pain in my lower back')).toBe('urgent')
    expect(detectMedicalTrigger('I feel dizzy during squats')).toBe('urgent')
    expect(detectMedicalTrigger('My shoulder is sore today, swap bench')).toBe('joint_caution')
    expect(detectMedicalTrigger('Why did my bench press stall?')).toBe('none')
  })

  it('strips Qwen3 <think> tags, emojis, exclamation marks, and rewrites RPE/RIR jargon', () => {
    const dirty = '<think>internal reasoning here</think>Theo: Great work!! 💪 Keep it around RPE 8 or 2 RIR!'
    const clean = sanitizeCoachReply(dirty, {
      coachSex: 'male',
      medicalSeverity: 'none',
      fallbackText: 'Keep adding clean reps.',
    })
    expect(clean).not.toContain('<think>')
    expect(clean).not.toContain('!')
    expect(clean).not.toContain('💪')
    expect(clean).not.toMatch(/\b(RPE|RIR)\b/i)
    expect(clean).not.toMatch(/^Theo:/i)
    expect(clean).toContain('about 2 reps left')
  })

  it('blocks diet/calorie hallucinations and medical diagnoses by falling back safely', () => {
    const dietReply = sanitizeCoachReply('Eat in a 1500 calorie deficit to lose 10 lb of belly fat.', {
      coachSex: 'female',
      medicalSeverity: 'none',
      fallbackText: 'Keep showing up for your four weekly sessions.',
    })
    expect(dietReply).toBe('Keep showing up for your four weekly sessions.')

    const urgentReply = sanitizeCoachReply('You likely have a tear, take ibuprofen and keep benching.', {
      coachSex: 'male',
      medicalSeverity: 'urgent',
      fallbackText: 'Rest the area today until cleared.',
    })
    expect(urgentReply).toContain(URGENT_MEDICAL_LINE)
    expect(urgentReply).not.toContain('ibuprofen')
  })

  it('prepends joint caution line when user reports a sore joint', () => {
    const reply = sanitizeCoachReply('Swap barbell bench for dumbbell bench today.', {
      coachSex: 'female',
      medicalSeverity: 'joint_caution',
      fallbackText: 'Use dumbbells today.',
    })
    expect(reply).toContain(JOINT_CAUTION_LINE)
  })

  it('keeps every bundled WebLLM model strictly Apache-2.0 and recommends light model on mobile / low RAM', () => {
    for (const m of WEBLLM_MODELS) {
      expect(m.license).toBe('Apache-2.0')
    }
    expect(pickRecommendedWebLlmModel(4, false)).toBe('SmolLM2-360M-Instruct-q4f16_1-MLC')
    expect(pickRecommendedWebLlmModel(8, true)).toBe('SmolLM2-360M-Instruct-q4f16_1-MLC')
    expect(pickRecommendedWebLlmModel(8, false)).toBe('Qwen3-0.6B-q4f16_1-MLC')
  })
})

describe('grounded proposals & local fallback coach', () => {
  it('only proposes swap lifts that exist in the active gym and ignores hidden swap lifts', () => {
    // Home gym has dumbbells + flat_bench, NOT chest_press_machine
    const data = makeFixture()
    const proposals = buildCoachProposals('My shoulder is sore, swap bench press', data)
    const swap = proposals.find((p) => p.kind === 'swap_lift')
    expect(swap).toBeDefined()
    if (swap?.kind === 'swap_lift') {
      expect(swap.fromExerciseId).toBe('barbell_bench_press')
      expect(swap.toExerciseId).toBe('dumbbell_bench_press')
    }

    // If dumbbell_bench_press is hidden and no machine exists, no invalid swap is proposed
    data.hiddenSwapLifts = ['dumbbell_bench_press']
    const none = buildCoachProposals('Swap bench press', data)
    expect(none.find((p) => p.kind === 'swap_lift')).toBeUndefined()
  })

  it('builds a real short session and easy week proposal when requested', () => {
    const data = makeFixture()
    const shortProps = buildCoachProposals('Short on time today, make it quick', data)
    const short = shortProps.find((p) => p.kind === 'start_short_session')
    expect(short).toBeDefined()
    if (short?.kind === 'start_short_session') {
      expect(short.shortMinutes).toBeLessThan(short.originalMinutes)
      expect(short.routine.slots.every((s) => s.targetSets === 2)).toBe(true)
    }

    const stallProps = buildCoachProposals('My bench stalled and I feel fatigued', data)
    expect(stallProps.find((p) => p.kind === 'enable_easy_week')).toBeDefined()
  })

  it('answers stall and weekly review questions using exact log facts with zero hype', () => {
    const data = makeFixture()
    const stallText = generateLocalGroundedReply('Why did my bench stall?', data.packet, [], 'none')
    expect(stallText).toContain('Barbell bench press')
    expect(stallText).toContain('185 lb')
    expect(stallText).not.toContain('!')

    const weekText = generateLocalGroundedReply('Review my week', data.packet, [], 'none')
    expect(weekText).toContain('2 of 4')
    expect(weekText).toContain('4-week streak')

    const promptCtx = formatContextForPrompt(data.packet)
    expect(promptCtx).toContain('Home Gym')
    expect(promptCtx).toContain('Barbell bench press')
    const sys = buildSystemPrompt('male', 'straight', data.packet, promptCtx)
    expect(sys).toContain('You are Theo')
    expect(sys).toContain('NEVER use RPE or RIR')
  })
})

describe('backend routing, Chrome Built-in AI streaming & safe fallback', () => {
  const baseCaps: DeviceAiCapabilities = {
    hasAppleFoundation: false,
    appleStatusReason: null,
    hasChromePrompt: false,
    chromeStatus: 'unavailable',
    hasWebGpu: true,
    isIosSafari: false,
    isLowMemoryMobile: false,
    deviceMemoryGb: 8,
    webGpuBlockedReason: null,
    recommendedWebLlmModel: 'Qwen3-0.6B-q4f16_1-MLC',
  }

  it('routes cleanly across Apple Foundation, downloaded WebLLM, Chrome Prompt, and local fallback', async () => {
    expect((await resolveActiveBackend({ ...baseCaps, hasAppleFoundation: true }, DEFAULT_AI_COACH_PREFS, [])).backend).toBe(
      'apple-foundation',
    )
    expect(
      (
        await resolveActiveBackend(
          baseCaps,
          { ...DEFAULT_AI_COACH_PREFS, localModelEnabled: true },
          ['Qwen3-0.6B-q4f16_1-MLC'],
        )
      ).backend,
    ).toBe('webllm')
    expect(
      (await resolveActiveBackend({ ...baseCaps, hasChromePrompt: true, chromeStatus: 'available' }, DEFAULT_AI_COACH_PREFS, []))
        .backend,
    ).toBe('chrome-prompt')
    expect((await resolveActiveBackend(baseCaps, DEFAULT_AI_COACH_PREFS, [])).backend).toBe('local-grounded')
  })

  it('streams & sanitizes mocked Chrome Built-in AI and gracefully falls back on runtime error', async () => {
    const data = makeFixture()
    const streamed: string[] = []
    ;(globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue({
        async *promptStreaming() {
          yield 'Bench stalled twice at 185 lb!! 💪 '
          yield 'Drop 10% and keep RPE 8!'
        },
        destroy: vi.fn(),
      }),
    }

    try {
      const res = await runCoachTurn({
        question: 'Why did my bench stall?',
        data,
        caps: { ...baseCaps, hasChromePrompt: true, chromeStatus: 'available' },
        prefs: DEFAULT_AI_COACH_PREFS,
        cachedModels: [],
        onStreamToken: (t) => streamed.push(t),
      })
      expect(res.backend).toBe('chrome-prompt')
      expect(streamed.length).toBeGreaterThan(0)
      expect(res.text).not.toContain('!')
      expect(res.text).not.toContain('💪')
      expect(res.text).not.toMatch(/\bRPE\b/i)
      expect(res.text).toContain('about 2 reps left')

      // Now simulate model throwing -> must degrade cleanly without crashing
      ;(globalThis as unknown as { LanguageModel?: unknown }).LanguageModel = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockRejectedValue(new Error('GPU device lost')),
      }
      const fallback = await runCoachTurn({
        question: 'Review my week',
        data,
        caps: { ...baseCaps, hasChromePrompt: true, chromeStatus: 'available' },
        prefs: DEFAULT_AI_COACH_PREFS,
        cachedModels: [],
      })
      expect(fallback.backend).toBe('local-grounded')
      expect(fallback.fallbackNote).toContain('GPU device lost')
      expect(fallback.text).toContain('2 of 4')
    } finally {
      delete (globalThis as unknown as { LanguageModel?: unknown }).LanguageModel
    }
  })

  it('persists and clears local AI preferences cleanly', () => {
    const map = new Map<string, string>()
    const store = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v)
      },
      removeItem: (k: string) => {
        map.delete(k)
      },
    }
    expect(readAiCoachPrefs(store)).toEqual(DEFAULT_AI_COACH_PREFS)
    writeAiCoachPrefs({ localModelEnabled: true, selectedWebLlmModel: 'SmolLM2-360M-Instruct-q4f16_1-MLC' }, store)
    expect(readAiCoachPrefs(store).localModelEnabled).toBe(true)
    expect(readAiCoachPrefs(store).selectedWebLlmModel).toBe('SmolLM2-360M-Instruct-q4f16_1-MLC')
    clearAiCoachPrefs(store)
    expect(readAiCoachPrefs(store)).toEqual(DEFAULT_AI_COACH_PREFS)
  })
})
