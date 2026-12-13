import { beforeEach, describe, expect, it } from 'vitest'
import { LIFTS } from '../data/lifts'
import { createCustomLift, deleteCustomLift, getSettings, listLifts, seedBuiltInLifts, updateCustomLift, updateSettings, type CustomLiftInput } from './index'
import { db } from './schema'

const input = (over: Partial<CustomLiftInput> = {}): CustomLiftInput => ({
  name: 'Zercher squat', equipment: 'barbell', requiredEquipment: ['barbell'], loadMode: 'external',
  progressionCategory: 'lower_compound', primaryMuscles: ['quads'], ...over,
})

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('seedBuiltInLifts', () => {
  it('writes the catalog and is idempotent', async () => {
    await seedBuiltInLifts()
    const once = await db.exercises.orderBy('id').toArray()
    await seedBuiltInLifts()
    expect(await db.exercises.orderBy('id').toArray()).toEqual(once)
    expect(once).toHaveLength(LIFTS.length)
  })

  it('restores a tampered built-in row', async () => {
    await seedBuiltInLifts()
    await db.exercises.update('push_up', { name: 'Broken', defaultRestSeconds: 1 })
    await seedBuiltInLifts()
    expect(await db.exercises.get('push_up')).toEqual(LIFTS.find((l) => l.id === 'push_up'))
  })

  it('removes a stale built-in row but keeps custom lifts', async () => {
    const custom = await createCustomLift(input())
    await db.exercises.add({ ...LIFTS[0], id: 'retired_lift', name: 'Retired lift', aliases: [] })
    await seedBuiltInLifts()
    expect(await db.exercises.get('retired_lift')).toBeUndefined()
    expect(await db.exercises.get(custom.id)).toEqual(custom)
  })
})

describe('listLifts', () => {
  it('returns built-ins and custom lifts sorted by name', async () => {
    await seedBuiltInLifts()
    await createCustomLift(input({ name: 'Aardvark curl' }))
    const names = (await listLifts()).map((l) => l.name)
    expect(names).toHaveLength(LIFTS.length + 1)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
    expect(names[0]).toBe('Aardvark curl')
  })
})

describe('custom lift validation', () => {
  const bad: [string, Partial<CustomLiftInput>][] = [
    ['an empty name', { name: '   ' }],
    ['a name over 60 characters', { name: 'x'.repeat(61) }],
    ['a name matching a built-in name', { name: 'barbell BACK squat' }],
    ['a name matching a built-in alias', { name: ' bench press (barbell) ' }],
    ['an unknown equipment kind', { equipment: 'kettlebell' as never }],
    ['an unknown load mode', { loadMode: 'magic' as never }],
    ['an unknown category', { progressionCategory: 'cardio' as never }],
    ['an unknown required equipment id', { requiredEquipment: ['jetpack' as never] }],
    ['no primary muscle', { primaryMuscles: [] }],
    ['an unknown primary muscle', { primaryMuscles: ['neck' as never] }],
    ['an unknown secondary muscle', { secondaryMuscles: ['neck' as never] }],
    ['min equal to max', { defaultRepRange: { min: 8, max: 8 } }],
    ['min of zero', { defaultRepRange: { min: 0, max: 8 } }],
    ['max over 50', { defaultRepRange: { min: 8, max: 51 } }],
    ['a fractional rep range', { defaultRepRange: { min: 5.5, max: 8 } }],
    ['negative rest', { defaultRestSeconds: -1 }],
    ['rest over 600', { defaultRestSeconds: 601 }],
  ]
  it.each(bad)('rejects %s', async (_label, over) => {
    await seedBuiltInLifts()
    await expect(createCustomLift(input(over))).rejects.toThrow(/\S/)
    expect((await db.exercises.toArray()).some((e) => e.isCustom)).toBe(false)
  })

  it('rejects a duplicate of another custom lift, case-insensitively', async () => {
    await createCustomLift(input())
    await expect(createCustomLift(input({ name: 'ZERCHER SQUAT' }))).rejects.toThrow(/already exists/)
  })

  it('applies defaults from the progression category', async () => {
    const compound = await createCustomLift(input())
    const iso = await createCustomLift(input({ name: 'Wrist roller', progressionCategory: 'isolation', requiredEquipment: [] }))
    expect(compound).toMatchObject({ defaultRepRange: { min: 6, max: 10 }, defaultRestSeconds: 150, cues: null, isCustom: true, aliases: [], secondaryMuscles: [] })
    expect(iso).toMatchObject({ defaultRepRange: { min: 10, max: 15 }, defaultRestSeconds: 90 })
    expect(compound.id).toMatch(/^custom_/)
  })
})

