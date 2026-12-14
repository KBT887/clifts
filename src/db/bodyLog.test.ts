import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  badBodyField,
  bodySeries,
  changeSince,
  deleteBodyEntry,
  byKind,
  formatBodyValue,
  listBodyEntries,
  localDate,
  parseBodyInput,
  saveBodyEntry,
  toCanonical,
  unitFor,
} from './bodyLog'
import { exportBackupJson, importBackupJson, wipeAllData } from './index'
import { db, type BodyEntry } from './schema'

const file = (o: unknown) => new Blob([JSON.stringify(o)])
const entry = (over: Partial<BodyEntry> = {}): BodyEntry => ({
  id: 'b1', kind: 'weight', date: '2026-11-01', value: 80, typedValue: 80, typedUnit: 'kg', createdAt: '2026-11-01T08:00:00.000Z', ...over,
})

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('units', () => {
  it('picks the unit from the unit setting', () => {
    expect(unitFor('weight', 'lb')).toBe('lb')
    expect(unitFor('weight', 'kg')).toBe('kg')
    expect(unitFor('waist', 'lb')).toBe('in')
    expect(unitFor('waist', 'kg')).toBe('cm')
  })
  it('stores kg and cm, 4 decimals', () => {
    expect(toCanonical(176.4, 'lb')).toBe(80.0137)
    expect(toCanonical(80, 'kg')).toBe(80)
    expect(toCanonical(32, 'in')).toBe(81.28)
    expect(toCanonical(81.3, 'cm')).toBe(81.3)
  })
  it('shows the typed value in its own unit and converts to 0.1 otherwise', () => {
    const w = entry({ value: toCanonical(176.4, 'lb'), typedValue: 176.4, typedUnit: 'lb' })
    expect(formatBodyValue(w, 'lb')).toBe('176.4 lb')
    expect(formatBodyValue(w, 'kg')).toBe('80 kg')
    const waist = entry({ kind: 'waist', value: 81.28, typedValue: 32, typedUnit: 'in' })
    expect(formatBodyValue(waist, 'lb')).toBe('32 in')
    expect(formatBodyValue(waist, 'kg')).toBe('81.3 cm')
  })
})

describe('input validation', () => {
  it('accepts plain decimals, with a point or a comma', () => {
    expect(parseBodyInput('weight', '72.5', 'kg')).toEqual({ value: 72.5 })
    expect(parseBodyInput('weight', ' 72,5 ', 'kg')).toEqual({ value: 72.5 })
    expect(parseBodyInput('arm', '14', 'in')).toEqual({ value: 14 })
  })
  it('rejects text, blanks and values out of range with a plain message', () => {
    for (const bad of ['', 'abc', '-70', '7e1', '1.2.3']) expect(parseBodyInput('weight', bad, 'kg')).toHaveProperty('error')
    expect(parseBodyInput('weight', '19', 'kg')).toEqual({ error: 'Enter a value between 20 and 500 kg.' })
    expect(parseBodyInput('weight', '1200', 'lb')).toEqual({ error: 'Enter a value between 45 and 1102 lb.' })
    expect(parseBodyInput('waist', '3', 'in')).toEqual({ error: 'Enter a value between 4 and 118 in.' })
    expect(parseBodyInput('waist', '301', 'cm')).toEqual({ error: 'Enter a value between 10 and 300 cm.' })  })
  it('checks import rows field by field', () => {
    const today = localDate()
    expect(badBodyField(entry())).toBeNull()
    expect(badBodyField(entry({ kind: 'neck' as never }))).toBe('kind')
    expect(badBodyField(entry({ value: Number.NaN }))).toBe('value')
    expect(badBodyField(entry({ value: 19 }))).toBe('value')
    expect(badBodyField(entry({ value: 501 }))).toBe('value')
    expect(badBodyField(entry({ kind: 'waist', value: 9, typedUnit: 'cm' }))).toBe('value')
    expect(badBodyField(entry({ kind: 'waist', value: 301, typedUnit: 'cm' }))).toBe('value')
    expect(badBodyField(entry({ typedValue: '80' as never }))).toBe('typedValue')
    expect(badBodyField(entry({ typedUnit: 'cm' }))).toBe('typedUnit') // weight typed in cm
    expect(badBodyField(entry({ date: '2026-02-30' }))).toBe('date')
    expect(badBodyField(entry({ date: '2026-1-01' }))).toBe('date')
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    expect(badBodyField(entry({ date: localDate(tomorrow) }))).toBe('date')
    expect(badBodyField(entry({ date: today }))).toBeNull()
    expect(badBodyField(entry({ createdAt: 5 as never }))).toBe('createdAt')
  })
})

