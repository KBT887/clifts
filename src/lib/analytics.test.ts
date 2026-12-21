import { describe, expect, it } from 'vitest'
import type { Routine } from '../db/schema'
import { chartMetric, epley, inRange, liftPrs, liftSeries, lowerIsBetter, newRecord, plannedDayIndices, plannedPerWeek, sessionVolume, streakNote, weeklyStreak, type SetRow } from './analytics'
import { makeStoredWeight, type Unit } from './units'

const set = (w: number, reps: number, at: string, over: Partial<SetRow> & { unit?: Unit } = {}): SetRow => {
  const { unit, ...rest } = over
  return { sessionId: at.slice(0, 10), setType: 'working', reps, completedAt: at, ...makeStoredWeight(w, unit ?? 'lb'), ...rest }
}
const routine = (days: number[]): Routine => ({ id: String(days), name: 'r', isTemplate: false, scheduleDays: days, slots: [] })

describe('epley', () => {
  it('uses the exact weight for a single and the formula up to 12 reps', () => {
    expect(epley(200, 1)).toBe(200)
    expect(epley(100, 10)).toBeCloseTo(133.333, 3)
    expect(epley(100, 12)).toBeCloseTo(140, 6)
  })
  it('rejects 13+ reps, 0 reps and zero load', () => {
    expect(epley(100, 13)).toBeNull()
    expect(epley(100, 0)).toBeNull()
    expect(epley(0, 5)).toBeNull()
  })
})

describe('liftSeries', () => {
  const bench = { loadMode: 'external' } as const
  it('takes the best working or failure set per session and ignores warm-up and drop sets', () => {
    const sets = [
      set(135, 5, '2026-01-05T10:00:00Z'),
      set(225, 1, '2026-01-05T10:10:00Z', { setType: 'warmup' }),
      set(100, 15, '2026-01-05T10:20:00Z'),
      set(185, 3, '2026-01-12T10:00:00Z', { setType: 'failure' }),
      set(300, 1, '2026-01-12T10:05:00Z', { setType: 'drop' }),
    ]
    expect(liftSeries(sets, bench, 'lb').map((p) => p.value)).toEqual([157.5, 203.5])
  })
  it('keeps kg sets exact in kg and converts without drifting in lb', () => {
    const sets = [set(100, 1, '2026-01-05T10:00:00Z', { unit: 'kg' })]
    expect(liftSeries(sets, bench, 'kg')[0].value).toBe(100)
    expect(liftSeries(sets, bench, 'lb')[0].value).toBe(220.5)
  })
  it('charts max reps for bodyweight and assisted lifts, never a 0 lb e1RM', () => {
    const sets = [set(0, 8, '2026-01-05T10:00:00Z'), set(0, 11, '2026-01-05T10:05:00Z')]
    expect(liftSeries(sets, { loadMode: 'bodyweight_plus_extra' }, 'lb')).toEqual([{ t: Date.parse('2026-01-05T10:05:00Z'), value: 11 }])
    expect(liftSeries(sets, { loadMode: 'assisted' }, 'lb')[0].value).toBe(11)
  })
})

describe('liftPrs', () => {
  it('finds heaviest, best e1RM and best volume set, dated at first achievement', () => {
    const sets = [
      set(225, 3, '2026-01-05T10:00:00Z'),
      set(225, 3, '2026-02-05T10:00:00Z'),
      set(135, 12, '2026-03-05T10:00:00Z'),
      set(315, 1, '2026-03-06T10:00:00Z', { setType: 'warmup' }),
    ]
    const prs = Object.fromEntries(liftPrs(sets, { loadMode: 'external' }, 'lb').map((p) => [p.label, p]))
    expect(prs['Heaviest set']).toMatchObject({ value: 225, at: Date.parse('2026-01-05T10:00:00Z') })
    expect(prs['Best e1RM'].value).toBe(247.5)
    expect(prs['Best set volume'].value).toBe(1620)
  })
  it('gives reps based PRs for bodyweight lifts', () => {
    const sets = [set(0, 10, '2026-01-05T10:00:00Z'), set(25, 6, '2026-01-12T10:00:00Z')]
    const prs = liftPrs(sets, { loadMode: 'bodyweight_plus_extra' }, 'lb')
    expect(prs.map((p) => [p.label, p.value])).toEqual([['Most reps', 10], ['Heaviest added load', 25]])
    expect(liftPrs(sets, { loadMode: 'assisted' }, 'lb').map((p) => p.label)).toEqual(['Most reps', 'Least assistance'])
  })
  it('is empty with no counted sets', () => {
    expect(liftPrs([set(100, 5, '2026-01-05T10:00:00Z', { setType: 'warmup' })], { loadMode: 'external' }, 'lb')).toEqual([])
  })
})

