import { beforeEach, describe, expect, it } from 'vitest'
import { assignDay, deleteRoutine, getSettings, listRoutines, replacePlan, saveRoutine, seedBuiltInLifts, type PlanDay, type RoutineSlot } from './index'
import { db } from './schema'

const slot = (over: Partial<RoutineSlot> = {}): RoutineSlot => ({
  exerciseId: 'barbell_back_squat',
  order: 0,
  targetSets: 3,
  repMin: 6,
  repMax: 10,
  restSeconds: 150,
  ...over,
})

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  await seedBuiltInLifts()
})

describe('saveRoutine, listRoutines and deleteRoutine', () => {
  it('creates, updates and deletes a routine round trip', async () => {
    const created = await saveRoutine({
      name: '  Push day  ',
      scheduleDays: [3, 0],
      slots: [slot({ exerciseId: 'push_up', order: 99, incrementOverrideKg: 2.5 })],
    })
    expect(created.id).toMatch(/^routine_/)
    expect(created).toMatchObject({
      name: 'Push day',
      isTemplate: false,
      scheduleDays: [0, 3],
      slots: [{ exerciseId: 'push_up', order: 0, targetSets: 3, repMin: 6, repMax: 10, restSeconds: 150, incrementOverrideKg: 2.5 }],
    })
    expect(await db.routines.get(created.id)).toEqual(created)

    const updated = await saveRoutine({
      id: created.id,
      name: 'Push A',
      scheduleDays: [1],
      slots: [slot({ exerciseId: 'barbell_back_squat', repMin: 5, repMax: 5 })],
    })
    expect(updated.id).toBe(created.id)
    expect(updated.name).toBe('Push A')
    expect(updated.scheduleDays).toEqual([1])
    expect(updated.slots[0]).toMatchObject({ repMin: 5, repMax: 5, order: 0 })
    expect(await db.routines.get(created.id)).toEqual(updated)

    await deleteRoutine(created.id)
    expect(await db.routines.get(created.id)).toBeUndefined()
    // Deleting an already-gone id is a safe no-op.
    await expect(deleteRoutine(created.id)).resolves.toBeUndefined()
  })

  it('allows saving an empty routine with zero lifts', async () => {
    const empty = await saveRoutine({ name: 'New routine', scheduleDays: [], slots: [] })
    expect(empty.slots).toEqual([])
    expect(await listRoutines()).toEqual([empty])
  })

  it('rewrites slot order to 0..n-1 in list order', async () => {
    const r = await saveRoutine({
      name: 'Full body',
      scheduleDays: [0],
      slots: [
        slot({ exerciseId: 'barbell_back_squat', order: 5 }),
        slot({ exerciseId: 'push_up', order: 1 }),
        slot({ exerciseId: 'leg_press', order: 99 }),
      ],
    })
    expect(r.slots.map((s) => [s.exerciseId, s.order])).toEqual([
      ['barbell_back_squat', 0],
      ['push_up', 1],
      ['leg_press', 2],
    ])
  })

  it('lists only user routines ordered by earliest schedule day, unscheduled last, then name', async () => {
    await db.routines.add({ id: 'tpl_1', name: 'A Template', isTemplate: true, scheduleDays: [0], slots: [] })
    await saveRoutine({ name: 'Zeta unscheduled', scheduleDays: [], slots: [] })
    await saveRoutine({ name: 'Alpha unscheduled', scheduleDays: [], slots: [] })
    await saveRoutine({ name: 'Wednesday work', scheduleDays: [5, 2], slots: [] })
    await saveRoutine({ name: 'Monday work', scheduleDays: [3, 0], slots: [] })
    await saveRoutine({ name: 'Tuesday work', scheduleDays: [1], slots: [] })

    const list = await listRoutines()
    expect(list.map((r) => r.name)).toEqual([
      'Monday work',
      'Tuesday work',
      'Wednesday work',
      'Alpha unscheduled',
      'Zeta unscheduled',
    ])
  })

  it('persists valid 2-slot supersetGroup pairs and cleans orphans or 3-lift chains on save', async () => {
    const saved = await saveRoutine({
      name: 'Superset Upper',
      scheduleDays: [0],
      slots: [
        slot({ exerciseId: 'barbell_bench_press', supersetGroup: 'ss_1' }),
        slot({ exerciseId: 'cable_seated_row', supersetGroup: 'ss_1' }),
        slot({ exerciseId: 'push_up', supersetGroup: 'orphan' }),
        slot({ exerciseId: 'leg_press', supersetGroup: 'giant' }),
        slot({ exerciseId: 'barbell_back_squat', supersetGroup: 'giant' }),
        slot({ exerciseId: 'dumbbell_lateral_raise', supersetGroup: 'giant' }),
      ],
    })
    expect(saved.slots.map((s) => s.supersetGroup)).toEqual(['ss_1', 'ss_1', undefined, undefined, undefined, undefined])
    await expect(
      saveRoutine({ name: 'Bad link', scheduleDays: [], slots: [slot({ supersetGroup: '   ' })] }),
    ).rejects.toThrow(/superset/i)
  })
})