describe('change since', () => {
  const a = entry({ id: 'a', date: '2026-12-01', value: 80, typedValue: 80 })
  const b = entry({ id: 'b', date: '2026-12-10', value: 80.4, typedValue: 80.4 })
  const kg = (...es: BodyEntry[]) => bodySeries(es, 'kg')
  it('reads as plain text in the current unit across locales', () => {
    expect(changeSince(kg(a, b), 'kg', 2026, 'en-GB')).toBe('+0.4 kg since 1 Dec')
    expect(changeSince(kg(b, { ...a, date: '2026-12-11', value: 79.5, typedValue: 79.5 }), 'kg', 2026, 'en-GB')).toBe('-0.9 kg since 10 Dec')
    expect(changeSince(kg(a, { ...b, value: 80, typedValue: 80 }), 'kg', 2026, 'en-GB')).toBe('No change since 1 Dec')
    expect(changeSince(bodySeries([a, b], 'lb'), 'lb', 2026, 'en-GB')).toBe('+0.9 lb since 1 Dec')
    expect(changeSince(kg(a, b), 'kg', 2027, 'en-GB')).toBe('+0.4 kg since 1 Dec 2026')
    expect(changeSince(kg(a, b), 'kg', 2026, 'en-US')).toBe('+0.4 kg since Dec 1')
    expect(changeSince(kg(a, b), 'kg', 2027, 'en-US')).toBe('+0.4 kg since Dec 1, 2026')
    const defaultShort = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date(2026, 11, 1))
    expect(changeSince(kg(a, b), 'kg', 2026)).toBe(`+0.4 kg since ${defaultShort}`)
  })
  it('is empty with fewer than two entries', () => {
    expect(changeSince(kg(a), 'kg', 2026)).toBeNull()
    expect(changeSince([], 'kg', 2026)).toBeNull()
  })
})

describe('store', () => {
  it('saves, edits, lists in date order and deletes', async () => {
    const first = await saveBodyEntry({ kind: 'weight', date: '2026-12-05', typedValue: 176.4, typedUnit: 'lb' })
    await saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 80, typedUnit: 'kg' })
    await saveBodyEntry({ kind: 'waist', date: '2026-12-02', typedValue: 32, typedUnit: 'in' })
    const weights = async () => byKind(await listBodyEntries()).weight
    expect((await weights()).map((e) => e.date)).toEqual(['2026-12-01', '2026-12-05'])
    expect(first).toMatchObject({ value: 80.0137, typedValue: 176.4, typedUnit: 'lb' })

    const edited = await saveBodyEntry({ id: first.id, kind: 'weight', date: '2026-12-06', typedValue: 175, typedUnit: 'lb' })
    expect(edited.createdAt).toBe(first.createdAt)
    const groups = byKind(await listBodyEntries())
    expect(groups.weight.at(-1)).toMatchObject({ id: first.id, date: '2026-12-06', typedValue: 175 })
    expect(groups.waist.map((e) => e.typedValue)).toEqual([32])
    expect(groups.chest).toEqual([])

    await deleteBodyEntry(first.id)
    expect(await weights()).toHaveLength(1)
  })
  it('refuses a future date or a bad value', async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    await expect(saveBodyEntry({ kind: 'weight', date: localDate(tomorrow), typedValue: 80, typedUnit: 'kg' })).rejects.toThrow(/date/)
    await expect(saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 5, typedUnit: 'kg' })).rejects.toThrow(/value/)
    expect(await db.bodyLog.count()).toBe(0)
  })
  it('keeps one chart point per day, the latest entry', () => {
    const series = bodySeries([
      entry({ id: 'x', date: '2026-12-01', value: 80, createdAt: '2026-12-01T08:00:00Z' }),
      entry({ id: 'y', date: '2026-12-01', value: 81, typedValue: 81, createdAt: '2026-12-01T09:00:00Z' }),
      entry({ id: 'z', date: '2026-12-03', value: 79, typedValue: 79 }),
    ], 'kg')
    expect(series).toEqual([
      { t: new Date(2026, 11, 1).getTime(), value: 81 },
      { t: new Date(2026, 11, 3).getTime(), value: 79 },
    ])
  })
})

