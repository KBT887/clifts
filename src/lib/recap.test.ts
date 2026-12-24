import { describe, expect, it } from 'vitest'
import type { Exercise } from '../db/schema'
import { weekFacts, weekRecords, weekSentences, yearFacts, yearSentences, yearsWithWorkouts, type RecapSet, type WeekFacts } from './recap'

const lift = (id: string, primaryMuscles: Exercise['primaryMuscles'], loadMode: Exercise['loadMode'] = 'external', name = id): Exercise => ({
  id, name, aliases: [], equipment: 'barbell', requiredEquipment: [], loadMode, progressionCategory: 'upper_compound',
  primaryMuscles, secondaryMuscles: ['triceps'], defaultRepRange: { min: 5, max: 8 }, defaultRestSeconds: 120, cues: null, isCustom: false,
})
const BENCH = lift('bench', ['chest'], 'external', 'Bench press')
const ROW = lift('row', ['upper_back'], 'external', 'Row')
const LIFTS = [BENCH, ROW]
const set = (at: Date, o: Partial<RecapSet> = {}): RecapSet => ({
  sessionId: `s${at.toDateString()}`, exerciseId: 'bench', setType: 'working', reps: 5, weightKg: 100, displayWeight: 100, loggedUnit: 'kg', completedAt: at.toISOString(), ...o,
})
// Wednesday 11 Dec 2024. This week began Monday 9 Dec 00:00 local; last week Monday 2 Dec.
const MONDAY = new Date(2024, 11, 9)
const LAST_MONDAY = new Date(2024, 11, 2)
const d = (day: number, h = 12) => new Date(2024, 11, day, h)

const facts = (o: Partial<WeekFacts> = {}): WeekFacts => ({ workouts: 3, planned: 4, sets: 52, before: { workouts: 3, sets: 44 }, topMuscle: 'chest', records: ['Bench press', 'Leg press'], ...o })

describe('weekSentences', () => {
  it('reads as the plain example with a plan', () => {
    expect(weekSentences(facts())).toBe('3 of 4 planned workouts done. 52 working sets, 8 more than last week. Chest got the most work. 2 records: Bench press, Leg press.')
  })
  it('drops "of" with no plan and uses singular forms', () => {
    expect(weekSentences(facts({ planned: 0, workouts: 1, sets: 1, before: null, topMuscle: null, records: ['Row'] }))).toBe('1 workout. 1 working set. 1 record: Row.')
  })
  it('does not say "5 of 3" when the plan is exceeded', () => {
    expect(weekSentences(facts({ workouts: 5, planned: 3, before: null }))).toContain('5 workouts. 52 working sets.')
  })
  it('says fewer and the same', () => {
    expect(weekSentences(facts({ before: { workouts: 4, sets: 57 } }))).toContain('5 fewer than last week')
    expect(weekSentences(facts({ before: { workouts: 4, sets: 52 } }))).toContain('52 working sets, the same as last week.')
  })
  it('leaves the comparison out when last week has no data', () => {
    expect(weekSentences(facts({ before: null }))).not.toContain('last week')
  })
  it('caps records at three names', () => {
    expect(weekSentences(facts({ records: ['A', 'B', 'C', 'D', 'E'] }))).toContain('5 records: A, B, C and 2 more.')
    expect(weekSentences(facts({ records: ['A', 'B', 'C'] }))).toContain('3 records: A, B, C.')
  })
  it('reads an empty week as one sentence', () => {
    expect(weekSentences(facts({ workouts: 0, sets: 0, topMuscle: null, records: [] }))).toBe('No workouts yet this week.')
    expect(weekSentences(facts({ workouts: 0, sets: 0 }), 'last')).toBe('No workouts last week.')
  })
  it('compares last week with the week before it', () => {
    expect(weekSentences(facts(), 'last')).toContain('8 more than the week before')
  })
})