describe('saveRoutine validation', () => {
  const bad: [string, Partial<Parameters<typeof saveRoutine>[0]>][] = [
    ['an empty name', { name: '   ' }],
    ['a name over 40 characters', { name: 'x'.repeat(41) }],
    ['more than 20 slots', { slots: Array.from({ length: 21 }, () => slot()) }],
    ['an unknown exerciseId', { slots: [slot({ exerciseId: 'does_not_exist' })] }],
    ['zero working sets', { slots: [slot({ targetSets: 0 })] }],
    ['more than 10 working sets', { slots: [slot({ targetSets: 11 })] }],
    ['fractional working sets', { slots: [slot({ targetSets: 3.5 })] }],
    ['repMin below 1', { slots: [slot({ repMin: 0, repMax: 8 })] }],
    ['repMin above repMax', { slots: [slot({ repMin: 12, repMax: 8 })] }],
    ['repMax above 50', { slots: [slot({ repMin: 8, repMax: 51 })] }],
    ['fractional reps', { slots: [slot({ repMin: 6.5, repMax: 10 })] }],
    ['negative rest', { slots: [slot({ restSeconds: -15 })] }],
    ['rest above 600', { slots: [slot({ restSeconds: 601 })] }],
    ['fractional rest', { slots: [slot({ restSeconds: 90.5 })] }],
    ['invalid increment override', { slots: [slot({ incrementOverrideKg: 0 })] }],
    ['negative schedule day', { scheduleDays: [-1] }],
    ['schedule day above 6', { scheduleDays: [7] }],
    ['fractional schedule day', { scheduleDays: [1.5] }],
    ['duplicate schedule days', { scheduleDays: [2, 2] }],
  ]

  it.each(bad)('rejects %s and leaves routines unchanged', async (_label, over) => {
    const existing = await saveRoutine({ name: 'Keep me', scheduleDays: [0], slots: [slot()] })
    await expect(
      saveRoutine({ name: 'Bad routine', scheduleDays: [1], slots: [slot()], ...over }),
    ).rejects.toThrow(/\S/)
    expect(await db.routines.toArray()).toEqual([existing])
  })

  it('rejects updating an unknown id or a template id', async () => {
    await db.routines.add({ id: 'tpl_fixed', name: 'Template', isTemplate: true, scheduleDays: [0], slots: [] })
    await expect(saveRoutine({ id: 'routine_missing', name: 'Ghost', scheduleDays: [], slots: [] })).rejects.toThrow(/no longer exists/)
    await expect(saveRoutine({ id: 'tpl_fixed', name: 'Hacked', scheduleDays: [], slots: [] })).rejects.toThrow(/no longer exists/)
    expect((await db.routines.get('tpl_fixed'))?.name).toBe('Template')
  })
})