describe('upgrade from version 1', () => {
  it('opens a version 1 database on version 2 with every row intact', async () => {
    db.close()
    await Dexie.delete('CLiftsDB')
    const v1 = new Dexie('CLiftsDB')
    v1.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    await v1.open()
    await v1.table('settings').put({ key: 'unitSystem', value: 'kg' })
    await v1.table('routines').put({ id: 'r1', name: 'Full body', isTemplate: false, scheduleDays: [0], slots: [] })
    await v1.table('loggedSets').put({ id: 's1', sessionId: 'x', exerciseId: 'bench', completedAt: '2026-01-02T10:00:00.000Z', weightKg: 60, displayWeight: 60, loggedUnit: 'kg', reps: 5 })
    v1.close()

    await db.open()
    expect(db.verno).toBe(5)
    expect(await db.settings.get('unitSystem')).toEqual({ key: 'unitSystem', value: 'kg' })
    expect(await db.routines.get('r1')).toMatchObject({ name: 'Full body' })
    expect(await db.loggedSets.where('[exerciseId+completedAt]').equals(['bench', '2026-01-02T10:00:00.000Z']).count()).toBe(1)
    expect(await db.bodyLog.count()).toBe(0)
    await saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 80, typedUnit: 'kg' })
    expect(await db.bodyLog.count()).toBe(1)
  })
})

describe('backup', () => {
  it('round trips the body log', async () => {
    const saved = await saveBodyEntry({ kind: 'hips', date: '2026-12-01', typedValue: 40, typedUnit: 'in' })
    const blob = await exportBackupJson()
    expect(JSON.parse(await blob.text()).tables.bodyLog).toEqual([saved])
    await db.bodyLog.clear()
    await importBackupJson(blob)
    expect(await db.bodyLog.toArray()).toEqual([saved])
  })
  it('imports a backup made before the body log, and empties the log', async () => {
    const old = JSON.parse(await (await exportBackupJson()).text())
    delete old.tables.bodyLog
    await saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 80, typedUnit: 'kg' })
    await importBackupJson(file(old))
    expect(await db.bodyLog.count()).toBe(0)
  })
  it('rejects a backup with a bad body row and leaves data intact', async () => {
    await saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 80, typedUnit: 'kg' })
    const good = JSON.parse(await (await exportBackupJson()).text())
    const bads: [Partial<BodyEntry>, RegExp][] = [
      [{ kind: 'neck' as never }, /valid kind/],
      [{ value: 9000 }, /valid value/],
      [{ date: '2999-01-01' }, /valid date/],
      [{ date: 'yesterday' }, /valid date/],
    ]
    for (const [over, msg] of bads) {
      await expect(importBackupJson(file({ ...good, tables: { ...good.tables, bodyLog: [entry(over)] } }))).rejects.toThrow(msg)
    }
    await expect(importBackupJson(file({ ...good, tables: { ...good.tables, bodyLog: 'x' } }))).rejects.toThrow(/"bodyLog" table is missing/)
    expect(await db.bodyLog.count()).toBe(1)
  })
  it('accepts a date one day ahead on import only (a backup from a timezone ahead), never two', async () => {
    const ahead = (days: number) => {
      const d = new Date()
      d.setDate(d.getDate() + days)
      return localDate(d)
    }
    const good = JSON.parse(await (await exportBackupJson()).text())
    const withDate = (date: string) => file({ ...good, tables: { ...good.tables, bodyLog: [entry({ date })] } })
    await importBackupJson(withDate(ahead(1)))
    expect((await db.bodyLog.toArray()).map((e) => e.date)).toEqual([ahead(1)])
    await expect(importBackupJson(withDate(ahead(2)))).rejects.toThrow(/valid date/)
    // The entry sheet's save path still refuses tomorrow.
    await expect(saveBodyEntry({ kind: 'weight', date: ahead(1), typedValue: 80, typedUnit: 'kg' })).rejects.toThrow(/date/)
  })
})

describe('rollback to the version 1 app', () => {
  // Documents what happens if an older build (Dexie 4, schema version 1 only) opens a phone already on version 2.
  it('opens a version 2 database and reads the session, and the body log survives', async () => {
    await saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 80, typedUnit: 'kg' })
    await db.sessions.put({ id: 's1', startedAt: '2026-12-01T10:00:00.000Z', completedAt: null, routineId: null, routineSnapshotName: 'A', isOffDayFrozen: false, notes: '', source: 'live' })
    db.close()
    const old = new Dexie('CLiftsDB')
    old.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    const outcome = await old.table('sessions').get('s1').then(
      (row) => ({ ok: true, row }),
      (e: Error) => ({ ok: false, name: e.name }),
    )
    old.close()
    await db.open()
    // Dexie 4.4 opens the newer database at its stored version instead of throwing VersionError.
    expect(outcome).toMatchObject({ ok: true, row: { id: 's1' } })
    expect(await db.bodyLog.count()).toBe(1) // the old build left the new table alone
  })
})

describe('wipe', () => {
  it('removes the body log', async () => {
    await saveBodyEntry({ kind: 'weight', date: '2026-12-01', typedValue: 80, typedUnit: 'kg' })
    await wipeAllData()
    await db.open()
    expect(await db.bodyLog.count()).toBe(0)
  })
})
