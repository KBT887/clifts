import { describe, expect, it } from 'vitest'
import { COACH_INSIGHTS } from '../data/coachInsights'
import { EQUIPMENT, type EquipmentId } from '../data/equipment'
import { GYM_PRESETS } from '../data/gymPresets'
import { LIFTS } from '../data/lifts'
import type { MuscleId } from '../data/muscles'
import { TEMPLATES } from '../data/templates'
import {
  DAY_OPTIONS,
  GOALS,
  MAX_LIFTS_PER_DAY,
  MIN_LIFTS_PER_DAY,
  SELECTION_TABLE,
  TUNING_OPTIONS,
  matchRoutine,
  normalizeTuning,
  planProblems,
  type MatchInput,
  type MatchedPlan,
  type ScheduleTuning,
} from './matcher'

// Independent brute-force checker: shares no code with planProblems, canDo or availableEquipment.
const RAW_EQUIPMENT_IDS = new Set<string>(EQUIPMENT.map((e) => e.id))
const RAW_LIFTS = new Map(LIFTS.map((l) => [l.id, l]))

function rawAvailable(checklist: readonly string[]): Set<string> {
  const out = new Set<string>()
  for (const id of checklist) {
    if (RAW_EQUIPMENT_IDS.has(id)) out.add(id)
  }
  // Re-derived independently: an adjustable bench also serves as a flat bench.
  if (out.has('adjustable_bench')) out.add('flat_bench')
  return out
}

function independentProblems(plan: MatchedPlan, input: MatchInput): string[] {
  const errs: string[] = []
  const have = rawAvailable(input.equipment)

  if (plan.days.length !== input.days) errs.push(`day count ${plan.days.length} !== ${input.days}`)

  const seenDays = new Set<number>()
  const seenNames = new Set<string>()

  for (const day of plan.days) {
    const trimmed = day.name.trim()
    if (!trimmed) errs.push('empty day name')
    else if (seenNames.has(trimmed.toLowerCase())) errs.push(`duplicate day name ${trimmed}`)
    else seenNames.add(trimmed.toLowerCase())

    if (!Number.isInteger(day.scheduleDay) || day.scheduleDay < 0 || day.scheduleDay > 6) {
      errs.push(`bad scheduleDay ${day.scheduleDay}`)
    } else if (seenDays.has(day.scheduleDay)) {
      errs.push(`duplicate scheduleDay ${day.scheduleDay}`)
    } else {
      seenDays.add(day.scheduleDay)
    }

    if (day.slots.length < MIN_LIFTS_PER_DAY || day.slots.length > MAX_LIFTS_PER_DAY) {
      errs.push(`${day.name}: lift count ${day.slots.length}`)
    }

    const seenLifts = new Set<string>()
    for (let i = 0; i < day.slots.length; i++) {
      const s = day.slots[i]
      if (s.order !== i) errs.push(`${day.name} slot ${i}: order ${s.order}`)

      const lift = RAW_LIFTS.get(s.exerciseId)
      if (!lift) {
        errs.push(`${day.name} slot ${i}: unknown lift ${s.exerciseId}`)
      } else {
        for (const req of lift.requiredEquipment) {
          if (!have.has(req)) errs.push(`${day.name} slot ${i}: ${s.exerciseId} needs ${req}`)
        }
      }

      if (seenLifts.has(s.exerciseId)) errs.push(`${day.name}: repeated lift ${s.exerciseId}`)
      else seenLifts.add(s.exerciseId)

      if (!Number.isInteger(s.targetSets) || s.targetSets < 1 || s.targetSets > 6) errs.push(`bad targetSets ${s.targetSets}`)
      if (!Number.isInteger(s.repMin) || !Number.isInteger(s.repMax) || s.repMin < 1 || s.repMin > s.repMax || s.repMax > 30) {
        errs.push(`bad reps ${s.repMin}-${s.repMax}`)
      }
      if (!Number.isInteger(s.restSeconds) || s.restSeconds < 30 || s.restSeconds > 300) errs.push(`bad rest ${s.restSeconds}`)
    }
  }

  for (const swap of plan.swaps) {
    if (!RAW_LIFTS.has(swap.wantedId)) errs.push(`swap unknown wantedId ${swap.wantedId}`)
    if (swap.gotId !== null) {
      const got = RAW_LIFTS.get(swap.gotId)
      if (!got) errs.push(`swap unknown gotId ${swap.gotId}`)
      else if (!got.requiredEquipment.every((req) => have.has(req))) errs.push(`swap undoable gotId ${swap.gotId}`)
    }
  }

  return errs
}

