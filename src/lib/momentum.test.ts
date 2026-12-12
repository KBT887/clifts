import { describe, expect, it } from 'vitest'
import { daysBetween, localDayKey, momentum, momentumBand, momentumNote, retentionSignals, sameLocalDay, type SignalInput } from './momentum'

const at = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h, 0, 0)

const input = (over: Partial<SignalInput> = {}): SignalInput => ({
  now: at(2026, 1, 15),
  workouts: [],
  plannedDays: [3],
  weeklyTarget: 3,
  thisWeek: 1,
  streakWeeks: 2,
  activeSession: false,
  ignoresInARow: 0,
  nudgesLast7: 0,
  ...over,
})

describe('local time helpers', () => {
  it('counts calendar days, not hours', () => {
    expect(daysBetween(at(2026, 1, 15, 23), at(2026, 1, 16, 1))).toBe(1)
    expect(daysBetween(at(2026, 1, 15, 1), at(2026, 1, 15, 23))).toBe(0)
    expect(daysBetween(at(2026, 1, 15), at(2026, 1, 8))).toBe(-7)
  })

  it('survives a daylight saving change', () => {
    // 8 March 2026 is the North American spring change; a 23 hour day is still one day.
    expect(daysBetween(at(2026, 3, 7), at(2026, 3, 9))).toBe(2)
  })

  it('treats the same local date as the same day whatever the hour', () => {
    expect(sameLocalDay(at(2026, 1, 15, 0), at(2026, 1, 15, 23))).toBe(true)
    expect(sameLocalDay(at(2026, 1, 14, 23), at(2026, 1, 15, 0))).toBe(false)
    expect(localDayKey(at(2026, 1, 5))).toBe('2026-01-05')
  })
})

describe('retentionSignals', () => {
  it('reports the gap, the tenure and the recent count from the log', () => {
    const s = retentionSignals(
      input({
        now: at(2026, 1, 15),
        workouts: [at(2026, 1, 12).toISOString(), at(2026, 1, 2).toISOString()],
        plannedDays: [4, 3],
      }),
    )
    expect(s.gapDays).toBe(3)
    expect(s.tenureDays).toBe(13)
    expect(s.sessionsLast28).toBe(2)
    expect(s.workoutsTotal).toBe(2)
    expect(s.plannedToday).toBe(true) // 15 January 2026 is a Thursday, index 3
  })

  it('has no gap before the first workout', () => {
    const s = retentionSignals(input())
    expect(s.gapDays).toBeNull()
    expect(s.tenureDays).toBeNull()
    expect(s.workoutsTotal).toBe(0)
  })

  it('ignores workouts in the future and never reports a negative gap', () => {
    const s = retentionSignals(input({ workouts: [at(2026, 1, 20).toISOString()], now: at(2026, 1, 15) }))
    expect(s.gapDays).toBeNull()
    expect(s.workoutsTotal).toBe(0)
  })

  it('floors the weekly target at one', () => {
    expect(retentionSignals(input({ weeklyTarget: 0 })).weeklyTarget).toBe(1)
  })
})

describe('momentumScore', () => {
  const score = (over: Partial<SignalInput>) => momentum(input(over)).score

  it('is higher the more recently someone trained', () => {
    const today = score({ workouts: [at(2026, 1, 15, 8).toISOString()] })
    const lastWeek = score({ workouts: [at(2026, 1, 8).toISOString()] })
    const dormant = score({ workouts: [at(2025, 11, 1).toISOString()] })
    expect(today).toBeGreaterThan(lastWeek)
    expect(lastWeek).toBeGreaterThan(dormant)
  })

  it('is higher when the recent plan was followed', () => {
    const followed = score({ workouts: [at(2026, 1, 13).toISOString(), at(2026, 1, 11).toISOString()] })
    const drifting = score({ workouts: [at(2026, 1, 4).toISOString()] })
    expect(followed).toBeGreaterThan(drifting)
  })

  it('is lower once notes go unanswered', () => {
    expect(score({ ignoresInARow: 2 })).toBeLessThan(score({ ignoresInARow: 0 }))
  })

  it('rises while a workout is open', () => {
    expect(score({ activeSession: true })).toBeGreaterThan(score({ activeSession: false }))
  })

  it('stays inside 0 to 100', () => {
    for (const value of [score({}), score({ workouts: [at(2026, 1, 15, 8).toISOString()], streakWeeks: 52, weeklyTarget: 1 })]) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(100)
    }
  })
})

describe('momentumBand', () => {
  it('draws the bands where the copy says it does', () => {
    expect(momentumBand(100)).toBe('strong')
    expect(momentumBand(72)).toBe('strong')
    expect(momentumBand(71)).toBe('steady')
    expect(momentumBand(46)).toBe('steady')
    expect(momentumBand(45)).toBe('slipping')
    expect(momentumBand(26)).toBe('slipping')
    expect(momentumBand(25)).toBe('dormant')
    expect(momentumBand(0)).toBe('dormant')
  })
})

describe('momentumNote', () => {
  it('says there is nothing to read yet before the first workout', () => {
    expect(momentumNote(momentum(input()))).toContain('No workouts logged yet')
  })

  it('never scolds', () => {
    const dormant = momentum(input({ workouts: [at(2025, 11, 1).toISOString()] }))
    expect(dormant.band).toBe('dormant')
    expect(momentumNote(dormant)).toContain('backing off')
  })

  it('is plain about a strong rhythm', () => {
    const strong = momentum(input({ workouts: [at(2026, 1, 15, 8).toISOString()], streakWeeks: 6 }))
    expect(strong.band).toBe('strong')
    expect(momentumNote(strong)).toContain('trained today')
  })
})