describe('weeklyStreak', () => {
  // Wed 2026-12-09 is in the week of Mon 2026-12-07 (local time).
  const now = new Date(2026, 11, 9, 12)
  const day = (m: number, d: number) => new Date(2026, m, d, 9).toISOString()
  const plan = [routine([0, 2, 4])] // 3 workouts a week

  it('counts distinct assigned days across routines', () => {
    expect(plannedPerWeek([routine([0, 2]), routine([2, 4])])).toBe(3)
  })
  it('counts met past weeks, and this week only once met', () => {
    const lastTwo = [day(11, 1), day(11, 2), day(11, 3), day(10, 24), day(10, 25), day(10, 26)]
    expect(weeklyStreak(lastTwo, plan, now)).toMatchObject({ weeks: 2, thisWeek: 0, target: 3, hasPlan: true })
    const met = [...lastTwo, day(11, 7), day(11, 8), day(11, 9)]
    expect(weeklyStreak(met, plan, now).weeks).toBe(3)
  })
  it('an unfinished current week does not break the streak', () => {
    expect(weeklyStreak([day(11, 1), day(11, 2), day(11, 3), day(11, 7)], plan, now).weeks).toBe(1)
  })
  it('a missed week resets it', () => {
    // Week of Nov 30 has 3, week of Nov 23 has 2, week of Nov 16 has 3.
    const dates = [day(10, 30), day(11, 1), day(11, 2), day(10, 23), day(10, 24), day(10, 16), day(10, 17), day(10, 18)]
    expect(weeklyStreak(dates, plan, now).weeks).toBe(1)
  })
  it('without a plan one workout a week counts, and says so', () => {
    expect(weeklyStreak([day(11, 2), day(10, 25)], [], now)).toMatchObject({ weeks: 2, target: 1, hasPlan: false })
    expect(weeklyStreak([], [], now).weeks).toBe(0)
  })
  it('weeks run Monday to Sunday: Sunday belongs to the week that started the Monday before', () => {
    // Sun Dec 6 and Mon Dec 7 are different weeks.
    expect(weeklyStreak([day(11, 6)], [], now).weeks).toBe(1)
    expect(weeklyStreak([day(11, 6)], [], new Date(2026, 11, 6, 20)).weeks).toBe(1)
  })
  it('returns sorted unique doneDays for the current local week only and plannedDays across routines', () => {
    // Week of Mon Dec 7: two workouts on Mon Dec 7 (0) and one on Wed Dec 9 (2); Sun Dec 6 belongs to last week.
    const dates = [
      new Date(2026, 11, 6, 18).toISOString(),
      new Date(2026, 11, 7, 8).toISOString(),
      new Date(2026, 11, 7, 18).toISOString(),
      new Date(2026, 11, 9, 9).toISOString(),
    ]
    const routines = [routine([4, 0]), routine([2, 0])]
    expect(plannedDayIndices(routines)).toEqual([0, 2, 4])
    const s = weeklyStreak(dates, routines, now)
    expect(s.doneDays).toEqual([0, 2])
    expect(s.plannedDays).toEqual([0, 2, 4])
    expect(s.thisWeek).toBe(3)
    expect(s.weeks).toBe(1)
  })
  it('maps Sunday to day index 6 inside its Mon-Sun week', () => {
    const sun = new Date(2026, 11, 13, 18) // Sun Dec 13, in week of Mon Dec 7
    const s = weeklyStreak([sun.toISOString()], [], sun)
    expect(s.doneDays).toEqual([6])
  })
  it('writes calm, exclamation-free streak notes for Progress and Finish summary', () => {
    const base = { weeks: 1, thisWeek: 1, target: 3, hasPlan: true, doneDays: [0], plannedDays: [0, 2, 4] }
    const mid = { weeks: 1, thisWeek: 2, target: 3, hasPlan: true, doneDays: [0, 2], plannedDays: [0, 2, 4] }
    const met = { weeks: 2, thisWeek: 3, target: 3, hasPlan: true, doneDays: [0, 2, 4], plannedDays: [0, 2, 4] }
    const extra = { weeks: 2, thisWeek: 4, target: 3, hasPlan: true, doneDays: [0, 2, 4, 5], plannedDays: [0, 2, 4] }
    const noPlan = { weeks: 0, thisWeek: 0, target: 1, hasPlan: false, doneDays: [], plannedDays: [] }

    const notes = [
      streakNote(base),
      streakNote(noPlan),
      streakNote(mid, base),
      streakNote(met, mid),
      streakNote(extra, met),
    ]
    expect(notes[0]).toBe('Weeks with 3 workouts or more, as planned.')
    expect(notes[1]).toBe('No plan yet, so a week counts with 1 workout.')
    expect(notes[2]).toBe('1 more workout this week to extend your streak.')
    expect(notes[3]).toBe('Weekly target met. Streak is now 2 weeks.')
    expect(notes[4]).toBe('Weekly target met (4 of 3 this week).')
    for (const line of notes) {
      expect(line).not.toContain('!')
    }
  })
})