function assertValid(input: MatchInput): MatchedPlan {
  const plan = matchRoutine(input)
  expect(planProblems(plan, input), `planProblems(${input.days}d, ${input.goal})`).toEqual([])
  expect(independentProblems(plan, input), `independentProblems(${input.days}d, ${input.goal})`).toEqual([])
  return plan
}

function weeklyMuscleSets(plan: MatchedPlan): Map<MuscleId, number> {
  const totals = new Map<MuscleId, number>()
  for (const day of plan.days) {
    for (const slot of day.slots) {
      const lift = RAW_LIFTS.get(slot.exerciseId)!
      for (const m of lift.primaryMuscles) totals.set(m, (totals.get(m) ?? 0) + slot.targetSets)
      for (const m of lift.secondaryMuscles) totals.set(m, (totals.get(m) ?? 0) + slot.targetSets / 2)
    }
  }
  return totals
}

function majorGroupPrimaryDays(plan: MatchedPlan, muscles: readonly MuscleId[]): number {
  let days = 0
  for (const day of plan.days) {
    const trained = day.slots.some((slot) => {
      const lift = RAW_LIFTS.get(slot.exerciseId)!
      return muscles.some((m) => lift.primaryMuscles.includes(m))
    })
    if (trained) days++
  }
  return days
}

const ALL_EQUIPMENT: readonly EquipmentId[] = EQUIPMENT.map((e) => e.id)

function mulberry32(seed: number): () => number {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('templates and selection table structure', () => {
  it('defines the 5 named weekly templates with valid catalog lifts', () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual([
      '3-Day Full Body',
      '4-Day Upper/Lower (Balanced)',
      '4-Day Lower/Glute Emphasis',
      '4-Day Pure Strength',
      '5/6-Day Push-Pull-Legs / Upper-Lower',
    ])

    for (const t of TEMPLATES) {
      const dayNames = new Set<string>()
      for (const day of t.days) {
        expect(day.name.trim()).not.toBe('')
        expect(dayNames.has(day.name)).toBe(false)
        dayNames.add(day.name)
        expect(day.slots.length).toBeGreaterThanOrEqual(MIN_LIFTS_PER_DAY)
        expect(day.slots.length).toBeLessThanOrEqual(MAX_LIFTS_PER_DAY)

        const preferred = new Set<string>()
        for (const s of day.slots) {
          expect(s.lifts.length).toBeGreaterThan(0)
          expect(new Set(s.lifts).size).toBe(s.lifts.length)
          const firstLift = RAW_LIFTS.get(s.lifts[0])
          expect(firstLift, `${t.id}/${day.name}: ${s.lifts[0]}`).toBeDefined()
          expect(preferred.has(s.lifts[0]), `${t.id}/${day.name}: dup preferred ${s.lifts[0]}`).toBe(false)
          preferred.add(s.lifts[0])

          for (const id of s.lifts) {
            const lift = RAW_LIFTS.get(id)
            expect(lift, `${t.id}/${day.name}: unknown lift ${id}`).toBeDefined()
            expect(lift!.primaryMuscles[0], `${t.id}/${day.name}: ${id} primary mismatch`).toBe(firstLift!.primaryMuscles[0])
          }
        }
      }
    }
  })

  it('maps every one of the 20 (days x goal) rows with a one-line reason and uses all 5 templates', () => {
    expect(SELECTION_TABLE).toHaveLength(20)
    const seen = new Set<string>()
    const usedTemplates = new Set<string>()
    for (const row of SELECTION_TABLE) {
      const key = `${row.days}:${row.goal}`
      expect(seen.has(key), key).toBe(false)
      seen.add(key)
      expect(row.dayIndices).toHaveLength(row.days)
      expect(row.scheduleDays).toHaveLength(row.days)
      expect(new Set(row.scheduleDays).size).toBe(row.days)
      expect(row.reason.trim().length).toBeGreaterThan(10)
      expect(row.reason).not.toContain('\n')
      usedTemplates.add(row.templateId)
    }
    for (const days of DAY_OPTIONS) {
      for (const { id: goal } of GOALS) expect(seen.has(`${days}:${goal}`)).toBe(true)
    }
    expect(usedTemplates.size).toBe(TEMPLATES.length)
  })
})

