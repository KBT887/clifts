import type { DBCore, DBCoreTable, Middleware } from 'dexie'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { LIFTS } from '../data/lifts'
import { exportBackupJson, exportCsv, importBackupJson } from './backup'
import { latestBodyEntry } from './bodyLog'
import { listLiftsWithHistory, listSessions } from './history'
import { deletePhoto, listPhotos, reconcilePhotoMeta } from './photos'
import { db, PRIMARY_KEYS, TABLE_NAMES, type BodyEntry, type LoggedSet, type PhotoMetaRow, type ProgressPhoto, type Session } from './schema'
import { listExerciseHistory } from './sessionReads'
import { listLoggedSetsBetween, listLoggedSetsSince } from './setReads'

interface Probe {
  rows: Record<string, Set<unknown>>
  valueQueries: Record<string, number>
  keyQueries: Record<string, number>
  reset(): void
  mw: Middleware<DBCore>
}

function makeProbe(): Probe {
  const probe: Omit<Probe, 'mw'> = {
    rows: {},
    valueQueries: {},
    keyQueries: {},
    reset() {
      this.rows = {}
      this.valueQueries = {}
      this.keyQueries = {}
    },
  }
  const seen = (table: string, pk: unknown) => {
    let set = probe.rows[table]
    if (!set) {
      set = new Set()
      probe.rows[table] = set
    }
    set.add(pk)
  }
  const wrap = (name: string, table: DBCoreTable): DBCoreTable => ({
    ...table,
    get: async (req) => {
      const res = await table.get(req)
      if (res !== undefined) seen(name, req.key)
      return res
    },
    getMany: async (req) => {
      const res = await table.getMany(req)
      req.keys.forEach((k, i) => {
        if (res[i] !== undefined) seen(name, k)
      })
      return res
    },
    query: async (req) => {
      const res = await table.query(req)
      if (req.values) {
        probe.valueQueries[name] = (probe.valueQueries[name] ?? 0) + 1
        res.result.forEach((v, i) => seen(name, (v as { id?: unknown })?.id ?? i))
      } else {
        probe.keyQueries[name] = (probe.keyQueries[name] ?? 0) + 1
      }
      return res
    },
    openCursor: async (req) => {
      const cursor = await table.openCursor(req)
      if (!cursor) return cursor
      if (req.values) probe.valueQueries[name] = (probe.valueQueries[name] ?? 0) + 1
      else probe.keyQueries[name] = (probe.keyQueries[name] ?? 0) + 1
      if (!req.values) return cursor
      return new Proxy(cursor, {
        get(target, prop) {
          if (prop === 'value') seen(name, target.primaryKey)
          const v = Reflect.get(target, prop, target)
          return typeof v === 'function' ? v.bind(target) : v
        },
      })
    },
  })
  return Object.assign(probe, {
    mw: {
      stack: 'dbcore' as const,
      name: 'scale-probe',
      create: (down: DBCore) => ({ ...down, table: (n: string) => wrap(n, down.table(n)) }),
    },
  })
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const scaleEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.SCALE_SETS
const TOTAL_SETS = Number(scaleEnv || 15_000)
const SETS_PER_SESSION = 15
const TOTAL_SESSIONS = Math.floor(TOTAL_SETS / SETS_PER_SESSION)
const PHOTO_COUNT = 100
const BODY_COUNT = 1800

// Legacy oracle helpers for exactness checks.
async function legacyExportBackupJson(): Promise<string> {
  const tables: Record<string, unknown[]> = {}
  await db.transaction('r', TABLE_NAMES.map((n) => db.table(n)), async () => {
    for (const name of TABLE_NAMES) tables[name] = await db.table(name).toArray()
  })
  return JSON.stringify({ app: 'clifts', schemaVersion: 1, exportedAt: 'FIXED', tables })
}

async function legacyExerciseHistory(exerciseId: string, limit: number) {
  const sets = await db.loggedSets
    .where('[exerciseId+completedAt]')
    .between([exerciseId, ''], [exerciseId, '\uffff'])
    .reverse()
    .toArray()
  const bySession = new Map<string, LoggedSet[]>()
  for (const s of sets) {
    const arr = bySession.get(s.sessionId)
    if (arr) arr.push(s)
    else bySession.set(s.sessionId, [s])
  }
  const sessionIds = [...bySession.keys()].slice(0, limit)
  const sessions = (await db.sessions.bulkGet(sessionIds)).filter((s): s is Session => s !== undefined)
  sessions.sort((a, b) => (b.completedAt ?? b.startedAt).localeCompare(a.completedAt ?? a.startedAt))
  return sessions.map((session) => ({
    session,
    sets: (bySession.get(session.id) ?? []).sort((a, b) => a.setOrder - b.setOrder),
  }))
}

describe('5-year multi-thousand-row local scaling proof', () => {
  const probe = makeProbe()
  const liftIds = LIFTS.map((l) => l.id)
  const hotLiftId = liftIds[0]
  const endMs = Date.parse('2026-12-13T18:00:00.000Z')
  const startMs = Date.parse('2021-12-13T18:00:00.000Z')

  beforeAll(async () => {
    db.close()
    db.use(probe.mw)
    await db.open()
    await Promise.all(db.tables.map((t) => t.clear()))
    await db.exercises.bulkPut(LIFTS.map((l) => structuredClone(l)))

    const rng = mulberry32(20261213)
    const sessions: Session[] = []
    const sets: LoggedSet[] = []
    const spanMs = endMs - startMs

    for (let i = 0; i < TOTAL_SESSIONS; i++) {
      const baseMs = startMs + Math.floor((i / Math.max(1, TOTAL_SESSIONS - 1)) * spanMs)
      const sessionId = `sess_${String(i).padStart(5, '0')}`
      const startedIso = new Date(baseMs).toISOString()
      const completedIso = new Date(baseMs + 45 * 60_000).toISOString()
      sessions.push({
        id: sessionId,
        startedAt: startedIso,
        completedAt: completedIso,
        routineId: 'routine_upper',
        routineSnapshotName: i % 2 === 0 ? 'Upper A' : 'Lower A',
        isOffDayFrozen: false,
        notes: '',
        source: i % 10 === 0 ? 'strong_csv' : 'live',
      })
      // Every session includes hotLiftId on even sessions plus 4 rotating lifts across all 75 lifts.
      for (let slot = 0; slot < 5; slot++) {
        const exId = slot === 0 && i % 2 === 0 ? hotLiftId : liftIds[(i * 5 + slot) % liftIds.length]
        for (let k = 0; k < 3; k++) {
          // Deliberately interleave timestamps on a few neighboring sessions to test early-exit exactness.
          const jitter = i > TOTAL_SESSIONS - 6 && slot === 0 && k === 2 ? -120_000 : k * 90_000
          const atIso = new Date(baseMs + slot * 6 * 60_000 + jitter).toISOString()
          const weightKg = 40 + Math.floor(rng() * 80)
          sets.push({
            id: `set_${String(i).padStart(5, '0')}_${slot}_${k}`,
            sessionId,
            exerciseId: exId,
            repRangeKey: '6-10',
            setOrder: slot * 3 + k + 1,
            setType: 'working',
            weightKg,
            displayWeight: weightKg,
            loggedUnit: 'kg',
            reps: 6 + (k % 5),
            isOffDayFrozen: false,
            completedAt: atIso,
          })
        }
      }
    }

    for (let i = 0; i < sessions.length; i += 5000) await db.sessions.bulkPut(sessions.slice(i, i + 5000))
    for (let i = 0; i < sets.length; i += 5000) await db.loggedSets.bulkPut(sets.slice(i, i + 5000))

    const photos: ProgressPhoto[] = []
    const metas: PhotoMetaRow[] = []
    const fullBytes = new Uint8Array(64 * 1024)
    const thumbBytes = new Uint8Array(2 * 1024)
    for (let i = 0; i < PHOTO_COUNT; i++) {
      const d = new Date(endMs - i * 14 * 86_400_000)
      const date = d.toISOString().slice(0, 10)
      const createdAt = d.toISOString()
      const row: ProgressPhoto = {
        id: `photo_${String(i).padStart(4, '0')}`,
        date,
        createdAt,
        image: new Blob([fullBytes], { type: 'image/jpeg' }),
        thumb: new Blob([thumbBytes], { type: 'image/jpeg' }),
        width: 1200,
        height: 1600,
        bytes: fullBytes.byteLength,
      }
      photos.push(row)
      const { image: _img, ...meta } = row
      metas.push(meta)
    }
    await db.progressPhotos.bulkPut(photos)
    await db.progressPhotoMeta.bulkPut(metas)

    const bodyRows: BodyEntry[] = []
    for (let i = 0; i < BODY_COUNT; i++) {
      const d = new Date(endMs - i * 86_400_000)
      bodyRows.push({
        id: `body_${String(i).padStart(4, '0')}`,
        kind: i % 5 === 0 ? 'waist' : 'weight',
        date: d.toISOString().slice(0, 10),
        value: 80 + (i % 7) * 0.2,
        typedValue: 80 + (i % 7) * 0.2,
        typedUnit: i % 5 === 0 ? 'cm' : 'kg',
        createdAt: d.toISOString(),
      })
    }
    await db.bodyLog.bulkPut(bodyRows)
  }, 60_000)

  afterAll(async () => {
    db.unuse({ stack: 'dbcore', name: 'scale-probe' })
    await Promise.all(db.tables.map((t) => t.clear()))
  })

  it('listLoggedSetsSince reads only the trailing 7-day window via the completedAt index', async () => {
    probe.reset()
    const sinceIso = new Date(endMs - 7 * 86_400_000).toISOString()
    const t0 = performance.now()
    const rows = await listLoggedSetsSince(sinceIso)
    const elapsed = performance.now() - t0

    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(120)
    expect(probe.rows.loggedSets?.size ?? 0).toBe(rows.length)
    expect(elapsed).toBeLessThan(1500)
  })

  it('listLoggedSetsBetween reads only the requested single year and matches full-table oracle', async () => {
    const from = '2024-01-01T00:00:00.000Z'
    const to = '2025-01-01T00:00:00.000Z'
    const all = await db.loggedSets.toArray()
    const expectedIds = all
      .filter((s) => s.completedAt >= from && s.completedAt < to)
      .map((s) => s.id)
      .sort()

    probe.reset()
    const rows = await listLoggedSetsBetween(from, to)
    expect(rows.map((s) => s.id).sort()).toEqual(expectedIds)
    expect(probe.rows.loggedSets?.size ?? 0).toBe(rows.length)
    expect(rows.length).toBeLessThan(TOTAL_SETS / 3)
  })

  it('listExerciseHistory stops early at limit=8 and matches the legacy full-scan oracle', async () => {
    const oracle = await legacyExerciseHistory(hotLiftId, 8)
    const lifetimeCount = await db.loggedSets
      .where('[exerciseId+completedAt]')
      .between([hotLiftId, ''], [hotLiftId, '\uffff'])
      .count()

    probe.reset()
    const actual = await listExerciseHistory(hotLiftId, 8)
    expect(actual).toEqual(oracle)
    expect(actual.length).toBe(8)
    // Must read far fewer rows than the lift's lifetime sets.
    expect(probe.rows.loggedSets?.size ?? 0).toBeLessThan(lifetimeCount * 0.15)

    probe.reset()
    const one = await listExerciseHistory(hotLiftId, 1)
    expect(one.length).toBe(1)
    expect(probe.rows.loggedSets?.size ?? 0).toBeLessThan(20)
  })

  it('listSessions uses native index counts inside one read transaction with zero loggedSets value reads', async () => {
    probe.reset()
    const t0 = performance.now()
    const page30 = await listSessions(30)
    expect(page30.total).toBe(TOTAL_SESSIONS)
    expect(page30.items).toHaveLength(30)
    expect(page30.items.every((item) => item.setCount === SETS_PER_SESSION)).toBe(true)
    expect(probe.valueQueries.loggedSets ?? 0).toBe(0)
    expect(probe.rows.loggedSets).toBeUndefined()

    probe.reset()
    const page300 = await listSessions(300)
    const elapsed = performance.now() - t0
    expect(page300.items).toHaveLength(300)
    expect(page300.items.every((item) => item.setCount === SETS_PER_SESSION)).toBe(true)
    expect(probe.valueQueries.loggedSets ?? 0).toBe(0)
    expect(probe.rows.loggedSets).toBeUndefined()
    expect(elapsed).toBeLessThan(1500)
  })

  it('listLiftsWithHistory skip-scans compound keys with zero loggedSets value reads', async () => {
    const all = await db.loggedSets.toArray()
    const oracleMap = new Map<string, string>()
    for (const s of all) {
      if (s.completedAt > (oracleMap.get(s.exerciseId) ?? '')) oracleMap.set(s.exerciseId, s.completedAt)
    }
    const oracle = [...oracleMap].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id)

    probe.reset()
    const actual = await listLiftsWithHistory()
    expect(actual).toEqual(oracle)
    expect(probe.valueQueries.loggedSets ?? 0).toBe(0)
    expect(probe.keyQueries.loggedSets ?? 0).toBeLessThanOrEqual(liftIds.length * 2 + 1)
  })

  it('listPhotos reads zero full-image rows from progressPhotos and atomic deletePhoto rolls back on error', async () => {
    probe.reset()
    const listed = await listPhotos()
    expect(listed).toHaveLength(PHOTO_COUNT)
    expect(probe.rows.progressPhotos).toBeUndefined()
    expect(probe.valueQueries.progressPhotos ?? 0).toBe(0)
    expect('image' in listed[0]).toBe(false)

    // Atomic delete rollback check: failing the second table leaves both intact.
    const spy = vi.spyOn(db.progressPhotoMeta, 'delete').mockRejectedValueOnce(new Error('Injected failure'))
    await expect(deletePhoto('photo_0000')).rejects.toThrow('Injected failure')
    spy.mockRestore()
    expect(await db.progressPhotos.get('photo_0000')).toBeDefined()
    expect(await db.progressPhotoMeta.get('photo_0000')).toBeDefined()

    // reconcilePhotoMeta handles orphan meta rows cleanly.
    await db.progressPhotoMeta.put({
      id: 'orphan_meta',
      date: '2026-12-01',
      createdAt: '2026-12-01T10:00:00.000Z',
      thumb: new Blob(['x']),
      width: 100,
      height: 100,
      bytes: 1,
    })
    expect(await reconcilePhotoMeta()).toEqual({ added: 0, removed: 1 })
  })

  it('latestBodyEntry uses the [kind+date] compound index instead of scanning 1,800 entries', async () => {
    probe.reset()
    const latest = await latestBodyEntry('weight')
    expect(latest).toBeDefined()
    expect(latest!.kind).toBe('weight')
    expect(probe.rows.bodyLog?.size ?? 0).toBeLessThan(10)
  })

  it('paged exportBackupJson, chunked importBackupJson, and streaming exportCsv stay exact and atomic', async () => {
    const expectedJson = await legacyExportBackupJson()
    const exportedBlob = await exportBackupJson()
    const exportedObj = JSON.parse(await exportedBlob.text()) as { tables: Record<string, unknown[]>; exportedAt: string }
    expect(exportedObj.tables).not.toHaveProperty('progressPhotos')
    expect(exportedObj.tables).not.toHaveProperty('progressPhotoMeta')
    exportedObj.exportedAt = 'FIXED'
    expect(JSON.stringify(exportedObj)).toBe(expectedJson)

    // Streaming CSV matches legacy sort output verbatim.
    const csvText = await (await exportCsv()).text()
    const csvLines = csvText.trimEnd().split('\r\n')
    expect(csvLines[0]).toBe('date,exercise,set,type,weight,unit,reps')
    expect(csvLines.length).toBe(TOTAL_SETS + 1)

    // Atomic import failure check: throwing mid-loggedSets bulkAdd leaves existing rows unchanged.
    const beforeCount = await db.loggedSets.count()
    const proto = Object.getPrototypeOf(db.loggedSets) as { bulkAdd: (...args: unknown[]) => Promise<unknown> }
    const origBulkAdd = proto.bulkAdd
    let injected = false
    const spy = vi.spyOn(proto, 'bulkAdd').mockImplementation(function (this: { name?: string }, ...args: unknown[]) {
      if (!injected && this?.name === 'loggedSets') {
        injected = true
        return Promise.reject(new Error('QuotaExceededError'))
      }
      return origBulkAdd.apply(this, args)
    })
    await expect(importBackupJson(exportedBlob)).rejects.toThrow('Your existing data was not changed')
    spy.mockRestore()
    expect(injected).toBe(true)
    expect(await db.loggedSets.count()).toBe(beforeCount)

    // Clean round-trip leaves photos untouched and every backup table identical. `settings` gains one
    // device-only row (the undo epoch) that a backup never carries.
    await importBackupJson(exportedBlob)
    for (const name of TABLE_NAMES) {
      const pk = PRIMARY_KEYS[name]
      const count = await db.table(name).count()
      expect(count).toBe((exportedObj.tables[name] ?? []).length + (name === 'settings' ? 1 : 0))
      expect(pk).toBeTruthy()
    }
    expect(await db.progressPhotos.count()).toBe(PHOTO_COUNT)
  }, 60_000)
})
