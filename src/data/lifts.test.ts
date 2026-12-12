import { describe, expect, it } from 'vitest'
import { EQUIPMENT, availableEquipment, canDo } from './equipment'
import { LIFTS } from './lifts'
import { MUSCLES } from './muscles'

const equipmentIn = (category: string) => EQUIPMENT.filter((e) => e.category === category).map((e) => e.id as string)
const WEIGHTS = [...equipmentIn('free_weights'), ...equipmentIn('cables'), ...equipmentIn('machines')]
const LOWER = ['quads', 'glutes', 'hamstrings', 'adductors', 'lower_back', 'calves']
const UPPER = ['chest', 'shoulders', 'triceps', 'upper_back', 'lats', 'biceps']
const first = (l: (typeof LIFTS)[number]) => l.primaryMuscles[0]
const dup = (xs: readonly string[]) => xs.length !== new Set(xs).size

describe('catalog identity', () => {
  it('holds 60 to 75 built-in lifts', () => {
    expect(LIFTS.length).toBeGreaterThanOrEqual(60)
    expect(LIFTS.length).toBeLessThanOrEqual(75)
    expect(LIFTS.every((l) => !l.isCustom)).toBe(true)
  })

  it('has unique snake_case ids and unique names', () => {
    const ids = LIFTS.map((l) => l.id)
    expect(dup(ids)).toBe(false)
    for (const id of ids) expect(id, id).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
    expect(dup(LIFTS.map((l) => l.name.trim().toLowerCase()))).toBe(false)
  })

  it('maps every alias to exactly one lift and never to another lift name', () => {
    const names = new Set(LIFTS.map((l) => l.name.trim().toLowerCase()))
    const owner = new Map<string, string>()
    for (const l of LIFTS) {
      for (const a of l.aliases) {
        const k = a.trim().toLowerCase()
        expect(k, `${l.id} has an empty alias`).not.toBe('')
        expect(owner.get(k), `alias "${a}" is on both ${owner.get(k)} and ${l.id}`).toBeUndefined()
        expect(names.has(k) && k !== l.name.trim().toLowerCase(), `alias "${a}" equals another lift's name`).toBe(false)
        owner.set(k, l.id)
      }
    }
  })
})

describe('catalog references and rules', () => {
  const equipmentIds = new Set(EQUIPMENT.map((e) => e.id as string))
  const muscleIds = new Set(MUSCLES.map((m) => m.id as string))

  it('uses only known equipment and muscle ids, without duplicates or overlap', () => {
    for (const l of LIFTS) {
      for (const id of l.requiredEquipment) expect(equipmentIds.has(id), `${l.id}: equipment ${id}`).toBe(true)
      for (const id of [...l.primaryMuscles, ...l.secondaryMuscles]) expect(muscleIds.has(id), `${l.id}: muscle ${id}`).toBe(true)
      expect(dup(l.requiredEquipment), `${l.id}: duplicate equipment`).toBe(false)
      expect(dup(l.primaryMuscles), `${l.id}: duplicate primary`).toBe(false)
      expect(dup(l.secondaryMuscles), `${l.id}: duplicate secondary`).toBe(false)
      expect(l.primaryMuscles.length, `${l.id}: needs a primary muscle`).toBeGreaterThan(0)
      expect(l.primaryMuscles.filter((m) => l.secondaryMuscles.includes(m)), `${l.id}: muscle both primary and secondary`).toEqual([])
    }
  })

  it('keeps the equipment kind consistent with required equipment and load mode', () => {
    for (const l of LIFTS) {
      const req = l.requiredEquipment as string[]
      const has = (ids: string[]) => ids.some((id) => req.includes(id))
      // barbell: a barbell or EZ bar. dumbbell: dumbbells. cable: a cable item. machine: a machine item.
      if (l.equipment === 'barbell') expect(has(['barbell', 'ez_bar']), l.id).toBe(true)
      if (l.equipment === 'dumbbell') expect(req, l.id).toContain('dumbbells')
      if (l.equipment === 'cable') expect(has(equipmentIn('cables')), l.id).toBe(true)
      if (l.equipment === 'machine') expect(has(equipmentIn('machines')), l.id).toBe(true)
      // bodyweight: no weights, cables or machines (bars and benches are fine).
      if (l.equipment === 'bodyweight') expect(has(WEIGHTS), l.id).toBe(false)
      // bodyweight kind <=> bodyweight_plus_extra; assisted <=> the assisted machine.
      expect(l.loadMode === 'bodyweight_plus_extra', `${l.id}: bodyweight_plus_extra only on bodyweight lifts`).toBe(l.equipment === 'bodyweight')
      expect(l.loadMode === 'assisted', `${l.id}: assisted iff assisted_machine`).toBe(req.includes('assisted_machine'))
    }
  })

  it('matches lower and upper compound categories to the primary muscle', () => {
    for (const l of LIFTS) {
      if (l.progressionCategory === 'lower_compound') expect(LOWER, l.id).toContain(first(l))
      if (l.progressionCategory === 'upper_compound') expect(UPPER, l.id).toContain(first(l))
    }
  })

  it('keeps rep ranges and rest inside the programming bounds', () => {
    for (const l of LIFTS) {
      const { min, max } = l.defaultRepRange
      expect(min, l.id).toBeLessThan(max)
      const r = l.defaultRestSeconds
      if (l.trackingMode === 'seconds') {
        expect(min, l.id).toBeGreaterThanOrEqual(15)
        expect(min, l.id).toBeLessThanOrEqual(60)
        expect(max, l.id).toBeGreaterThanOrEqual(30)
        expect(max, l.id).toBeLessThanOrEqual(120)
        expect(r, l.id).toBeGreaterThanOrEqual(45)
        expect(r, l.id).toBeLessThanOrEqual(120)
      } else if (l.progressionCategory === 'isolation') {
        expect(min, l.id).toBeGreaterThanOrEqual(8)
        expect(min, l.id).toBeLessThanOrEqual(15)
        expect(max, l.id).toBeGreaterThanOrEqual(12)
        expect(max, l.id).toBeLessThanOrEqual(20)
        expect(r, l.id).toBeGreaterThanOrEqual(75)
        expect(r, l.id).toBeLessThanOrEqual(120)
      } else {
        expect(min, l.id).toBeGreaterThanOrEqual(5)
        expect(min, l.id).toBeLessThanOrEqual(10)
        expect(max, l.id).toBeGreaterThanOrEqual(8)
        expect(max, l.id).toBeLessThanOrEqual(15)
        expect(r, l.id).toBeGreaterThanOrEqual(90)
        expect(r, l.id).toBeLessThanOrEqual(180)
      }
    }
  })

  it('has three short plain cues per lift and never reuses one', () => {
    const seen = new Set<string>()
    for (const l of LIFTS) {
      expect(l.cues, l.id).not.toBeNull()
      for (const text of [l.cues!.setup, l.cues!.execution, l.cues!.mistake]) {
        expect(text.trim(), `${l.id}: empty cue`).not.toBe('')
        expect(text.length, `${l.id}: cue over 120 chars`).toBeLessThanOrEqual(120)
        expect(text, `${l.id}: exclamation mark`).not.toContain('!')
        expect(/\p{Extended_Pictographic}/u.test(text), `${l.id}: emoji`).toBe(false)
        const k = text.trim().toLowerCase()
        expect(seen.has(k), `${l.id}: cue reused: ${text}`).toBe(false)
        seen.add(k)
      }
    }
  })
})

