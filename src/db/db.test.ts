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
    good.tables.loggedSets = [set('x'), set('x')] // duplicate key fails bulkAdd after settings were replaced
    await expect(importBackupJson(file(good))).rejects.toThrow(/not changed/)
    expect(await db.loggedSets.get('keep')).toBeDefined()
    expect((await getSettings()).theme).toBe('dark')
  })

  it('rejects files over 50 MB', async () => {
    const big = { size: 51 * 1024 * 1024, text: async () => '' } as unknown as Blob
    await expect(importBackupJson(big)).rejects.toThrow(/50 MB/)
  })
})

describe('csv', () => {
  it('writes one row per set, escapes and guards formulas', async () => {
    await db.exercises.bulkAdd([
      { id: 'e1', name: 'Curl, "EZ"\nbar', ...stub },
      { id: 'e2', name: '=SUM(A1)', ...stub },
      { id: 'e3', name: '-2+3', ...stub },
    ])
    await db.loggedSets.bulkAdd([
      set('1', { exerciseId: 'e1' }),
      set('2', { exerciseId: 'e2', setOrder: 2, completedAt: '2026-01-02T10:05:00.000Z' }),
      set('3', { exerciseId: 'e3', setOrder: 3, completedAt: '2026-01-02T10:06:00.000Z', displayWeight: -5 }),
    ])
    const lines = (await text(await exportCsv())).split('\r\n')
    expect(lines[0]).toBe('date,exercise,set,type,weight,unit,reps')
    expect(lines[1]).toBe('2026-01-02,"Curl, ""EZ""\nbar",1,working,135,lb,5')
    expect(lines[2]).toBe("2026-01-02,'=SUM(A1),2,working,135,lb,5")
    expect(lines[3]).toBe("2026-01-02,'-2+3,3,working,-5,lb,5") // number column left alone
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
