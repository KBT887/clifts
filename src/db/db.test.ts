import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, exportBackupJson, exportCsv, getSettings, importBackupJson, requestPersistence, updateSettings, wipeAllData } from './index'
import { db, TABLE_NAMES } from './schema'
import { makeStoredWeight } from '../lib/units'

const set = (id: string, over: Record<string, unknown> = {}) => ({
  id, sessionId: 's1', exerciseId: 'bench', repRangeKey: '5-8', setOrder: 1, setType: 'working' as const,
  ...makeStoredWeight(135, 'lb'), reps: 5, isOffDayFrozen: false, completedAt: '2026-01-02T10:00:00.000Z', ...over,
})
const stub = { aliases: [], equipment: 'dumbbell' as const, requiredEquipment: [], loadMode: 'external' as const, progressionCategory: 'isolation' as const, primaryMuscles: [], secondaryMuscles: [], defaultRepRange: { min: 8, max: 12 }, defaultRestSeconds: 90, cues: null, isCustom: true }
const text = (b: Blob) => b.text()
const file = (o: unknown) => new Blob([typeof o === 'string' ? o : JSON.stringify(o)])

/** Every row of every table, sorted, so "untouched" means the whole database. */
async function dump() {
  const out: Record<string, unknown[]> = {}
  for (const t of db.tables) out[t.name] = (await t.toArray()).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
  return out
}

/** One valid row in each of the 10 backup tables. */
async function seedEveryTable() {
  await updateSettings({ theme: 'light' })
  await db.gymProfiles.add({ id: 'gym1', name: 'Home', equipmentIds: ['barbell'], barWeightLb: 45, barWeightKg: 20, platesLb: [45, 25, 2.5], platesKg: [20, 10, 1.25], dumbbellWeightsLb: [], dumbbellWeightsKg: [], autoWarmupSets: true })
  await db.exercises.add({ id: 'bench', name: 'Bench Press', aliases: ['Bench Press (Barbell)'], equipment: 'barbell', requiredEquipment: ['barbell'], loadMode: 'external', progressionCategory: 'upper_compound', primaryMuscles: ['chest'], secondaryMuscles: [], defaultRepRange: { min: 5, max: 8 }, defaultRestSeconds: 180, cues: { setup: 'a', execution: 'b', mistake: 'c' }, isCustom: false })
  await db.exercises.add({ id: 'custom_plank', name: 'Plank', aliases: [], equipment: 'bodyweight', requiredEquipment: [], loadMode: 'bodyweight_plus_extra', progressionCategory: 'isolation', primaryMuscles: ['abs'], secondaryMuscles: [], defaultRepRange: { min: 30, max: 600 }, defaultRestSeconds: 0, trackingMode: 'seconds', cues: null, isCustom: true })
  await db.routines.add({ id: 'r1', name: 'Upper', isTemplate: false, scheduleDays: [0, 6], slots: [{ exerciseId: 'bench', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120, incrementOverrideKg: 2.5, supersetGroup: 'ss_1' }] })
  await db.activeSession.add({
    id: 'current', routineId: 'r1', routineSnapshotName: 'Upper', startedAt: '2026-01-03T10:00:00.000Z', isOffDayFrozen: false, restTimerEndAt: null,
    draftSets: [
      { id: 'd1', slotIndex: 0, exerciseId: 'bench', repRangeKey: '5-8', setOrder: 1, setType: 'working', weight: 135, unit: 'lb', reps: 5, completed: false, completedAt: null },
      { id: 'd2', slotIndex: 0, exerciseId: 'bench', repRangeKey: '5-8', setOrder: 2, setType: 'working', weight: null, unit: 'lb', reps: 0, completed: false, completedAt: null },
    ],
    swappedSlots: [{ slotIndex: 0, fromExerciseId: 'bench', toExerciseId: 'bench' }],
  })
  await db.sessions.add({ id: 's1', startedAt: '2026-01-02T09:30:00.000Z', completedAt: '2026-01-02T10:30:00.000Z', routineId: 'r1', routineSnapshotName: 'Upper', isOffDayFrozen: false, notes: '', source: 'live' })
  await db.loggedSets.add(set('a', { repsLeft: 2, supersetGroup: 'ss_1' }))
  await db.progressionState.add({ stateKey: 'bench|5-8', exerciseId: 'bench', repRangeKey: '5-8', currentTargetWeightKg: 61.23, currentTargetDisplayWeight: 135, currentUnit: 'lb', consecutiveMissCount: 0, pendingResetConfirm: false, tempRepMaxBonus: 0, lastEvaluatedSessionId: 's1', reasonSummary: 'Hit the top' })
  await db.bodyLog.add({ id: 'b1', kind: 'weight', date: '2026-01-02', value: 80, typedValue: 80, typedUnit: 'kg', createdAt: '2026-01-02T08:00:00.000Z' })
  await db.liftNotes.add({ id: 'bench', note: 'Pin 4' })
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('settings', () => {
  it('returns defaults, then merges updates', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS)
    const next = await updateSettings({ unitSystem: 'kg', completedWorkoutsCount: 3 })
    expect(next.unitSystem).toBe('kg')
    expect(next.theme).toBe('dark')
    expect((await getSettings()).completedWorkoutsCount).toBe(3)
  })
})

