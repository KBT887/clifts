import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { createCustomLift, deleteCustomLift, exportBackupJson, importBackupJson, seedBuiltInLifts, wipeAllData } from './index'
import { badNoteField, cleanNote, getLiftNote, MAX_NOTE, saveLiftNote } from './liftNotes'
import { db } from './schema'

const file = (o: unknown) => new Blob([JSON.stringify(o)])

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('saving a note', () => {
  it('trims the text, and an empty note means no note', async () => {
    expect(cleanNote('  seat height 4 \n')).toBe('seat height 4')
    expect(await saveLiftNote('bench_press', '  seat height 4 ')).toBe('seat height 4')
    expect(await getLiftNote('bench_press')).toBe('seat height 4')
    expect(await getLiftNote('squat')).toBeUndefined()
    expect(await saveLiftNote('bench_press', '   ')).toBeUndefined()
    expect(await getLiftNote('bench_press')).toBeUndefined()
    expect(await db.liftNotes.count()).toBe(0)
  })
  it('replaces the note on the same lift', async () => {
    await saveLiftNote('squat', 'one')
    await saveLiftNote('squat', 'two')
    expect(await db.liftNotes.toArray()).toEqual([{ id: 'squat', note: 'two' }])
  })
  it('allows exactly 280 characters after trimming and refuses 281', async () => {
    await saveLiftNote('squat', ` ${'a'.repeat(MAX_NOTE)} `)
    expect((await getLiftNote('squat'))?.length).toBe(MAX_NOTE)
    await expect(saveLiftNote('squat', 'a'.repeat(MAX_NOTE + 1))).rejects.toThrow(/280/)
    expect((await getLiftNote('squat'))?.length).toBe(MAX_NOTE)
  })
  it('keeps the text as typed, markup included', async () => {
    await saveLiftNote('squat', '<b>wide</b> & "low"')
    expect(await getLiftNote('squat')).toBe('<b>wide</b> & "low"')
  })
})

describe('upgrade from version 3', () => {
  it('opens a version 3 database with rows on version 4 intact', async () => {
    db.close()
    await Dexie.delete('CLiftsDB')
    const v3 = new Dexie('CLiftsDB')
    v3.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    v3.version(2).stores({ bodyLog: 'id' })
    v3.version(3).stores({ progressPhotos: 'id' })
    await v3.open()
    const body = { id: 'b1', kind: 'weight', date: '2026-12-01', value: 80, typedValue: 80, typedUnit: 'kg', createdAt: '2026-12-01T08:00:00.000Z' }
    await v3.table('bodyLog').put(body)
    await v3.table('settings').put({ key: 'unitSystem', value: 'kg' })
    await v3.table('progressPhotos').put({ id: 'p1', date: '2026-12-01' })
    v3.close()

    await db.open()
    expect(db.verno).toBe(4)
    expect(await db.bodyLog.toArray()).toEqual([body])
    expect(await db.settings.get('unitSystem')).toEqual({ key: 'unitSystem', value: 'kg' })
    expect(await db.progressPhotos.count()).toBe(1)
    expect(await db.liftNotes.count()).toBe(0)
    await saveLiftNote('squat', 'belt on')
    expect(await getLiftNote('squat')).toBe('belt on')
  })
})

describe('backup', () => {
  it('round trips notes', async () => {
    await saveLiftNote('squat', 'belt on')
    await saveLiftNote('bench_press', 'narrow grip')
    const blob = await exportBackupJson()
    expect(JSON.parse(await blob.text()).tables.liftNotes).toHaveLength(2)
    await db.liftNotes.clear()
    await importBackupJson(blob)
    expect((await db.liftNotes.orderBy('id').toArray())).toEqual([
      { id: 'bench_press', note: 'narrow grip' },
      { id: 'squat', note: 'belt on' },
    ])
  })
  it('imports a backup made before notes, and empties them', async () => {
    const old = JSON.parse(await (await exportBackupJson()).text())
    delete old.tables.liftNotes
    await saveLiftNote('squat', 'belt on')
    await importBackupJson(file(old))
    expect(await db.liftNotes.count()).toBe(0)
  })
  it('rejects a bad note row and leaves data as it was', async () => {
    await saveLiftNote('squat', 'belt on')
    const good = JSON.parse(await (await exportBackupJson()).text())
    const bads: [unknown, RegExp][] = [
      [{ id: '', note: 'x' }, /no valid id/],
      [{ id: 5, note: 'x' }, /no valid id/],
      [{ id: 'squat', note: 42 }, /valid note/],
      [{ id: 'squat' }, /valid note/],
      [{ id: 'squat', note: 'a'.repeat(MAX_NOTE + 1) }, /valid note/],
    ]
    for (const [row, msg] of bads) {
      await expect(importBackupJson(file({ ...good, tables: { ...good.tables, liftNotes: [row] } }))).rejects.toThrow(msg)
    }
    await expect(importBackupJson(file({ ...good, tables: { ...good.tables, liftNotes: 'x' } }))).rejects.toThrow(/"liftNotes" table is missing/)
    expect(await db.liftNotes.toArray()).toEqual([{ id: 'squat', note: 'belt on' }])
  })
  it('checks rows field by field', () => {
    expect(badNoteField({ id: 'a', note: 'a'.repeat(MAX_NOTE) })).toBeNull()
    expect(badNoteField({ id: 'a', note: 'a'.repeat(MAX_NOTE + 1) })).toBe('note')
    expect(badNoteField({ id: '', note: 'a' })).toBe('id')
  })
})

describe('removal', () => {
  it('delete all data removes notes', async () => {
    await saveLiftNote('squat', 'belt on')
    await wipeAllData()
    await db.open()
    expect(await db.liftNotes.count()).toBe(0)
  })
  it('deleting a custom lift deletes its note, and only its note', async () => {
    await seedBuiltInLifts()
    const lift = await createCustomLift({
      name: 'Zercher squat', equipment: 'barbell', requiredEquipment: ['barbell'], loadMode: 'external',
      progressionCategory: 'lower_compound', primaryMuscles: ['quads'],
    })
    await saveLiftNote(lift.id, 'pad the bar')
    await saveLiftNote('squat', 'belt on')
    await deleteCustomLift(lift.id)
    expect(await getLiftNote(lift.id)).toBeUndefined()
    expect(await getLiftNote('squat')).toBe('belt on')
  })
  it('keeps a note when built-in lifts are re-seeded', async () => {
    await seedBuiltInLifts()
    const id = (await db.exercises.toCollection().first())!.id
    await saveLiftNote(id, 'seat 4')
    await seedBuiltInLifts()
    expect(await getLiftNote(id)).toBe('seat 4')
  })
})