describe('one routine per day (saveRoutine and assignDay)', () => {
  it('moves claimed days off other routines on save', async () => {
    const upper = await saveRoutine({ name: 'Upper A', scheduleDays: [0, 3], slots: [slot()] })
    const lower = await saveRoutine({ name: 'Lower A', scheduleDays: [1, 4], slots: [slot()] })

    const push = await saveRoutine({ name: 'Push', scheduleDays: [0, 1], slots: [slot()] })
    expect((await db.routines.get(upper.id))?.scheduleDays).toEqual([3])
    expect((await db.routines.get(lower.id))?.scheduleDays).toEqual([4])
    expect((await db.routines.get(push.id))?.scheduleDays).toEqual([0, 1])
  })

  it('moves a single day with assignDay and clears it with null', async () => {
    const a = await saveRoutine({ name: 'Upper A', scheduleDays: [0, 2], slots: [] })
    const b = await saveRoutine({ name: 'Lower A', scheduleDays: [1], slots: [] })

    await assignDay(2, b.id)
    expect((await db.routines.get(a.id))?.scheduleDays).toEqual([0])
    expect((await db.routines.get(b.id))?.scheduleDays).toEqual([1, 2])

    await assignDay(1, null)
    expect((await db.routines.get(b.id))?.scheduleDays).toEqual([2])
  })

  it('rejects bad day or unknown routine id in assignDay without changing data', async () => {
    const a = await saveRoutine({ name: 'Upper A', scheduleDays: [0], slots: [] })
    await expect(assignDay(7, a.id)).rejects.toThrow()
    await expect(assignDay(-1, null)).rejects.toThrow()
    await expect(assignDay(2, 'routine_missing')).rejects.toThrow(/no longer exists/)
    expect((await db.routines.get(a.id))?.scheduleDays).toEqual([0])
  })
})

describe('replacePlan', () => {
  const profile = { daysPerWeek: 2, focus: 'balanced', equipment: ['barbell', 'squat_rack'] }
  const goodDays: PlanDay[] = [
    { name: 'Upper', scheduleDay: 0, slots: [slot({ exerciseId: 'push_up', order: 4 })] },
    { name: 'Lower', scheduleDay: 3, slots: [slot({ exerciseId: 'barbell_back_squat', order: 2 })] },
  ]

  it('replaces all user routines, preserves templates, and writes onboardingProfile', async () => {
    await db.routines.add({ id: 'tpl_keep', name: 'Built-in', isTemplate: true, scheduleDays: [0], slots: [] })
    const old = await saveRoutine({ name: 'Old routine', scheduleDays: [1], slots: [] })

    const saved = await replacePlan(goodDays, profile)
    expect(saved).toHaveLength(2)
    expect(saved.map((r) => [r.name, r.scheduleDays, r.isTemplate])).toEqual([
      ['Upper', [0], false],
      ['Lower', [3], false],
    ])
    expect(saved[0].slots[0].order).toBe(0)
    expect(await db.routines.get(old.id)).toBeUndefined()
    expect(await db.routines.get('tpl_keep')).toBeDefined()
    expect((await getSettings()).onboardingProfile).toEqual(profile)
  })

  it('rolls back completely when one day in the plan is invalid', async () => {
    const existing = await saveRoutine({ name: 'Keep existing', scheduleDays: [2], slots: [slot()] })
    await db.settings.put({ key: 'onboardingProfile', value: { daysPerWeek: 3, focus: 'upper', equipment: ['dumbbells'] } })

    const badPlan: PlanDay[] = [
      goodDays[0],
      { name: 'Broken day', scheduleDay: 4, slots: [slot({ exerciseId: 'nope_lift' })] },
    ]
    await expect(replacePlan(badPlan, profile)).rejects.toThrow(/no longer exists/)
    expect(await listRoutines()).toEqual([existing])
    expect((await getSettings()).onboardingProfile).toEqual({ daysPerWeek: 3, focus: 'upper', equipment: ['dumbbells'] })

    const dupDayPlan: PlanDay[] = [
      goodDays[0],
      { name: 'Same day', scheduleDay: 0, slots: [slot()] },
    ]
    await expect(replacePlan(dupDayPlan, profile)).rejects.toThrow(/used once/)
    expect(await listRoutines()).toEqual([existing])

    await expect(replacePlan([], profile)).rejects.toThrow(/at least one/)
    expect(await listRoutines()).toEqual([existing])
  })
})
