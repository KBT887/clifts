import { describe, expect, it } from 'vitest'
import { ALL_POOL_LINES, ALL_STYLED_LINES, cleanFirstName, finishLine, historyFacts, restLine, type RestLineInput } from './encourage'
import type { CoachSex, CoachStyle } from './coach'
import type { SetRow } from './analytics'

const base: RestLineInput = {
  seed: '2026-12-11T10:00:00.000Z',
  index: 0,
  setType: 'working',
  weight: 100,
  reps: 5,
  history: { lastSession: [], bestE1rm: null },
  external: true,
  liftSetsLeft: 2,
  doneTotal: 1,
  totalSets: 12,
}
const withHist = (lastSession: { weight: number; reps: number }[], bestE1rm: number | null) => ({ ...base, history: { lastSession, bestE1rm } })
// Every line is checked against these markers, so the test sees which fact won.
const has = (line: string, re: RegExp) => expect(line).toMatch(re)

describe('restLine priority', () => {
  it('new best e1RM beats everything else', () => {
    // 100 x 5 = 116.7; best 110; also heavier than last time and last set of lift.
    has(restLine({ ...withHist([{ weight: 90, reps: 5 }], 110), liftSetsLeft: 0 }), /best|strongest/)
  })
  it('heavier than last time comes before more reps and last set', () => {
    has(restLine({ ...withHist([{ weight: 90, reps: 8 }], 999), liftSetsLeft: 0 }), /Heavier|More weight/)
  })
  it('more reps at the same weight', () => {
    has(restLine(withHist([{ weight: 100, reps: 4 }], 999)), /reps/)
  })
  it('last set of the lift when no better fact', () => {
    has(restLine({ ...withHist([{ weight: 100, reps: 5 }], 999), liftSetsLeft: 0 }), /Last set|Final set/)
  })
  it('halfway through the workout', () => {
    has(restLine({ ...withHist([{ weight: 100, reps: 5 }], 999), doneTotal: 6 }), /Halfway|Half done/)
  })
  it('falls back to a general line, also while history is loading, for warm-ups and with no weight', () => {
    const general = restLine(withHist([{ weight: 100, reps: 5 }], 999))
    expect(ALL_POOL_LINES).toContain(general)
    expect(ALL_POOL_LINES).toContain(restLine({ ...base, history: undefined }))
    expect(restLine({ ...withHist([], 50), setType: 'warmup', liftSetsLeft: 0 })).not.toMatch(/Last set|Final set|best/)
    expect(restLine({ ...base, weight: null, liftSetsLeft: 0 })).not.toMatch(/Last set|Final set/)
  })
  it('does not claim a best for a bodyweight lift', () => {
    expect(restLine({ ...withHist([], 1), external: false, weight: 0, reps: 12 })).not.toMatch(/best|strongest/)
  })
})

describe('names', () => {
  it('uses the name on about one line in three, never when there is none', () => {
    const lines = Array.from({ length: 60 }, (_, index) => restLine({ ...base, history: undefined, index, name: 'Sam' }))
    const named = lines.filter((l) => l.includes('Sam')).length
    expect(named).toBeGreaterThanOrEqual(15)
    expect(named).toBeLessThanOrEqual(25)
    for (let index = 0; index < 60; index++) expect(restLine({ ...base, index })).not.toContain('{name}')
    expect(lines.join('')).not.toContain('{name}')
  })
  it('cleans the name', () => {
    expect(cleanFirstName('  Sam   Lee ')).toBe('Sam Lee')
    expect(cleanFirstName('x'.repeat(50))).toHaveLength(30)
    expect(cleanFirstName(undefined)).toBe('')
  })
})

describe('determinism and repeats', () => {
  it('returns the same line for the same inputs', () => {
    const a = restLine({ ...base, index: 3, name: 'Sam' })
    expect(restLine({ ...base, index: 3, name: 'Sam' })).toBe(a)
  })
  it('never repeats a line twice in a row, across seeds and fact types', () => {
    const variants: Partial<RestLineInput>[] = [
      { history: undefined },
      withHist([{ weight: 90, reps: 5 }], 999),
      withHist([{ weight: 100, reps: 3 }], 999),
      withHist([{ weight: 100, reps: 5 }], 999),
      { ...withHist([], null), liftSetsLeft: 0 },
    ]
    for (const seed of ['a', 'b', '2026-12-11T10:00:00.000Z', '2027-01-02T08:30:00.000Z'])
      for (const v of variants)
        for (const name of [undefined, 'Sam']) {
          let prev = ''
          for (let index = 0; index < 80; index++) {
            const line = restLine({ ...base, ...v, seed, index, name })
            expect(line).not.toBe(prev)
            prev = line
          }
        }
  })
  it('differs between sessions for the same set', () => {
    const lines = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => restLine({ ...base, history: undefined, seed })))
    expect(lines.size).toBeGreaterThan(1)
  })
})

