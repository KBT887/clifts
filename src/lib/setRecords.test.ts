import { describe, expect, it } from 'vitest'
import type { Exercise, LoggedSet } from '../db/schema'
import { RECORD_LABEL, sessionSetRecords, setRecords, type HistoricalSession, type PriorSet, type RecordSet } from './setRecords'
import { makeStoredWeight } from './units'

const bench = { loadMode: 'external' } as const
const pullup = { loadMode: 'bodyweight_plus_extra' } as const
const assisted = { loadMode: 'assisted' } as const

const prior = (weight: number, reps: number, extra: Partial<PriorSet> = {}, unit: 'kg' | 'lb' = 'kg'): PriorSet => ({
  sessionId: 'old',
  setType: 'working',
  reps,
  completedAt: '2026-01-01T10:00:00.000Z',
  ...makeStoredWeight(weight, unit),
  ...extra,
})

let n = 0
const draft = (weight: number | null, reps: number, extra: Partial<RecordSet> = {}): RecordSet => ({
  id: `s${++n}`,
  setType: 'working',
  weight,
  unit: 'kg',
  reps,
  completed: true,
  ...extra,
})

const marks = (history: PriorSet[], sets: RecordSet[], lift: Pick<Exercise, 'loadMode'> = bench, unit: 'kg' | 'lb' = 'kg') =>
  sets.map((s) => setRecords(history, sets, lift, unit).get(s.id) ?? null)