describe('persistence', () => {
  it('is false when the API is missing', async () => {
    expect(await requestPersistence()).toBe(false)
  })
})

describe('backup', () => {
  it('round trips every table including supersetGroup and restores older backups without it', async () => {
    await updateSettings({ theme: 'light' })
    await db.exercises.add({ id: 'bench', name: 'Bench Press', aliases: [], equipment: 'barbell', requiredEquipment: ['barbell', 'flat_bench'], loadMode: 'external', progressionCategory: 'upper_compound', primaryMuscles: ['chest'], secondaryMuscles: [], defaultRepRange: { min: 5, max: 8 }, defaultRestSeconds: 180, cues: null, isCustom: false })
    await db.routines.add({
      id: 'r1',
      name: 'Paired Upper',
      isTemplate: false,
      scheduleDays: [0],
      slots: [
        { exerciseId: 'bench', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120, supersetGroup: 'ss_1' },
        { exerciseId: 'bench', order: 1, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 90, supersetGroup: 'ss_1' },
      ],
    })
    await db.loggedSets.add(set('a', { repsLeft: 0 }))
    const blob = await exportBackupJson()
    const parsed = JSON.parse(await text(blob))
    expect(parsed).toMatchObject({ app: 'clifts', schemaVersion: 1 })
    expect(Object.keys(parsed.tables).sort()).toEqual([...TABLE_NAMES].sort())
    await Promise.all(db.tables.map((t) => t.clear()))
    await importBackupJson(blob)
    expect((await getSettings()).theme).toBe('light')
    expect(await db.loggedSets.get('a')).toEqual(set('a', { repsLeft: 0 }))
    expect((await db.routines.get('r1'))?.slots.map((s) => s.supersetGroup)).toEqual(['ss_1', 'ss_1'])

    // Older backup with no supersetGroup field restores cleanly
    const legacy = JSON.parse(await text(blob))
    legacy.tables.routines[0].slots.forEach((sl: Record<string, unknown>) => delete sl.supersetGroup)
    await importBackupJson(file(legacy))
    expect((await db.routines.get('r1'))?.slots.every((s) => s.supersetGroup === undefined)).toBe(true)
  })

  it('round trips progressionRules through backup, sanitizes dirty values, and restores older backups without it', async () => {
    await updateSettings({
      progressionRules: {
        barbell_bench_press: 'linear',
        pull_up: 'hold',
      },
    })
    const blob = await exportBackupJson()
    await Promise.all(db.tables.map((t) => t.clear()))
    await importBackupJson(blob)
    expect((await getSettings()).progressionRules).toEqual({
      barbell_bench_press: 'linear',
      pull_up: 'hold',
    })

    // Dirty values in a backup are sanitized cleanly
    const dirty = JSON.parse(await text(blob))
    dirty.tables.settings = [
      { key: 'progressionRules', value: { barbell_bench_press: 'linear', bad_lift: 'rpe', bench_default: 'double' } },
    ]
    await importBackupJson(file(dirty))
    expect((await getSettings()).progressionRules).toEqual({ barbell_bench_press: 'linear' })

    // Older backup with no progressionRules setting restores cleanly to empty map
    const legacy = JSON.parse(await text(blob))
    legacy.tables.settings = []
    await importBackupJson(file(legacy))
    expect((await getSettings()).progressionRules).toEqual({})
  })

  it("reads an invalid stored bodyFigure as 'mixed', and sanitizes a hostile bodyFigure on backup import", async () => {
    await db.settings.put({ key: 'bodyFigure', value: 'not-a-figure' })
    expect((await getSettings()).bodyFigure).toBe('mixed')
    await db.settings.put({ key: 'unitSystem', value: 'stone' })
    expect((await getSettings()).unitSystem).toBe('lb')

    const blob = await exportBackupJson()
    const dirty = JSON.parse(await text(blob))
    dirty.tables.settings = [
      { key: 'bodyFigure', value: 'x"><img src=x onerror=1>' },
      { key: 'unitSystem', value: 'stone' },
      { key: 'nudgePref', value: 'loud' },
    ]
    await importBackupJson(file(dirty))
    expect((await db.settings.get('bodyFigure'))?.value).toBe('mixed')
    expect((await db.settings.get('unitSystem'))?.value).toBe('lb')
    expect((await db.settings.get('nudgePref'))?.value).toBe('balanced')
  })

  it('round trips coachStyle through backup and restores older backups without it', async () => {
    await updateSettings({ coachStyle: 'straight' })
    expect((await getSettings()).coachStyle).toBe('straight')

    const blob = await exportBackupJson()
    await Promise.all(db.tables.map((t) => t.clear()))
    await importBackupJson(blob)
    expect((await getSettings()).coachStyle).toBe('straight')

    // Legacy backup without coachStyle restores cleanly to undefined
    const legacy = JSON.parse(await text(blob))
    legacy.tables.settings = []
    await importBackupJson(file(legacy))
    expect((await getSettings()).coachStyle).toBeUndefined()
  })

  it('sanitizes invalid coachStyle values on write and backup restore', async () => {
    await updateSettings({ coachStyle: 'encouraging' })
    await updateSettings({ coachStyle: 'invalid' as never })
    expect((await getSettings()).coachStyle).toBe('encouraging')

    const dirty = JSON.parse(await text(await exportBackupJson()))
    dirty.tables.settings = [{ key: 'coachStyle', value: 'hype-mode' }]
    await importBackupJson(file(dirty))
    expect((await getSettings()).coachStyle).toBeUndefined()
  })

  it('round trips heightCm and heightUnit through backup, sanitizes dirty values, and supports clearing', async () => {
    await updateSettings({ heightCm: 180.3, heightUnit: 'ft_in' })
    expect((await getSettings()).heightCm).toBe(180.3)
    expect((await getSettings()).heightUnit).toBe('ft_in')

    const blob = await exportBackupJson()
    await Promise.all(db.tables.map((t) => t.clear()))
    await importBackupJson(blob)
    expect((await getSettings()).heightCm).toBe(180.3)
    expect((await getSettings()).heightUnit).toBe('ft_in')

    // Invalid writes are ignored without clobbering valid stored height.
    await updateSettings({ heightCm: 999, heightUnit: 'meters' as never })
    expect((await getSettings()).heightCm).toBe(180.3)
    expect((await getSettings()).heightUnit).toBe('ft_in')

    // Explicit null clears stored height.
    await updateSettings({ heightCm: null })
    expect((await getSettings()).heightCm).toBeNull()

    // Dirty values in a backup are sanitized cleanly on read.
    const dirty = JSON.parse(await text(blob))
    dirty.tables.settings = [
      { key: 'heightCm', value: 40 },
      { key: 'heightUnit', value: 'yards' },
    ]
    await importBackupJson(file(dirty))
    expect((await getSettings()).heightCm).toBeNull()
    expect((await getSettings()).heightUnit).toBeUndefined()

    // Legacy backup without height fields restores cleanly to defaults.
    const legacy = JSON.parse(await text(blob))
    legacy.tables.settings = []
    await importBackupJson(file(legacy))
    expect((await getSettings()).heightCm).toBeNull()
    expect((await getSettings()).heightUnit).toBeUndefined()
  })

  it('round trips trainingBlock and Session.isEasyWeek through backup, sanitizes dirty values, and restores legacy backups', async () => {
    await updateSettings({
      trainingBlock: {
        lengthWeeks: 4,
        startWeekIso: '2026-04-06',
        easyWeekOverride: 'now',
        overrideWeekIso: '2026-04-13',
      },
    })
    await db.sessions.add({
      id: 'sess-easy',
      startedAt: '2026-04-13T10:00:00.000Z',
      completedAt: '2026-04-13T10:40:00.000Z',
      routineId: null,
      routineSnapshotName: 'Upper A',
      isOffDayFrozen: false,
      isEasyWeek: true,
      notes: '',
      source: 'live',
    })

    const blob = await exportBackupJson()
    await Promise.all(db.tables.map((t) => t.clear()))
    await importBackupJson(blob)
    expect((await getSettings()).trainingBlock).toEqual({
      lengthWeeks: 4,
      startWeekIso: '2026-04-06',
      easyWeekOverride: 'now',
      overrideWeekIso: '2026-04-13',
    })
    expect((await db.sessions.get('sess-easy'))?.isEasyWeek).toBe(true)

    // Invalid writes do not clobber a valid trainingBlock.
    await updateSettings({ trainingBlock: { lengthWeeks: 9, startWeekIso: '2026-04-06' } as never })
    expect((await getSettings()).trainingBlock?.lengthWeeks).toBe(4)

    // Explicit null turns trainingBlock off.
    await updateSettings({ trainingBlock: null })
    expect((await getSettings()).trainingBlock).toBeNull()

    // Dirty values in a backup sanitize cleanly on read.
    const dirty = JSON.parse(await text(blob))
    dirty.tables.settings = [{ key: 'trainingBlock', value: { lengthWeeks: 3, startWeekIso: 'bad' } }]
    await importBackupJson(file(dirty))
    expect((await getSettings()).trainingBlock).toBeNull()

    // Legacy backup without trainingBlock restores cleanly to null.
    const legacy = JSON.parse(await text(blob))
    legacy.tables.settings = []
    await importBackupJson(file(legacy))
    expect((await getSettings()).trainingBlock).toBeNull()
  })

  it('rejects bad files and leaves data intact', async () => {
    await updateSettings({ theme: 'light' })
    const good = JSON.parse(await text(await exportBackupJson()))
    const bad = [
      file('not json'),
      file({ app: 'other', schemaVersion: 1, tables: good.tables }),
      file({ ...good, schemaVersion: 2 }),
      file({ ...good, tables: { ...good.tables, loggedSets: undefined } }),
      file({ ...good, tables: { ...good.tables, loggedSets: [{ nope: 1 }] } }),
    ]
    for (const b of bad) await expect(importBackupJson(b)).rejects.toThrow(Error)
    expect((await getSettings()).theme).toBe('light')
  })

  it('rolls back when the write fails midway', async () => {
    await db.loggedSets.add(set('keep'))
    const good = JSON.parse(await text(await exportBackupJson()))
    good.tables.settings = [{ key: 'theme', value: 'light' }]
    good.tables.loggedSets = [set('x'), set('y')]
    // loggedSets is written after settings were replaced: failing it must undo the settings write too.
    const proto = Object.getPrototypeOf(db.loggedSets) as { bulkAdd: (...args: unknown[]) => Promise<unknown> }
    const orig = proto.bulkAdd
    const spy = vi.spyOn(proto, 'bulkAdd').mockImplementation(function (this: { name?: string }, ...args: unknown[]) {
      return this?.name === 'loggedSets' ? Promise.reject(new Error('QuotaExceededError')) : orig.apply(this, args)
    })
    await expect(importBackupJson(file(good))).rejects.toThrow(/not changed/)
    spy.mockRestore()
    expect(await db.loggedSets.get('keep')).toBeDefined()
    expect((await getSettings()).theme).toBe('dark')
  })

  it('rejects bad field values, duplicate keys and prototype keys in every table, leaving data untouched', async () => {
    await seedEveryTable()
    const goodText = await text(await exportBackupJson())
    const baseline = JSON.parse(goodText) as { tables: Record<string, Record<string, unknown>[]> }
    // The fully populated backup itself restores cleanly.
    await importBackupJson(file(baseline))
    const before = await dump()

    type T = Record<string, Record<string, unknown>[]>
    const cases: [string, (t: T) => void][] = [
      ['weightKg "abc"', (t) => { t.loggedSets[0].weightKg = 'abc' }],
      ['weightKg negative', (t) => { t.loggedSets[0].weightKg = -1 }],
      ['displayWeight null (NaN in JSON)', (t) => { t.loggedSets[0].displayWeight = null }],
      ['reps Infinity', (t) => { t.loggedSets[0].reps = 'INF_SENTINEL' }],
      ['reps over 10,000', (t) => { t.loggedSets[0].reps = 10_001 }],
      ['setType enum', (t) => { t.loggedSets[0].setType = 'superset' }],
      ['loggedUnit enum', (t) => { t.loggedSets[0].loggedUnit = 'stone' }],
      ['repsLeft out of range', (t) => { t.loggedSets[0].repsLeft = 7 }],
      ['setOrder 0', (t) => { t.loggedSets[0].setOrder = 0 }],
      ['completedAt not a date', (t) => { t.loggedSets[0].completedAt = 'not a date' }],
      ['sessionId empty', (t) => { t.loggedSets[0].sessionId = '' }],
      ['session source enum', (t) => { t.sessions[0].source = 'other_csv' }],
      ['session completedAt', (t) => { t.sessions[0].completedAt = 'yesterday' }],
      ['session notes missing', (t) => { delete t.sessions[0].notes }],
      ['exercise equipment enum', (t) => { t.exercises[0].equipment = 'kettlebell' }],
      ['exercise rep range reversed', (t) => { t.exercises[0].defaultRepRange = { min: 10, max: 5 } }],
      ['exercise rep range NaN', (t) => { t.exercises[0].defaultRepRange = { min: null, max: 5 } }],
      ['exercise cues shape', (t) => { t.exercises[0].cues = { setup: 1 } }],
      ['exercise trackingMode enum', (t) => { t.exercises[0].trackingMode = 'minutes' }],
      ['exercise isCustom', (t) => { t.exercises[0].isCustom = 'yes' }],
      ['gym zero bar', (t) => { t.gymProfiles[0].barWeightLb = 0 }],
      ['gym huge bar', (t) => { t.gymProfiles[0].barWeightKg = 6000 }],
      ['gym negative plate', (t) => { t.gymProfiles[0].platesKg = [20, -5] }],
      ['gym autoWarmupSets', (t) => { t.gymProfiles[0].autoWarmupSets = 1 }],
      ['routine scheduleDays', (t) => { t.routines[0].scheduleDays = [7] }],
      ['routine slot repMin 0', (t) => { (t.routines[0].slots as Record<string, unknown>[])[0].repMin = 0 }],
      ['routine slot targetSets text', (t) => { (t.routines[0].slots as Record<string, unknown>[])[0].targetSets = 'three' }],
      ['routine slots not array', (t) => { t.routines[0].slots = {} }],
      ['active startedAt', (t) => { t.activeSession[0].startedAt = 'soon' }],
      ['active draft weight negative', (t) => { (t.activeSession[0].draftSets as Record<string, unknown>[])[0].weight = -5 }],
      ['active draft unit enum', (t) => { (t.activeSession[0].draftSets as Record<string, unknown>[])[0].unit = 'st' }],
      ['active swappedSlots missing', (t) => { delete t.activeSession[0].swappedSlots }],
      ['progression miss count 1.5', (t) => { t.progressionState[0].consecutiveMissCount = 1.5 }],
      ['progression unit enum', (t) => { t.progressionState[0].currentUnit = 'g' }],
      ['duplicate loggedSets id', (t) => { t.loggedSets.push({ ...t.loggedSets[0] }) }],
      ['duplicate settings key', (t) => { t.settings.push({ ...t.settings[0] }) }],
      ['__proto__ on a row', (t) => { t.loggedSets[0].POLLUTE_SENTINEL = { polluted: true } }],
      ['__proto__ in a routine slot', (t) => { (t.routines[0].slots as Record<string, unknown>[])[0].POLLUTE_SENTINEL = { polluted: true } }],
      ['__proto__ deep in a settings value', (t) => { t.settings[0].value = { nested: { POLLUTE_SENTINEL: { polluted: true } } } }],
      ['constructor key on an exercise', (t) => { t.exercises[0].CTOR_SENTINEL = { polluted: true } }],
      ['prototype key in a draft set', (t) => { (t.activeSession[0].draftSets as Record<string, unknown>[])[0].PROTOTYPE_SENTINEL = { polluted: true } }],
    ]
    for (const [label, mutate] of cases) {
      const copy = JSON.parse(goodText) as { tables: T }
      mutate(copy.tables)
      // JSON text is the only way a real file can carry these keys as own properties.
      const raw = JSON.stringify(copy)
        .replace('"INF_SENTINEL"', '1e999')
        .replace(/"POLLUTE_SENTINEL"/g, '"__proto__"')
        .replace('"CTOR_SENTINEL"', '"constructor"')
        .replace('"PROTOTYPE_SENTINEL"', '"prototype"')
      await expect(importBackupJson(file(raw)), label).rejects.toThrow(/This backup is damaged/)
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(await dump()).toEqual(before)
  })

  it('never exports the device lock and keeps the local lock across a restore', async () => {
    await updateSettings({ theme: 'light' })
    await db.settings.bulkPut([
      { key: 'appLockConfig', value: { pinHash: 'device-hash', salt: 'device-salt' } },
      { key: 'appLockAttempts', value: { count: 2, lockedUntil: null } },
    ])
    const exported = JSON.parse(await text(await exportBackupJson()))
    const keys = exported.tables.settings.map((r: { key: string }) => r.key)
    expect(keys).toContain('theme')
    expect(keys).not.toContain('appLockConfig')
    expect(keys).not.toContain('appLockAttempts')

    // A backup that carries someone else's lock (or a reset counter) never replaces this device's rows.
    exported.tables.settings.push(
      { key: 'appLockConfig', value: { pinHash: 'attacker-hash', salt: 'x' } },
      { key: 'appLockAttempts', value: { count: 0, lockedUntil: null } },
    )
    await importBackupJson(file(exported))
    expect((await db.settings.get('appLockConfig'))?.value).toEqual({ pinHash: 'device-hash', salt: 'device-salt' })
    expect((await db.settings.get('appLockAttempts'))?.value).toEqual({ count: 2, lockedUntil: null })
    expect((await getSettings()).theme).toBe('light')

    // A device with no lock stays unlocked: the backup's lock rows are dropped, not adopted.
    await db.settings.bulkDelete(['appLockConfig', 'appLockAttempts'])
    await importBackupJson(file(exported))
    expect(await db.settings.get('appLockConfig')).toBeUndefined()
    expect(await db.settings.get('appLockAttempts')).toBeUndefined()
  })

  it('strips lock rows without breaking paged export of a large settings table', async () => {
    const many = Array.from({ length: 4500 }, (_, i) => ({ key: `k${String(i).padStart(5, '0')}`, value: i }))
    await db.settings.bulkPut([...many, { key: 'appLockConfig', value: { pinHash: 'h' } }, { key: 'appLockAttempts', value: { count: 1 } }])
    const exported = JSON.parse(await text(await exportBackupJson()))
    expect(exported.tables.settings).toHaveLength(4500)
    expect(exported.tables.settings).toEqual(many)
  })

  it('rejects JSON files over 100 MB', async () => {
    const big = { size: 101 * 1024 * 1024, text: async () => '' } as unknown as Blob
    await expect(importBackupJson(big)).rejects.toThrow(/100 MB/)
  })
})

describe('csv', () => {
  it('writes one row per set, escapes and guards formulas', async () => {
    await db.exercises.bulkAdd([
      { id: 'e1', name: 'Curl, "EZ"\nbar', ...stub },
      { id: 'e2', name: '=SUM(A1)', ...stub },
      { id: 'e3', name: '-2+3', ...stub },
      { id: 'e4', name: ' =SUM(A1)', ...stub },
    ])
    await db.loggedSets.bulkAdd([
      set('1', { exerciseId: 'e1' }),
      set('2', { exerciseId: 'e2', setOrder: 2, completedAt: '2026-01-02T10:05:00.000Z' }),
      set('3', { exerciseId: 'e3', setOrder: 3, completedAt: '2026-01-02T10:06:00.000Z', displayWeight: -5 }),
      set('4', { exerciseId: 'e4', setOrder: 4, completedAt: '2026-01-02T10:07:00.000Z' }),
    ])
    const lines = (await text(await exportCsv())).split('\r\n')
    expect(lines[0]).toBe('date,exercise,set,type,weight,unit,reps')
    expect(lines[1]).toBe('2026-01-02,"Curl, ""EZ""\nbar",1,working,135,lb,5')
    expect(lines[2]).toBe("2026-01-02,'=SUM(A1),2,working,135,lb,5")
    expect(lines[3]).toBe("2026-01-02,'-2+3,3,working,-5,lb,5") // number column left alone
    expect(lines[4]).toBe("2026-01-02,' =SUM(A1),4,working,135,lb,5") // leading space still guarded
  })
})

describe('wipe', () => {
  it('clears db, localStorage, caches and service workers', async () => {
    await updateSettings({ theme: 'light' })
    const store = new Map([['a', '1']])
    const deleted: string[] = []
    const unregister = vi.fn(async () => true)
    vi.stubGlobal('localStorage', { clear: () => store.clear() })
    vi.stubGlobal('caches', { keys: async () => ['c1', 'c2'], delete: async (k: string) => deleted.push(k) })
    vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => [{ unregister }, { unregister }] } })
    await wipeAllData()
    vi.unstubAllGlobals()
    expect(store.size).toBe(0)
    expect(deleted).toEqual(['c1', 'c2'])
    expect(unregister).toHaveBeenCalledTimes(2)
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS)
  })
  it('is safe when the browser APIs are missing', async () => {
    await expect(wipeAllData()).resolves.toBeUndefined()
  })
})