describe('finishLine', () => {
  it('marks the first workout and every tenth, with or without a name', () => {
    expect(finishLine({ seed: 's', index: 9, workoutCount: 1 })).toBe('First workout done. That is the hard part.')
    expect(finishLine({ seed: 's', index: 9, workoutCount: 1, name: 'Sam' })).toContain('Sam')
    expect(finishLine({ seed: 's', index: 9, workoutCount: 20 })).toBe('Workout 20 done.')
  })
  it('otherwise picks a general line, and is stable', () => {
    const l = finishLine({ seed: 's', index: 9, workoutCount: 7 })
    expect(finishLine({ seed: 's', index: 9, workoutCount: 7 })).toBe(l)
    expect(ALL_POOL_LINES).toContain(l)
  })
})

describe('historyFacts', () => {
  const row = (o: Partial<SetRow>): SetRow => ({ sessionId: 's1', setType: 'working', reps: 5, weightKg: 100, displayWeight: 100, loggedUnit: 'kg', completedAt: '2026-12-01T10:00:00.000Z', ...o })
  it('takes the newest session as last time and the best e1RM over all of them', () => {
    const f = historyFacts([{ sets: [row({}), row({ setType: 'warmup', weightKg: 40, displayWeight: 40 })] }, { sets: [row({ sessionId: 's0', reps: 10 })] }], { loadMode: 'external' }, 'kg')
    expect(f.lastSession).toEqual([{ weight: 100, reps: 5 }])
    expect(f.bestE1rm).toBeCloseTo(133.3, 1)
  })
  it('has no e1RM for bodyweight lifts', () => {
    expect(historyFacts([{ sets: [row({})] }], { loadMode: 'bodyweight_plus_extra' }, 'kg').bestE1rm).toBeNull()
  })
})

describe('pool', () => {
  it('keeps every line short, plain and free of hype', () => {
    for (const l of ALL_POOL_LINES) {
      expect(l.replace('{name}', 'Name').length).toBeLessThan(60)
      expect(l).not.toMatch(/!|[\u{1F300}-\u{1FAFF}]/u)
    }
  })

  it('keeps every styled coach line calm and free of exclamation marks, emojis, and banned terms', () => {
    const banned = /!|[\u{1F300}-\u{1FAFF}]|\b(rpe|rir|calories?|weight\s*loss|injury|physio|doctor|medical|body\s*fat)\b/iu
    for (const l of ALL_STYLED_LINES) {
      expect(l).not.toMatch(banned)
      expect(l.replace('{name}', 'Name').length).toBeLessThan(90)
    }
  })
})

describe('styled coach voice in restLine and finishLine', () => {
  const sexes: readonly CoachSex[] = ['male', 'female']
  const styles: readonly CoachStyle[] = ['explain', 'encouraging', 'straight']

  it('adapts heavier-than-last-time delivery across Theo/Tess and all three styles', () => {
    const heavier = withHist([{ weight: 90, reps: 8 }], 999)
    const seen = new Set<string>()
    for (const coachSex of sexes) {
      for (const style of styles) {
        const line = restLine({ ...heavier, index: 1, coachSex, style })
        expect(line).toMatch(/Heavier|More weight|heavier/)
        seen.add(line)
      }
    }
    expect(seen.size).toBe(6)
  })

  it('keeps priority order (PR > heavier > reps > lastSet > half) with styled persona enabled', () => {
    has(restLine({ ...withHist([{ weight: 90, reps: 5 }], 110), liftSetsLeft: 0, coachSex: 'female', style: 'explain' }), /best|strongest/)
    has(restLine({ ...withHist([{ weight: 100, reps: 4 }], 999), coachSex: 'male', style: 'straight' }), /reps/)
    has(restLine({ ...withHist([{ weight: 100, reps: 5 }], 999), liftSetsLeft: 0, coachSex: 'male', style: 'encouraging' }), /Last set|Final set/)
    has(restLine({ ...withHist([{ weight: 100, reps: 5 }], 999), doneTotal: 6, coachSex: 'female', style: 'straight' }), /Halfway|half done|Half done/)
  })

  it('never repeats styled rest lines back-to-back across consecutive sets', () => {
    for (const coachSex of sexes) {
      for (const style of styles) {
        let prev = ''
        for (let index = 0; index < 30; index++) {
          const line = restLine({ ...withHist([{ weight: 90, reps: 5 }], 999), seed: 'style-seed', index, name: 'Sam', coachSex, style })
          expect(line).not.toBe(prev)
          prev = line
        }
      }
    }
  })

  it('adapts finishLine for non-milestone sessions while preserving first-workout and tenth-workout lines', () => {
    expect(finishLine({ seed: 's', index: 4, workoutCount: 1, coachSex: 'male', style: 'straight' })).toBe(
      'First workout done. That is the hard part.',
    )
    expect(finishLine({ seed: 's', index: 4, workoutCount: 10, name: 'Sam', coachSex: 'female', style: 'explain' })).toBe(
      'Workout 10 done, Sam.',
    )
    const explainLine = finishLine({ seed: 's', index: 4, workoutCount: 7, coachSex: 'female', style: 'explain' })
    const straightLine = finishLine({ seed: 's', index: 4, workoutCount: 7, coachSex: 'male', style: 'straight' })
    expect(explainLine).not.toBe(straightLine)
    expect(explainLine).toMatch(/sleep|Rest/)
    expect(straightLine).toMatch(/Done|Session/)
  })
})