describe('setRecords', () => {
  it('marks a heavier weight as best weight', () => {
    expect(marks([prior(100, 5)], [draft(102.5, 1)])).toEqual(['weight'])
  })

  it('marks a higher estimate when the weight is not heavier', () => {
    // 100 x 10 estimates 133.3; the old best was 100 x 5 (116.7)
    expect(marks([prior(100, 5)], [draft(100, 10)])).toEqual(['e1rm'])
  })

  it('marks more reps at a weight or heavier when the estimate does not rise', () => {
    // history: 100 x 5 (116.7) and 80 x 12 (112). 100 x 6 is an e1rm too, so use a lighter weight: 90 x 8 = 114 (no), reps at 90+ best is 5.
    expect(marks([prior(100, 5), prior(80, 12)], [draft(90, 8)])).toEqual(['reps'])
  })

  it('does not mark a set that only matches the old best', () => {
    expect(marks([prior(100, 5)], [draft(100, 5)])).toEqual([null])
  })

  it('shows only the first mark that applies: weight, then estimate, then reps', () => {
    expect(marks([prior(100, 5)], [draft(110, 8)])).toEqual(['weight'])
  })

  it('judges a second set against the first one in the same workout', () => {
    const sets = [draft(105, 5), draft(105, 5), draft(107.5, 5)]
    expect(marks([prior(100, 5)], sets)).toEqual(['weight', null, 'weight'])
  })

  it('ignores warm-ups both as history and as marked sets', () => {
    expect(marks([prior(150, 5, { setType: 'warmup' })], [draft(105, 5)])).toEqual([null])
    const sets = [draft(150, 5, { setType: 'warmup' }), draft(110, 5)]
    expect(marks([prior(100, 5)], sets)).toEqual([null, 'weight'])
    // a warm-up in this workout does not raise the bar for the next set
    expect(marks([prior(100, 5)], [draft(120, 5, { setType: 'warmup' }), draft(110, 5)])).toEqual([null, 'weight'])
  })

  it('ignores history from off days', () => {
    expect(marks([prior(200, 5, { isOffDayFrozen: true }), prior(100, 5)], [draft(110, 5)])).toEqual(['weight'])
  })

  it('shows no marks when the lift has no history', () => {
    expect(marks([], [draft(100, 5), draft(110, 5)])).toEqual([null, null])
    expect(marks([prior(100, 5, { setType: 'warmup' }), prior(90, 5, { isOffDayFrozen: true })], [draft(110, 5)])).toEqual([null])
  })

  it('skips sets that are not logged, have no weight, or have no reps', () => {
    expect(marks([prior(100, 5)], [draft(110, 5, { completed: false }), draft(null, 5), draft(110, 0)])).toEqual([null, null, null])
  })

  it('compares kg history with a lb session and the other way round', () => {
    // 100 kg = 220.5 lb: 225 lb is heavier, 220 lb is not
    expect(marks([prior(100, 5)], [draft(225, 5, { unit: 'lb' })], bench, 'lb')).toEqual(['weight'])
    expect(marks([prior(100, 5)], [draft(220, 5, { unit: 'lb' })], bench, 'lb')).toEqual([null])
    expect(marks([prior(225, 5, {}, 'lb')], [draft(102.5, 5)], bench, 'kg')).toEqual(['weight'])
  })

  it('gives bodyweight lifts only a most reps mark, at the same added load or more', () => {
    const history = [prior(0, 8), prior(10, 5)]
    expect(marks(history, [draft(0, 9)], pullup)).toEqual(['reps'])
    expect(marks(history, [draft(0, 8)], pullup)).toEqual([null])
    expect(marks([...history, prior(20, 4)], [draft(20, 6)], pullup)).toEqual(['reps'])
    // heavier added load alone is not a record for these lifts
    expect(marks(history, [draft(20, 3)], pullup)).toEqual([null])
    expect(marks(history, [draft(null, 9)], pullup)).toEqual(['reps'])
  })

  it('reads less assistance as the heavier end for assisted lifts', () => {
    const history = [prior(30, 8), prior(20, 6)]
    expect(marks(history, [draft(20, 9)], assisted)).toEqual(['reps'])
    expect(marks(history, [draft(40, 8)], assisted)).toEqual([null])
    expect(marks(history, [draft(10, 7)], assisted)).toEqual([null])
  })

  it('counts a failure set and skips a drop set', () => {
    expect(marks([prior(100, 5)], [draft(110, 5, { setType: 'failure' })])).toEqual(['weight'])
    expect(marks([prior(100, 5)], [draft(110, 5, { setType: 'drop' })])).toEqual([null])
  })

  it('recomputes when a set is edited', () => {
    const history = [prior(100, 5)]
    const set = draft(110, 5)
    expect(setRecords(history, [set], bench, 'kg').get(set.id)).toBe('weight')
    expect(setRecords(history, [{ ...set, weight: 100 }], bench, 'kg').has(set.id)).toBe(false)
  })

  it('marks best volume when weight and estimate do not rise (e.g. high-rep sets above 12 reps)', () => {
    // 100 x 5 (e1RM 116.7, vol 500) and 80 x 12 (e1RM 112, vol 960).
    // 70 x 15 has weight 70 <= 100, e1RM null (>12 reps), volume 1050 > 960 -> 'volume'.
    const history = [prior(100, 5), prior(80, 12)]
    expect(marks(history, [draft(70, 15)])).toEqual(['volume'])
    expect(RECORD_LABEL.volume).toBe('Best volume')
  })
})

