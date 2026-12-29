import { describe, expect, it } from 'vitest'
import type { Exercise, LoggedSet } from '../../db'
import { buildRoutineDraft } from './routineDraft'

const lift = (id: string, min = 8, max = 12, rest = 90): Exercise =>
  ({ id, name: id, defaultRepRange: { min, max }, defaultRestSeconds: rest }) as Exercise
const set = (exerciseId: string, over: Partial<LoggedSet> = {}): LoggedSet =>
  ({ id: Math.random().toString(), exerciseId, repRangeKey: '5-8', setType: 'working', ...over }) as LoggedSet
const lifts = [lift('bench'), lift('row'), lift('squat', 5, 5, 180)]
const session = { routineSnapshotName: 'Push', startedAt: '2026-12-05T10:00:00' }

describe('buildRoutineDraft', () => {
  it('keeps lifts in the order first done, one slot each, with the session name', () => {
    const d = buildRoutineDraft(session, [set('row'), set('bench'), set('row')], lifts)
    expect(d.name).toBe('Push')
    expect(d.slots.map((s) => s.exerciseId)).toEqual(['row', 'bench'])
    expect(d.slots.map((s) => s.order)).toEqual([0, 1])
    expect(d.leftOut).toBe(0)
  })

  it('does not count warm-ups, but keeps at least one set', () => {
    const d = buildRoutineDraft(session, [set('bench', { setType: 'warmup' }), set('bench'), set('bench'), set('row', { setType: 'warmup' })], lifts)
    expect(d.slots.map((s) => s.targetSets)).toEqual([2, 1])
  })

  it('merges a lift done in two separate blocks into one slot', () => {
    const d = buildRoutineDraft(session, [set('bench'), set('row'), set('bench')], lifts)
    expect(d.slots.map((s) => [s.exerciseId, s.targetSets])).toEqual([['bench', 2], ['row', 1]])
  })

  it('takes the rep range from the logged sets, else the lift default and rest', () => {
    const d = buildRoutineDraft(session, [set('bench', { repRangeKey: '6-10' }), set('squat', { repRangeKey: 'junk' }), set('row', { repRangeKey: '12-8' })], lifts)
    expect(d.slots.map((s) => [s.repMin, s.repMax])).toEqual([[6, 10], [5, 5], [8, 12]])
    expect(d.slots.map((s) => s.restSeconds)).toEqual([90, 180, 90])
  })

  it('keeps timed ranges above 50 seconds for timed lifts, and still rejects them for rep lifts', () => {
    const plank = { ...lift('plank', 30, 60, 60), trackingMode: 'seconds' } as Exercise
    const d = buildRoutineDraft(session, [set('plank', { repRangeKey: '60-90' }), set('bench', { repRangeKey: '60-90' })], [plank, ...lifts])
    expect(d.slots.map((s) => [s.exerciseId, s.repMin, s.repMax])).toEqual([['plank', 60, 90], ['bench', 8, 12]])
    const long = buildRoutineDraft(session, [set('plank', { repRangeKey: '120-600' })], [plank])
    expect([long.slots[0].repMin, long.slots[0].repMax]).toEqual([120, 600])
    const over = buildRoutineDraft(session, [set('plank', { repRangeKey: '60-601' })], [plank])
    expect([over.slots[0].repMin, over.slots[0].repMax]).toEqual([30, 60])
  })

  it('leaves out lifts that no longer exist and counts them', () => {
    const d = buildRoutineDraft(session, [set('gone'), set('bench'), set('gone2')], lifts)
    expect(d.slots.map((s) => s.exerciseId)).toEqual(['bench'])
    expect(d.leftOut).toBe(2)
  })

  it('returns no slots when nothing is left', () => {
    const d = buildRoutineDraft(session, [set('gone')], lifts)
    expect(d.slots).toEqual([])
    expect(d.leftOut).toBe(1)
  })

  it('falls back to a dated name when the workout has none, and trims long names', () => {
    const expected = `Workout on ${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date('2026-12-05T10:00:00'))}`
    expect(buildRoutineDraft({ routineSnapshotName: '', startedAt: '2026-12-05T10:00:00' }, [], lifts).name).toBe(expected)
    expect(buildRoutineDraft({ routineSnapshotName: '', startedAt: '2026-12-05T10:00:00' }, [], lifts, 'en-GB').name).toBe('Workout on 5 Dec')
    expect(buildRoutineDraft({ routineSnapshotName: '', startedAt: '2026-12-05T10:00:00' }, [], lifts, 'en-US').name).toBe('Workout on Dec 5')
    expect(buildRoutineDraft({ routineSnapshotName: 'x'.repeat(60), startedAt: '2026-12-05T10:00:00' }, [], lifts).name).toHaveLength(40)
  })

  it('caps sets at 10 and lifts at 20', () => {
    const many = Array.from({ length: 25 }, (_, i) => lift(`l${i}`))
    const d = buildRoutineDraft(session, [...many.map((l) => set(l.id)), ...Array.from({ length: 12 }, () => set('l0'))], many)
    expect(d.slots).toHaveLength(20)
    expect(d.slots[0].targetSets).toBe(10)
    expect(d.leftOut).toBe(5)
  })

  it('carries valid adjacent 2-lift supersetGroup tags and drops 3-lift giant sets and orphaned pairs', () => {
    const pair = buildRoutineDraft(
      session,
      [
        set('bench', { supersetGroup: 'ss_1' }),
        set('row', { supersetGroup: 'ss_1' }),
        set('squat'),
      ],
      lifts,
    )
    expect(pair.slots.map((s) => s.supersetGroup)).toEqual(['ss_1', 'ss_1', undefined])

    const giant = buildRoutineDraft(
      session,
      [
        set('bench', { supersetGroup: 'ss_1' }),
        set('row', { supersetGroup: 'ss_1' }),
        set('squat', { supersetGroup: 'ss_1' }),
      ],
      lifts,
    )
    expect(giant.slots.map((s) => s.supersetGroup)).toEqual([undefined, undefined, undefined])

    // If one lift of a 2-lift pair was deleted, cleanSupersets drops the orphan tag cleanly.
    const orphan = buildRoutineDraft(
      session,
      [set('bench', { supersetGroup: 'ss_1' }), set('gone', { supersetGroup: 'ss_1' })],
      lifts,
    )
    expect(orphan.slots).toHaveLength(1)
    expect(orphan.slots[0].supersetGroup).toBeUndefined()
  })
})