describe('weekFacts', () => {
  const dates = [d(9).toISOString(), d(10).toISOString(), d(4).toISOString()]
  const sets = [set(d(9)), set(d(9), { setType: 'warmup' }), set(d(10)), set(d(10), { exerciseId: 'row' }), set(d(4)), set(d(10), { exerciseId: 'gone' })]
  const f = weekFacts({ dates, sets, lifts: LIFTS, planned: 3, monday: MONDAY, records: [] })
  it('counts workouts and working sets in the local week, warm-ups and unknown lifts out', () => {
    expect(f.workouts).toBe(2)
    expect(f.sets).toBe(3)
    expect(f.before).toEqual({ workouts: 1, sets: 1 })
  })
  it('names the muscle with the most primary sets', () => {
    expect(f.topMuscle).toBe('chest')
  })
  it('does not credit secondary muscles', () => {
    const triceps = weekFacts({ dates, sets: [set(d(9), { exerciseId: 'row' })], lifts: LIFTS, planned: 0, monday: MONDAY, records: [] })
    expect(triceps.topMuscle).toBe('upper_back')
  })
  it('puts a set at local Sunday 23:59 in last week and Monday 00:00 in this one', () => {
    const edge = weekFacts({ dates: [new Date(2024, 11, 8, 23, 59).toISOString(), new Date(2024, 11, 9, 0, 0).toISOString()], sets: [], lifts: LIFTS, planned: 0, monday: MONDAY, records: [] })
    expect(edge.workouts).toBe(1)
    expect(edge.before?.workouts).toBe(1)
  })
  it('has no comparison when last week is empty and no muscle when the week is empty', () => {
    const empty = weekFacts({ dates: [], sets: [], lifts: LIFTS, planned: 0, monday: MONDAY, records: [] })
    expect(empty).toMatchObject({ workouts: 0, sets: 0, before: null, topMuscle: null })
    expect(weekFacts({ dates, sets, lifts: LIFTS, planned: 3, monday: LAST_MONDAY, records: [] }).before).toBeNull()
  })
})

describe('weekRecords', () => {
  const earlier = set(d(3), { reps: 5, weightKg: 100, displayWeight: 100 })
  it('lists a lift whose best beat every earlier workout', () => {
    expect(weekRecords([earlier, set(d(10), { weightKg: 110, displayWeight: 110 })], LIFTS, 'kg', MONDAY)).toEqual(['Bench press'])
  })
  it('skips a tie, a first-ever lift and a lift not trained this week', () => {
    expect(weekRecords([earlier, set(d(10))], LIFTS, 'kg', MONDAY)).toEqual([])
    expect(weekRecords([set(d(10), { exerciseId: 'row' })], LIFTS, 'kg', MONDAY)).toEqual([])
    expect(weekRecords([earlier], LIFTS, 'kg', MONDAY)).toEqual([])
  })
  it('judges last week against what came before it, ignoring later sessions', () => {
    const later = set(d(10), { weightKg: 140, displayWeight: 140 })
    expect(weekRecords([earlier, set(d(3), { weightKg: 110, displayWeight: 110, sessionId: 'x' }), later], LIFTS, 'kg', LAST_MONDAY)).toEqual([])
    expect(weekRecords([set(new Date(2024, 10, 26, 12), { weightKg: 90, displayWeight: 90 }), set(d(3), { weightKg: 110, displayWeight: 110 }), later], LIFTS, 'kg', LAST_MONDAY)).toEqual(['Bench press'])
  })
})

describe('yearsWithWorkouts', () => {
  it('lists years newest first and uses local time at the boundary', () => {
    expect(yearsWithWorkouts([new Date(2025, 0, 1, 0, 0).toISOString(), new Date(2024, 11, 31, 23, 59).toISOString(), new Date(2025, 5, 1).toISOString()])).toEqual([2025, 2024])
    expect(yearsWithWorkouts([])).toEqual([])
  })
})