describe('inRange', () => {
  const now = Date.UTC(2026, 11, 1)
  const day = 86_400_000
  const pts = [400, 365, 364, 91, 90, 30, 29, 0].map((d) => ({ t: now - d * day, value: d }))
  const days = (r: Parameters<typeof inRange>[1]) => inRange(pts, r, now).map((p) => p.value)

  it('keeps points on the boundary and drops older ones', () => {
    expect(days('1M')).toEqual([30, 29, 0])
    expect(days('3M')).toEqual([91, 90, 30, 29, 0])
    expect(days('1Y')).toEqual([365, 364, 91, 90, 30, 29, 0])
  })
  it('All keeps everything; empty stays empty', () => {
    expect(days('All')).toHaveLength(8)
    expect(inRange([], '1M', now)).toEqual([])
  })
})

describe('sessionVolume', () => {
  it('sums weight x reps over working and failure sets only', () => {
    const sets = [set(100, 5, '2026-01-05T10:00:00Z'), set(50, 10, '2026-01-05T10:05:00Z', { setType: 'failure' }), set(45, 10, '2026-01-05T10:06:00Z', { setType: 'warmup' })]
    expect(sessionVolume(sets, 'lb')).toBe(1000)
    expect(sessionVolume([], 'lb')).toBe(0)
  })
})

describe('newRecord', () => {
  const bench = { loadMode: 'external' } as const
  const pushUp = { loadMode: 'bodyweight_plus_extra' } as const
  const prior = [set(135, 5, '2026-01-01T10:00:00Z')]
  it('reports a better e1RM against earlier sessions', () => {
    expect(newRecord([set(145, 5, '2026-02-01T10:00:00Z')], prior, bench, 'lb')).toEqual({ metric: 'e1rm', value: 169.2 })
  })
  it('reports nothing for a tie or a lower best', () => {
    expect(newRecord([set(135, 5, '2026-02-01T10:00:00Z')], prior, bench, 'lb')).toBeNull()
    expect(newRecord([set(125, 5, '2026-02-01T10:00:00Z')], prior, bench, 'lb')).toBeNull()
  })
  it('reports nothing on the first-ever session of a lift', () => {
    expect(newRecord([set(300, 5, '2026-02-01T10:00:00Z')], [], bench, 'lb')).toBeNull()
  })
  it('uses most reps for bodyweight lifts and ignores warm-ups', () => {
    const before = [set(0, 20, '2026-01-01T10:00:00Z')]
    expect(newRecord([set(0, 25, '2026-02-01T10:00:00Z')], before, pushUp, 'lb')).toEqual({ metric: 'reps', value: 25 })
    expect(newRecord([set(0, 30, '2026-02-01T10:00:00Z', { setType: 'warmup' })], before, pushUp, 'lb')).toBeNull()
  })
})

describe('high-rep lifts (over 12 reps)', () => {
  const curl = { loadMode: 'external' } as const
  const sets = [set(40, 15, '2026-01-05T10:00:00Z'), set(45, 20, '2026-01-12T10:00:00Z'), set(50, 15, '2026-01-19T10:00:00Z')]

  it('charts best weight instead of dropping every set', () => {
    expect(liftSeries(sets, curl, 'lb')).toEqual([])
    expect(chartMetric(curl, sets)).toBe('weight')
    expect(liftSeries(sets, curl, 'lb', 'weight').map((p) => p.value)).toEqual([40, 45, 50])
  })
  it('keeps the e1RM chart when at least one set is within 12 reps', () => {
    const mixed = [...sets, set(100, 5, '2026-01-26T10:00:00Z')]
    expect(chartMetric(curl, mixed)).toBe('e1rm')
  })
  it('still reports PRs when the series is empty', () => {
    const prs = liftPrs(sets, curl, 'lb')
    expect(prs.map((p) => p.label)).toEqual(['Heaviest set', 'Best set volume'])
    expect(prs.find((p) => p.label === 'Heaviest set')?.value).toBe(50)
    expect(prs.find((p) => p.label === 'Best set volume')?.value).toBe(900)
  })
  it('does not switch to weight for a lift with no counting sets or no load', () => {
    expect(chartMetric(curl, [])).toBe('e1rm')
    expect(chartMetric(curl, [set(0, 15, '2026-01-05T10:00:00Z')])).toBe('e1rm')
  })
})

describe('assisted lifts', () => {
  const assisted = { loadMode: 'assisted' } as const
  const sets = [set(60, 8, '2026-01-05T10:00:00Z'), set(50, 8, '2026-01-05T10:10:00Z'), set(40, 8, '2026-01-12T10:00:00Z')]

  it('charts assistance, lowest per session, with lower as the improvement', () => {
    expect(chartMetric(assisted, sets)).toBe('assistance')
    expect(liftSeries(sets, assisted, 'lb', 'assistance').map((p) => p.value)).toEqual([50, 40])
    expect(lowerIsBetter('assistance')).toBe(true)
    expect(lowerIsBetter('weight')).toBe(false)
  })
  it('keeps timed assisted lifts on seconds', () => {
    expect(chartMetric({ loadMode: 'assisted', trackingMode: 'seconds' }, sets)).toBe('seconds')
  })
})