describe('sessionSetRecords (Log history)', () => {
  const mkSession = (id: string, startedAt: string, completedAt: string | null = startedAt): HistoricalSession => ({
    id,
    startedAt,
    completedAt,
  })
  const mkLogged = (
    id: string,
    sessionId: string,
    exerciseId: string,
    setOrder: number,
    weight: number,
    reps: number,
    completedAt: string,
    extra: Partial<LoggedSet> = {},
  ): LoggedSet => ({
    id,
    sessionId,
    exerciseId,
    repRangeKey: '5-8',
    setOrder,
    setType: 'working',
    ...makeStoredWeight(weight, 'lb'),
    reps,
    isOffDayFrozen: false,
    completedAt,
    ...extra,
  })
  const lifts = new Map<string, Pick<Exercise, 'loadMode'>>([
    ['bench', bench],
    ['pullup', pullup],
  ])

  it('marks records strictly against earlier completed sessions and ignores later or incomplete sessions', () => {
    const s1 = mkSession('s1', '2026-01-01T10:00:00.000Z', '2026-01-01T11:00:00.000Z')
    const s2 = mkSession('s2', '2026-01-08T10:00:00.000Z', '2026-01-08T11:00:00.000Z')
    const s3 = mkSession('s3', '2026-01-15T10:00:00.000Z', '2026-01-15T11:00:00.000Z')
    const incomplete = mkSession('s0', '2025-12-25T10:00:00.000Z', null)

    const s0Sets = [mkLogged('z1', 's0', 'bench', 1, 300, 10, '2025-12-25T10:30:00.000Z')]
    const s1Sets = [
      mkLogged('a1', 's1', 'bench', 1, 185, 5, '2026-01-01T10:15:00.000Z'),
      mkLogged('a2', 's1', 'pullup', 2, 0, 8, '2026-01-01T10:25:00.000Z'),
    ]
    const s2Sets = [
      mkLogged('b0', 's2', 'bench', 1, 225, 5, '2026-01-08T10:10:00.000Z', { setType: 'warmup' }),
      mkLogged('b1', 's2', 'bench', 2, 185, 5, '2026-01-08T10:15:00.000Z'), // tie -> no mark
      mkLogged('b2', 's2', 'bench', 3, 195, 5, '2026-01-08T10:20:00.000Z'), // beats s1 185 -> Best weight
      mkLogged('b3', 's2', 'pullup', 4, 0, 10, '2026-01-08T10:30:00.000Z'), // beats s1 8 -> Most reps
    ]
    const s3Sets = [
      mkLogged('c1', 's3', 'bench', 1, 135, 15, '2026-01-15T10:15:00.000Z'), // vol 2025 > 195*5 (975) -> Best volume
    ]

    const allSessions = [s3, s1, incomplete, s2] // intentionally unsorted
    const byLift = new Map<string, LoggedSet[]>([
      ['bench', [...s0Sets, ...s1Sets.filter((x) => x.exerciseId === 'bench'), ...s2Sets.filter((x) => x.exerciseId === 'bench'), ...s3Sets]],
      ['pullup', [...s1Sets.filter((x) => x.exerciseId === 'pullup'), ...s2Sets.filter((x) => x.exerciseId === 'pullup')]],
    ])

    // First completed session has no earlier completed sessions (incomplete s0 is excluded) -> zero marks.
    expect([...sessionSetRecords(s1, s1Sets, byLift, allSessions, lifts, 'lb')]).toEqual([])

    // Second session compares only against s1 (ignores s3 and incomplete s0), skips warm-up and ties.
    const r2 = sessionSetRecords(s2, s2Sets, byLift, allSessions, lifts, 'lb')
    expect(r2.has('b0')).toBe(false)
    expect(r2.has('b1')).toBe(false)
    expect(r2.get('b2')).toBe('weight')
    expect(r2.get('b3')).toBe('reps')

    // Third session compares against s1 + s2 -> high-rep volume record.
    const r3 = sessionSetRecords(s3, s3Sets, byLift, allSessions, lifts, 'lb')
    expect(r3.get('c1')).toBe('volume')
  })

  it('orders sets strictly by setOrder inside the session even if passed unsorted', () => {
    const s1 = mkSession('s1', '2026-01-01T10:00:00.000Z', '2026-01-01T11:00:00.000Z')
    const s2 = mkSession('s2', '2026-01-08T10:00:00.000Z', '2026-01-08T11:00:00.000Z')
    const s1Sets = [mkLogged('a1', 's1', 'bench', 1, 185, 5, '2026-01-01T10:15:00.000Z')]
    // Set 1 is 195, set 2 is 195 (tie with set 1), set 3 is 205 (beats set 1). Passed reversed.
    const s2Sets = [
      mkLogged('b3', 's2', 'bench', 3, 205, 5, '2026-01-08T10:25:00.000Z'),
      mkLogged('b2', 's2', 'bench', 2, 195, 5, '2026-01-08T10:20:00.000Z'),
      mkLogged('b1', 's2', 'bench', 1, 195, 5, '2026-01-08T10:15:00.000Z'),
    ]
    const byLift = new Map<string, LoggedSet[]>([['bench', [...s1Sets, ...s2Sets]]])
    const res = sessionSetRecords(s2, s2Sets, byLift, [s1, s2], lifts, 'lb')
    expect(res.get('b1')).toBe('weight')
    expect(res.has('b2')).toBe(false)
    expect(res.get('b3')).toBe('weight')
  })
})