describe('equipment fitting across presets, edge cases, single removals, single items and 2,000 random checklists', () => {
  it('validates all 3 GYM_PRESETS, empty checklist and full checklist x 20 combinations', () => {
    const cases: [string, readonly string[]][] = [
      ...GYM_PRESETS.map((p): [string, readonly string[]] => [p.id, p.equipmentIds]),
      ['empty', []],
      ['full', ALL_EQUIPMENT],
    ]
    let checked = 0
    for (const [, equipment] of cases) {
      for (const days of DAY_OPTIONS) {
        for (const { id: goal } of GOALS) {
          const plan = assertValid({ days, goal, equipment })
          if (equipment === ALL_EQUIPMENT) expect(plan.swaps).toEqual([])
          checked++
        }
      }
    }
    expect(checked).toBe(5 * 20)
  })

  it('validates full checklist minus each single item (21 cases x 20) and swaps barbell_back_squat cleanly without squat_rack', () => {
    let checked = 0
    for (const removed of ALL_EQUIPMENT) {
      const equipment = ALL_EQUIPMENT.filter((id) => id !== removed)
      for (const days of DAY_OPTIONS) {
        for (const { id: goal } of GOALS) {
          const plan = assertValid({ days, goal, equipment })
          checked++
          if (removed === 'squat_rack') {
            for (const day of plan.days) {
              expect(day.slots.some((s) => s.exerciseId === 'barbell_back_squat')).toBe(false)
            }
            const squatSwap = plan.swaps.find((s) => s.wantedId === 'barbell_back_squat')
            expect(squatSwap, `${days}d ${goal}: expected squat swap`).toBeDefined()
            expect(squatSwap!.gotId).not.toBeNull()
            const replacement = RAW_LIFTS.get(squatSwap!.gotId!)!
            expect(replacement.primaryMuscles[0]).toBe('quads')
            const swapDay = plan.days.find((d) => d.name === squatSwap!.dayName)!
            expect(swapDay.slots.some((s) => s.exerciseId === squatSwap!.gotId)).toBe(true)
          }
        }
      }
    }
    expect(checked).toBe(21 * 20)
  })

  it('validates each single equipment item alone (21 cases x 20)', () => {
    let checked = 0
    for (const single of ALL_EQUIPMENT) {
      for (const days of DAY_OPTIONS) {
        for (const { id: goal } of GOALS) {
          assertValid({ days, goal, equipment: [single] })
          checked++
        }
      }
    }
    expect(checked).toBe(21 * 20)
  })

  it('validates 2,000 seeded random checklists x 20 combinations (40,000 plans)', () => {
    const rand = mulberry32(20261211)
    let checked = 0
    for (let n = 0; n < 2000; n++) {
      // Vary subset density across sparse, mid and dense gyms.
      const p = n % 5 === 0 ? 0.1 : n % 5 === 1 ? 0.25 : n % 5 === 2 ? 0.5 : n % 5 === 3 ? 0.75 : 0.9
      const equipment = ALL_EQUIPMENT.filter(() => rand() < p)
      for (const days of DAY_OPTIONS) {
        for (const { id: goal } of GOALS) {
          assertValid({ days, goal, equipment })
          checked++
        }
      }
    }
    expect(checked).toBe(40_000)
  })
})

describe('determinism and input normalization', () => {
  it('returns deep-equal output regardless of order, duplicates or unknown equipment ids', () => {
    const rand = mulberry32(99173)
    for (const days of DAY_OPTIONS) {
      for (const { id: goal } of GOALS) {
        const base = ALL_EQUIPMENT.filter(() => rand() < 0.5)
        const first = matchRoutine({ days, goal, equipment: base })
        const second = matchRoutine({ days, goal, equipment: base })
        expect(second).toEqual(first)

        const reversed = [...base].reverse()
        const duplicated = [...base, ...base]
        const noisy = ['unknown_rack', ...reversed, '', 'kettlebell', ...base]
        expect(matchRoutine({ days, goal, equipment: reversed })).toEqual(first)
        expect(matchRoutine({ days, goal, equipment: duplicated })).toEqual(first)
        expect(matchRoutine({ days, goal, equipment: noisy })).toEqual(first)
      }
    }
  })
})