describe('custom lift lifecycle', () => {
  it('creates, updates (keeping its own name valid) and deletes', async () => {
    const lift = await createCustomLift(input())
    expect(await db.exercises.get(lift.id)).toEqual(lift)
    const next = await updateCustomLift(lift.id, { name: 'Zercher squat', defaultRestSeconds: 200, primaryMuscles: ['glutes'] })
    expect(next).toMatchObject({ id: lift.id, defaultRestSeconds: 200, primaryMuscles: ['glutes'], isCustom: true })
    expect(await db.exercises.get(lift.id)).toEqual(next)
    await expect(updateCustomLift(lift.id, { defaultRestSeconds: 900 })).rejects.toThrow(/Rest/)
    expect(await db.exercises.get(lift.id)).toEqual(next)
    await deleteCustomLift(lift.id)
    expect(await db.exercises.get(lift.id)).toBeUndefined()
  })

  it('refuses to edit or delete built-in lifts', async () => {
    await seedBuiltInLifts()
    await expect(updateCustomLift('push_up', { name: 'Press-up' })).rejects.toThrow(/Built-in/)
    await expect(deleteCustomLift('push_up')).rejects.toThrow(/Built-in/)
    expect(await db.exercises.get('push_up')).toBeDefined()
  })

  it('refuses to delete a lift used by a routine, naming the routine', async () => {
    const lift = await createCustomLift(input())
    await db.routines.add({ id: 'r1', name: 'Leg day', isTemplate: false, scheduleDays: [1], slots: [{ exerciseId: lift.id, order: 0, targetSets: 3, repMin: 6, repMax: 10, restSeconds: 150 }] })
    await expect(deleteCustomLift(lift.id)).rejects.toThrow(/Leg day/)
    expect(await db.exercises.get(lift.id)).toBeDefined()
  })

  it('refuses to delete a lift with logged sets, and allows it for another lift', async () => {
    const lift = await createCustomLift(input())
    const other = await createCustomLift(input({ name: 'Other lift' }))
    await db.loggedSets.add({
      id: 's1', sessionId: 'x', exerciseId: lift.id, repRangeKey: '6-10', setOrder: 1, setType: 'working',
      weightKg: 60, displayWeight: 60, loggedUnit: 'kg', reps: 8, isOffDayFrozen: false, completedAt: '2026-01-02T10:00:00.000Z',
    })
    await expect(deleteCustomLift(lift.id)).rejects.toThrow(/Rename it instead/)
    await deleteCustomLift(other.id)
    expect(await db.exercises.get(lift.id)).toBeDefined()
  })

  it('cleans a custom lift progression rule on deletion while keeping other rules intact', async () => {
    const custom = await createCustomLift(input({ name: 'Belt squat' }))
    await updateSettings({
      progressionRules: {
        [custom.id]: 'linear',
        barbell_bench_press: 'hold',
      },
    })
    await deleteCustomLift(custom.id)
    expect(await db.exercises.get(custom.id)).toBeUndefined()
    expect((await getSettings()).progressionRules).toEqual({ barbell_bench_press: 'hold' })
  })
})