describe('catalog coverage', () => {
  it('requires every equipment item in at least one lift', () => {
    for (const e of EQUIPMENT) expect(LIFTS.some((l) => (l.requiredEquipment as string[]).includes(e.id)), e.id).toBe(true)
  })

  it('leads with every muscle often enough', () => {
    for (const m of MUSCLES) {
      const n = LIFTS.filter((l) => first(l) === m.id).length
      expect(n, m.id).toBeGreaterThanOrEqual(m.id === 'forearms' || m.id === 'adductors' ? 1 : 2)
    }
  })

  it.each([
    ['dumbbells and an adjustable bench', ['dumbbells', 'adjustable_bench']],
    ['a barbell, squat rack and flat bench', ['barbell', 'squat_rack', 'flat_bench']],
  ])('keeps every muscle but forearms and adductors trainable with %s', (_label, checked) => {
    const have = availableEquipment(checked)
    for (const m of MUSCLES) {
      if (m.id === 'forearms' || m.id === 'adductors') continue
      expect(LIFTS.some((l) => first(l) === m.id && canDo(l, have)), m.id).toBe(true)
    }
  })

  it('has at least nine rep-based lifts that need no equipment, covering the key muscles', () => {
    const free = LIFTS.filter((l) => l.requiredEquipment.length === 0 && l.trackingMode !== 'seconds')
    expect(free.length).toBeGreaterThanOrEqual(9)
    for (const m of ['chest', 'shoulders', 'quads', 'glutes', 'calves', 'upper_back', 'lower_back']) {
      expect(free.some((l) => first(l) === m), m).toBe(true)
    }
    expect(free.filter((l) => first(l) === 'abs').length).toBeGreaterThanOrEqual(2)
    expect(free.some((l) => first(l) === 'hamstrings' || first(l) === 'glutes')).toBe(true)
    expect(free.some((l) => /hold|plank|hang\b/i.test(l.name)), 'no timed holds').toBe(false)
    expect(free.some((l) => first(l) === 'lats' || first(l) === 'biceps')).toBe(false)
  })

  it('includes the built-in timed lifts with seconds tracking mode', () => {
    const timed = LIFTS.filter((l) => l.trackingMode === 'seconds')
    expect(timed.map((l) => l.id)).toEqual(['forearm_plank', 'dumbbell_farmers_carry', 'dead_hang'])
  })

  it('includes the named staples with the right equipment and load mode', () => {
    const by = (id: string) => LIFTS.find((l) => l.id === id)
    const spec: [string, string[], string][] = [
      ['pull_up', ['pull_up_bar'], 'bodyweight_plus_extra'],
      ['chin_up', ['pull_up_bar'], 'bodyweight_plus_extra'],
      ['dip', ['dip_bars'], 'bodyweight_plus_extra'],
      ['assisted_pull_up', ['assisted_machine'], 'assisted'],
      ['assisted_dip', ['assisted_machine'], 'assisted'],
      ['barbell_back_squat', ['barbell', 'squat_rack'], 'external'],
      ['barbell_bench_press', ['barbell', 'flat_bench', 'squat_rack'], 'external'],
      ['barbell_deadlift', ['barbell'], 'external'],
      ['barbell_romanian_deadlift', ['barbell'], 'external'],
    ]
    for (const [id, req, mode] of spec) {
      expect(by(id), id).toBeDefined()
      expect([...by(id)!.requiredEquipment].sort(), id).toEqual([...req].sort())
      expect(by(id)!.loadMode, id).toBe(mode)
    }
    for (const id of ['barbell_overhead_press', 'barbell_bent_over_row', 'barbell_hip_thrust']) expect(by(id), id).toBeDefined()
  })
})