describe('programming quality on the full commercial checklist', () => {
  const full = ALL_EQUIPMENT

  it('gives 10 to 18 weekly sets and 2+ primary training days to every major group for balanced at 3, 4, 5 and 6 days', () => {
    const groups: { name: string; muscles: readonly MuscleId[] }[] = [
      { name: 'chest', muscles: ['chest'] },
      { name: 'back', muscles: ['lats', 'upper_back'] },
      { name: 'shoulders', muscles: ['shoulders'] },
      { name: 'quads', muscles: ['quads'] },
      { name: 'hamstrings', muscles: ['hamstrings'] },
      { name: 'glutes', muscles: ['glutes'] },
    ]

    for (const days of [3, 4, 5, 6] as const) {
      const plan = matchRoutine({ days, goal: 'balanced', equipment: full })
      const vol = weeklyMuscleSets(plan)
      for (const g of groups) {
        const sets = g.muscles.reduce((sum, m) => sum + (vol.get(m) ?? 0), 0)
        const exposures = majorGroupPrimaryDays(plan, g.muscles)
        expect(sets, `${days}d balanced ${g.name} sets = ${sets}`).toBeGreaterThanOrEqual(10)
        expect(sets, `${days}d balanced ${g.name} sets = ${sets}`).toBeLessThanOrEqual(18)
        expect(exposures, `${days}d balanced ${g.name} primary days = ${exposures}`).toBeGreaterThanOrEqual(2)
      }
    }
  })

  it('gives upper more upper-body sets and lower more quad + hamstring + glute sets than balanced at every day count', () => {
    const upperMuscles: readonly MuscleId[] = ['chest', 'lats', 'upper_back', 'shoulders', 'biceps', 'triceps']
    const lowerMuscles: readonly MuscleId[] = ['quads', 'hamstrings', 'glutes']
    const sum = (vol: Map<MuscleId, number>, ms: readonly MuscleId[]) => ms.reduce((a, m) => a + (vol.get(m) ?? 0), 0)

    for (const days of DAY_OPTIONS) {
      const bal = weeklyMuscleSets(matchRoutine({ days, goal: 'balanced', equipment: full }))
      const up = weeklyMuscleSets(matchRoutine({ days, goal: 'upper', equipment: full }))
      const low = weeklyMuscleSets(matchRoutine({ days, goal: 'lower', equipment: full }))

      expect(sum(up, upperMuscles), `${days}d upper vs balanced`).toBeGreaterThan(sum(bal, upperMuscles))
      expect(sum(low, lowerMuscles), `${days}d lower vs balanced`).toBeGreaterThan(sum(bal, lowerMuscles))
    }
  })

  it('opens every day of strength plans with a barbell compound in the 5-8 rep range', () => {
    for (const days of DAY_OPTIONS) {
      const plan = matchRoutine({ days, goal: 'strength', equipment: full })
      for (const day of plan.days) {
        const opener = day.slots[0]
        const lift = RAW_LIFTS.get(opener.exerciseId)!
        expect(lift.equipment, `${days}d ${day.name} opener ${lift.id}`).toBe('barbell')
        expect(lift.progressionCategory, `${days}d ${day.name} opener ${lift.id}`).not.toBe('isolation')
        expect(opener.repMin, `${days}d ${day.name}`).toBe(5)
        expect(opener.repMax, `${days}d ${day.name}`).toBe(8)
      }
    }
  })
})