describe('yearFacts', () => {
  const day = (m: number, dd: number, h = 12) => new Date(2025, m, dd, h)
  const dates = [day(0, 1, 0), day(0, 2), day(0, 2, 18), day(0, 9), day(0, 16), day(2, 3), new Date(2024, 11, 31, 23, 59), new Date(2026, 0, 1, 0, 0)].map((x) => x.toISOString())
  const sets = [
    set(day(0, 1, 0), { sessionId: 'a' }),
    set(day(0, 9), { sessionId: 'b', weightKg: 110, displayWeight: 110 }),
    set(day(0, 16), { sessionId: 'c', weightKg: 120, displayWeight: 120 }),
    set(day(0, 16), { sessionId: 'c', setType: 'warmup' }),
    set(day(2, 3), { sessionId: 'd', exerciseId: 'row', weightKg: 80, displayWeight: 80 }),
    set(day(2, 3), { sessionId: 'd', exerciseId: 'row', weightKg: 90, displayWeight: 90 }),
    set(new Date(2024, 11, 31, 23, 59), { sessionId: 'old', weightKg: 300, displayWeight: 300 }),
    set(new Date(2026, 0, 1, 0, 0), { sessionId: 'new', weightKg: 300, displayWeight: 300 }),
  ]
  const f = yearFacts({ year: 2025, dates, sets, lifts: LIFTS, unit: 'kg', planned: 0 })

  it('keeps the year boundary at local midnight', () => {
    expect(f.workouts).toBe(6)
    expect(f.workingSets).toBe(5)
  })
  it('counts distinct days and months', () => {
    expect(f.daysTrained).toBe(5)
    expect(f.months).toEqual([5, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(f.busiestMonth).toEqual({ name: 'January', workouts: 5 })
  })
  it('adds weight times reps without warm-ups', () => {
    expect(f.totalWeight).toBe((100 + 110 + 120 + 80 + 90) * 5)
  })
  it('leaves timed external lifts (farmer carry) out of the total weight and biggest gain', () => {
    const carry = { ...lift('carry', ['forearms'], 'external', 'Farmer carry'), trackingMode: 'seconds' as const }
    const carrySets = [
      set(day(0, 9), { sessionId: 'b', exerciseId: 'carry', reps: 60, weightKg: 40, displayWeight: 40 }),
      set(day(0, 16), { sessionId: 'c', exerciseId: 'carry', reps: 90, weightKg: 60, displayWeight: 60 }),
    ]
    const only = yearFacts({ year: 2025, dates, sets: carrySets, lifts: [carry], unit: 'kg', planned: 0 })
    expect(only.totalWeight).toBe(0)
    expect(only.biggestGain).toBeNull()
    expect(only.workingSets).toBe(2)
    const mixed = yearFacts({ year: 2025, dates, sets: [...sets, ...carrySets], lifts: [...LIFTS, carry], unit: 'kg', planned: 0 })
    expect(mixed.totalWeight).toBe(f.totalWeight)
    expect(mixed.biggestGain?.name).toBe('Bench press')
  })
  it('ranks lifts by working sets, then name', () => {
    expect(f.topLifts).toEqual([{ name: 'Bench press', sets: 3 }, { name: 'Row', sets: 2 }])
  })
  it('finds the biggest estimated one-rep max gain and skips lifts with one workout', () => {
    expect(f.biggestGain?.name).toBe('Bench press')
    expect(f.biggestGain?.to).toBeGreaterThan(f.biggestGain?.from ?? 0)
    // Row has a single workout, so it cannot win even with a bigger number.
    expect(yearFacts({ year: 2025, dates, sets: sets.filter((s) => s.exerciseId === 'row'), lifts: LIFTS, unit: 'kg', planned: 0 }).biggestGain).toBeNull()
  })
  it('breaks a tie in gain by name', () => {
    const two = (id: string, at: Date) => [set(at, { exerciseId: id, sessionId: `${id}1` }), set(new Date(+at + 86_400_000 * 3), { exerciseId: id, sessionId: `${id}2`, weightKg: 110, displayWeight: 110 })]
    const tie = yearFacts({ year: 2025, dates, sets: [...two('row', day(5, 1)), ...two('bench', day(5, 1))], lifts: LIFTS, unit: 'kg', planned: 0 })
    expect(tie.biggestGain?.name).toBe('Bench press')
  })
  it('counts the longest run of weeks that met the target', () => {
    // Weeks of 30 Dec 2024, 6 Jan, 13 Jan have in-year workouts (3, 1 and 1); target 1 gives a run of 3, a target of 2 only the first week.
    expect(f.longestWeeks).toBe(3)
    expect(yearFacts({ year: 2025, dates, sets, lifts: LIFTS, unit: 'kg', planned: 2 })).toMatchObject({ longestWeeks: 1, hasPlan: true, streakTarget: 2 })
  })
  it('handles an empty year', () => {
    const empty = yearFacts({ year: 2023, dates, sets, lifts: LIFTS, unit: 'kg', planned: 0 })
    expect(empty).toMatchObject({ workouts: 0, daysTrained: 0, workingSets: 0, totalWeight: 0, longestWeeks: 0, topLifts: [], biggestGain: null, busiestMonth: null })
    expect(yearSentences(empty, 'kg')).toEqual(['You did 0 workouts on 0 days, with 0 working sets.'])
  })
  it('writes plain sentences and formats totals per locale', () => {
    const lines = yearSentences(f, 'kg')
    expect(lines[0]).toBe('You did 6 workouts on 5 days, with 5 working sets.')
    expect(lines).toContain(`You lifted ${(2500).toLocaleString()} kg in total.`)
    expect(lines.at(-1)).toBe('Your busiest month was January, with 5 workouts.')
    expect(yearSentences(f, 'kg', 'de-DE')).toContain(`You lifted ${(2500).toLocaleString('de-DE')} kg in total.`)
  })
})