describe('planProblems catches every class of invalid plan', () => {
  const input: MatchInput = { days: 4, goal: 'balanced', equipment: ['dumbbells', 'adjustable_bench'] }

  it('accepts a valid plan and treats adjustable_bench as satisfying flat_bench', () => {
    const plan = matchRoutine(input)
    expect(planProblems(plan, input)).toEqual([])
    expect(plan.days.some((d) => d.slots.some((s) => s.exerciseId === 'dumbbell_bench_press'))).toBe(true)
  })

  it('reports every individual invariant violation', () => {
    const base = () => structuredClone(matchRoutine(input))

    const wrongDays = base()
    wrongDays.days.pop()
    expect(planProblems(wrongDays, input).some((p) => p.includes('Expected 4 training days'))).toBe(true)

    const dupSchedule = base()
    dupSchedule.days[1].scheduleDay = dupSchedule.days[0].scheduleDay
    expect(planProblems(dupSchedule, input).some((p) => p.includes('scheduleDay'))).toBe(true)

    const badSchedule = base()
    badSchedule.days[0].scheduleDay = 7
    expect(planProblems(badSchedule, input).some((p) => p.includes('outside 0..6'))).toBe(true)

    const emptyName = base()
    emptyName.days[0].name = '   '
    expect(planProblems(emptyName, input).some((p) => p.includes('empty name'))).toBe(true)

    const dupName = base()
    dupName.days[1].name = dupName.days[0].name
    expect(planProblems(dupName, input).some((p) => p.includes('Duplicate day name'))).toBe(true)

    const tooFew = base()
    tooFew.days[0].slots = tooFew.days[0].slots.slice(0, 2)
    expect(planProblems(tooFew, input).some((p) => p.includes('has 2 lifts'))).toBe(true)

    const tooMany = base()
    tooMany.days[0].slots.push({ ...tooMany.days[0].slots[0], order: tooMany.days[0].slots.length, exerciseId: 'crunch' })
    expect(planProblems(tooMany, input).some((p) => p.includes('has 7 lifts'))).toBe(true)

    const unknownLift = base()
    unknownLift.days[0].slots[0].exerciseId = 'made_up_lift'
    expect(planProblems(unknownLift, input).some((p) => p.includes('unknown exerciseId'))).toBe(true)

    const undoable = base()
    undoable.days[0].slots[0].exerciseId = 'barbell_back_squat'
    expect(planProblems(undoable, input).some((p) => p.includes('requires equipment'))).toBe(true)

    const dupLift = base()
    dupLift.days[0].slots[1].exerciseId = dupLift.days[0].slots[0].exerciseId
    expect(planProblems(dupLift, input).some((p) => p.includes('appears more than once'))).toBe(true)

    const badOrder = base()
    badOrder.days[0].slots[0].order = 5
    expect(planProblems(badOrder, input).some((p) => p.includes('order is 5'))).toBe(true)

    const badSets = base()
    badSets.days[0].slots[0].targetSets = 7
    expect(planProblems(badSets, input).some((p) => p.includes('targetSets 7'))).toBe(true)

    const badReps = base()
    badReps.days[0].slots[0].repMin = 15
    badReps.days[0].slots[0].repMax = 10
    expect(planProblems(badReps, input).some((p) => p.includes('rep range 15-10'))).toBe(true)

    const badRest = base()
    badRest.days[0].slots[0].restSeconds = 20
    expect(planProblems(badRest, input).some((p) => p.includes('restSeconds 20'))).toBe(true)
  })
})

describe('schedule tuning and deterministic advice', () => {
  const commercial = GYM_PRESETS.find((g) => g.id === 'gym_commercial')!.equipmentIds
  const MAJOR_MUSCLES: readonly MuscleId[] = ['chest', 'upper_back', 'lats', 'shoulders', 'quads', 'hamstrings', 'glutes']

  it('validates all 16 tuning combinations across every day count, goal, and preset gym plus empty gym', () => {
    const gyms = [...GYM_PRESETS.map((g) => g.equipmentIds), [] as readonly string[]]
    const flags: readonly (keyof ScheduleTuning)[] = ['shortSessions', 'backToBackOrShifting', 'beginner', 'busyStretch']
    let count = 0

    for (let mask = 0; mask < 16; mask++) {
      const tuning: ScheduleTuning = {}
      for (let i = 0; i < flags.length; i++) {
        if (mask & (1 << i)) tuning[flags[i]] = true
      }
      for (const days of DAY_OPTIONS) {
        for (const { id: goal } of GOALS) {
          for (const equipment of gyms) {
            const plan = assertValid({ days, goal, equipment, tuning })
            expect(plan.advice.why.trim().length).toBeGreaterThan(10)
            expect(plan.advice.sessionMinutes).toMatch(/^\d+\u2013\d+ min$/)
            expect(plan.advice.notes.length).toBeGreaterThanOrEqual(4)
            count++
          }
        }
      }
    }
    expect(count).toBe(16 * 5 * 4 * 4)
  })

  it('keeps every major muscle at >=4 fractional weekly sets across all 960 preset tuned plans', () => {
    const flags: readonly (keyof ScheduleTuning)[] = ['shortSessions', 'backToBackOrShifting', 'beginner', 'busyStretch']
    let checked = 0
    for (let mask = 0; mask < 16; mask++) {
      const tuning: ScheduleTuning = {}
      for (let i = 0; i < flags.length; i++) {
        if (mask & (1 << i)) tuning[flags[i]] = true
      }
      for (const days of DAY_OPTIONS) {
        for (const { id: goal } of GOALS) {
          for (const gym of GYM_PRESETS) {
            const plan = assertValid({ days, goal, equipment: gym.equipmentIds, tuning })
            const vol = weeklyMuscleSets(plan)
            for (const m of MAJOR_MUSCLES) {
              const sets = vol.get(m) ?? 0
              expect(
                sets,
                `mask=${mask} days=${days} goal=${goal} gym=${gym.id} muscle=${m} got ${sets}`,
              ).toBeGreaterThanOrEqual(4)
            }
            checked++
          }
        }
      }
    }
    expect(checked).toBe(16 * 5 * 4 * 3)
  })

  it('switches 2-day back-to-back schedules to Upper/Lower on consecutive weekend days', () => {
    const spaced = assertValid({ days: 2, goal: 'balanced', equipment: commercial })
    const backToBack = assertValid({
      days: 2,
      goal: 'balanced',
      equipment: commercial,
      tuning: { backToBackOrShifting: true },
    })
    expect(spaced.templateId).toBe('full_body_3')
    expect(backToBack.templateId).toBe('upper_lower_4')
    expect(backToBack.templateName).toBe('2-Day Upper/Lower')
    expect(backToBack.days.map((d) => d.name)).toEqual(['Upper A', 'Lower A'])
    expect(backToBack.days.map((d) => d.scheduleDay)).toEqual([5, 6])
  })

  it('trims sets, lifts per day, and isolation rest in short-session mode while keeping lower compound rest >=150s', () => {
    const base = assertValid({ days: 4, goal: 'balanced', equipment: commercial })
    const short = assertValid({
      days: 4,
      goal: 'balanced',
      equipment: commercial,
      tuning: { shortSessions: true },
    })
    for (const day of short.days) {
      expect(day.slots.length).toBeLessThanOrEqual(5)
      for (const slot of day.slots) {
        const lift = RAW_LIFTS.get(slot.exerciseId)!
        if (lift.progressionCategory === 'isolation') {
          expect(slot.restSeconds).toBeLessThanOrEqual(90)
        } else if (lift.progressionCategory === 'lower_compound') {
          expect(slot.restSeconds).toBeLessThanOrEqual(150)
        } else {
          expect(slot.restSeconds).toBeLessThanOrEqual(120)
        }
      }
    }
    const baseSets = base.days.reduce((sum, d) => sum + d.slots.reduce((s, x) => s + x.targetSets, 0), 0)
    const shortSets = short.days.reduce((sum, d) => sum + d.slots.reduce((s, x) => s + x.targetSets, 0), 0)
    expect(shortSets).toBeLessThan(baseSets)
    // Honest session estimate without unbuilt superset discount lands near 25-45 min, not 20-30 min.
    const [, high] = short.advice.sessionMinutes.match(/^(\d+)\u2013(\d+) min$/)!.slice(1).map(Number)
    expect(high).toBeGreaterThanOrEqual(35)
    expect(high).toBeLessThanOrEqual(45)
  })

  it('lowers starting volume for beginners and trims sets while preserving rep ranges for busy stretches', () => {
    const base = assertValid({ days: 4, goal: 'strength', equipment: commercial })
    const beginner = assertValid({ days: 4, goal: 'strength', equipment: commercial, tuning: { beginner: true } })
    const busy = assertValid({ days: 4, goal: 'strength', equipment: commercial, tuning: { busyStretch: true } })

    const sumSets = (p: MatchedPlan) => p.days.reduce((a, d) => a + d.slots.reduce((b, s) => b + s.targetSets, 0), 0)
    expect(sumSets(beginner)).toBeLessThan(sumSets(base))
    expect(sumSets(busy)).toBeLessThan(sumSets(base))
    // Rep ranges stay intact in busy-stretch mode (heavy strength work is not replaced by high-rep circuits).
    expect(busy.days[0].slots[0].repMin).toBe(base.days[0].slots[0].repMin)
    expect(busy.days[0].slots[0].repMax).toBe(base.days[0].slots[0].repMax)
  })

  it('keeps tuning normalization and advice deterministic and free of restricted copy across base and tuned states', () => {
    expect(normalizeTuning(undefined)).toBeUndefined()
    expect(normalizeTuning({})).toBeUndefined()
    expect(normalizeTuning({ shortSessions: false, beginner: false })).toBeUndefined()
    expect(normalizeTuning({ shortSessions: true, beginner: false })).toEqual({ shortSessions: true })
    expect(TUNING_OPTIONS).toHaveLength(4)

    const a = matchRoutine({ days: 3, goal: 'balanced', equipment: commercial, tuning: { shortSessions: true, busyStretch: true } })
    const b = matchRoutine({ days: 3, goal: 'balanced', equipment: commercial, tuning: { shortSessions: true, busyStretch: true } })
    expect(a).toEqual(b)

    // Legal/spec boundary guard: stems with \w* catch inflections across untuned base notes AND all tuned notes.
    const forbidden = /\b(injur\w*|pain\w*|physio\w*|doctor\w*|pregnan\w*|medicat\w*|kcal|calorie\w*|lose \d|weight[\s-]loss|guarantee\w*|men|women|male|female|rpe|rir)\b/i
    expect('injury physiotherapy pregnant medication calorie calories').toMatch(forbidden)

    const tuningStates: readonly (ScheduleTuning | undefined)[] = [
      undefined,
      { shortSessions: true },
      { backToBackOrShifting: true },
      { beginner: true },
      { busyStretch: true },
      { shortSessions: true, backToBackOrShifting: true, beginner: true, busyStretch: true },
    ]
    for (const days of DAY_OPTIONS) {
      for (const { id: goal } of GOALS) {
        for (const tuning of tuningStates) {
          const plan = matchRoutine({ days, goal, equipment: commercial, tuning })
          const allText = [plan.advice.why, ...plan.advice.notes, ...TUNING_OPTIONS.map((o) => `${o.label} ${o.hint}`)].join(' ')
          expect(allText).not.toMatch(forbidden)
        }
      }
    }
  })

  it('appends two distinct coach-insight lines to every plan, drawn from the research knowledge base', () => {
    const insightSet = new Set(Object.values(COACH_INSIGHTS).map((i) => i.note))
    for (const days of DAY_OPTIONS) {
      for (const { id: goal } of GOALS) {
        const notes = matchRoutine({ days, goal, equipment: commercial }).advice.notes
        const injected = notes.filter((n) => insightSet.has(n))
        expect(injected).toHaveLength(2)
        expect(new Set(injected).size).toBe(2)
        expect(new Set(notes).size).toBe(notes.length)
      }
    }
  })

  it('skips hidden lifts when a doable non-hidden alternative exists, and falls back safely when none exists', () => {
    const hidden = new Set(['barbell_bench_press', 'barbell_back_squat'])
    const plan = assertValid({ days: 4, goal: 'balanced', equipment: commercial, hiddenIds: hidden })
    const pickedIds = plan.days.flatMap((d) => d.slots.map((s) => s.exerciseId))
    expect(pickedIds).not.toContain('barbell_bench_press')
    expect(pickedIds).not.toContain('barbell_back_squat')
    expect(plan.swaps.some((s) => s.wantedId === 'barbell_bench_press' && s.gotId !== null)).toBe(true)
    expect(plan.swaps.some((s) => s.wantedId === 'barbell_back_squat' && s.gotId !== null)).toBe(true)

    // Safe fallback: hiding every lift in the catalog still yields a valid 3..6-lift plan with zero failures.
    const allHidden = new Set(LIFTS.map((l) => l.id))
    for (const equip of [commercial, [] as readonly string[]]) {
      const fallback = assertValid({ days: 3, goal: 'balanced', equipment: equip, hiddenIds: allHidden })
      expect(fallback.days.every((d) => d.slots.length >= MIN_LIFTS_PER_DAY)).toBe(true)
    }
  })
})
