import { describe, expect, it } from 'vitest'
import type { SetRow } from './analytics'
import {
  armsFromLog,
  composeNudge,
  decideNudge,
  ideas,
  ignoresInARow,
  isMilestone,
  learnedTopic,
  NUDGE_CONTRACT,
  nudgesInLastDays,
  progressGain,
  rulesLine,
  settleLog,
  topicScores,
  type NudgeFacts,
  type NudgeRecord,
  type NudgeInput,
} from './nudges'
import type { RetentionSignals } from './momentum'

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h, 0, 0)
const now = at(2026, 1, 15)
const iso = (daysAgo: number, h = 9) => at(2026, 1, 15 - daysAgo, h).toISOString()

const signals = (over: Partial<RetentionSignals> = {}): RetentionSignals => ({
  gapDays: 3,
  tenureDays: 30,
  sessionsLast28: 4,
  weeklyTarget: 3,
  thisWeek: 1,
  streakWeeks: 2,
  plannedToday: true,
  activeSession: false,
  ignoresInARow: 0,
  nudgesLast7: 0,
  workoutsTotal: 8,
  ...over,
})

const facts = (over: Partial<NudgeFacts> = {}): NudgeFacts => ({
  routineName: 'Upper A',
  liftCount: 4,
  minutes: 40,
  weeklyTarget: 3,
  thisWeek: 1,
  streakWeeks: 2,
  workoutCount: 8,
  gapDays: 3,
  pr: null,
  ...over,
})

const record = (over: Partial<NudgeRecord> = {}): NudgeRecord => ({
  id: 'nudge-x',
  topic: 'streak',
  shownAt: iso(3),
  action: 'ignored',
  ...over,
})

const decide = (over: Partial<NudgeInput> = {}) =>
  decideNudge({
    now,
    signals: signals(),
    facts: facts(),
    pref: 'balanced',
    log: [],
    quietUntil: null,
    lastWorkoutAt: iso(3),
    name: '',
    ...over,
  })

describe('settleLog', () => {
  it('closes an old note as worked when a workout followed it', () => {
    const shown = at(2026, 1, 13, 9).toISOString()
    const out = settleLog([record({ shownAt: shown, action: 'shown' })], [at(2026, 1, 13, 18).toISOString()], now)
    expect(out.changed).toBe(true)
    expect(out.log[0].action).toBe('worked')
  })

  it('closes it as ignored when nothing came of it', () => {
    const out = settleLog([record({ shownAt: at(2026, 1, 12, 9).toISOString(), action: 'shown' })], [], now)
    expect(out.log[0].action).toBe('ignored')
  })

  it('leaves today alone until the window passes', () => {
    const out = settleLog([record({ shownAt: at(2026, 1, 15, 9).toISOString(), action: 'shown' })], [], now)
    expect(out.changed).toBe(false)
    expect(out.log[0].action).toBe('shown')
  })
})

describe('log reading', () => {
  it('counts only a trailing run of unanswered notes', () => {
    expect(ignoresInARow([record({ action: 'ignored' }), record({ action: 'dismissed' })])).toBe(2)
    expect(ignoresInARow([record({ action: 'ignored' }), record({ action: 'opened' })])).toBe(0)
    expect(ignoresInARow([record({ action: 'ignored' }), record({ action: 'worked' })])).toBe(0)
  })

  it('counts notes inside the last seven days only', () => {
    const log = [record({ shownAt: iso(8) }), record({ shownAt: iso(2) }), record({ shownAt: iso(0) })]
    expect(nudgesInLastDays(log, 7, now)).toHaveLength(2)
  })

  it('derives shows and wins per topic', () => {
    const arms = armsFromLog([
      record({ topic: 'plan', action: 'opened' }),
      record({ topic: 'plan', action: 'ignored' }),
      record({ topic: 'streak', action: 'shown' }),
    ])
    expect(arms.plan).toEqual({ shows: 2, wins: 1 })
    expect(arms.streak).toEqual({ shows: 0, wins: 0 }) // still open, so it has not taught anything yet
  })

  it('keeps untried topics in the running and lets a loved topic overtake them', () => {
    const cold = topicScores([])
    expect(Object.keys(cold).sort()).toEqual(['comeback', 'milestone', 'plan', 'progress', 'streak'])
    expect(cold.plan).toBe(0.5) // nothing learned yet, so every topic starts level

    const warm = topicScores(Array.from({ length: 4 }, () => record({ topic: 'plan', action: 'ignored' })))
    expect(warm.comeback).toBeGreaterThan(warm.plan) // an untried topic is worth testing

    const learned = topicScores([
      ...Array.from({ length: 5 }, () => record({ topic: 'plan', action: 'ignored' })),
      ...Array.from({ length: 5 }, () => record({ topic: 'streak', action: 'opened' })),
    ])
    expect(learned.streak).toBeGreaterThan(learned.plan)
  })

  it('names the topic that works, only once it has had a fair chance', () => {
    expect(learnedTopic([record({ topic: 'plan', action: 'opened' })])).toBeNull()
    expect(learnedTopic([
      record({ topic: 'plan', action: 'opened' }),
      record({ topic: 'plan', action: 'opened' }),
      record({ topic: 'streak', action: 'ignored' }),
      record({ topic: 'streak', action: 'ignored' }),
    ])).toBe('plan')
  })
})

describe('ideas', () => {
  it('offers nothing that is not true today', () => {
    expect(ideas(facts({ routineName: null, thisWeek: 3 }), signals({ plannedToday: false, streakWeeks: 0, gapDays: 2 }))).toEqual([])
  })

  it('adds the reasons that do apply', () => {
    const found = ideas(facts({ pr: { lift: 'Bench Press', gain: 5, unit: 'lb' } }), signals())
    expect(found.map((i) => i.topic).sort()).toEqual(['plan', 'progress', 'streak'])
  })

  it('keeps milestones for round numbers only', () => {
    expect(isMilestone(10, 'workouts')).toBe(true)
    expect(isMilestone(11, 'workouts')).toBe(false)
    expect(isMilestone(4, 'weeks')).toBe(true)
  })

  it('offers a milestone on the tenth workout', () => {
    const found = ideas(facts({ workoutCount: 9 }), signals({ plannedToday: false, gapDays: 1 }))
    expect(found.map((i) => i.topic)).toEqual(['plan', 'milestone'])
  })
})

describe('decideNudge', () => {
  it('leaves one calm note when a session is planned and the week is short', () => {
    const out = decide()
    expect(out.quiet).toBeNull()
    expect(out.nudge?.topic).toBe('streak')
  })

  it('stays quiet for every reason in the promise', () => {
    expect(decide({ pref: 'off' }).quiet).toBe('off')
    expect(decide({ signals: signals({ activeSession: true }) }).quiet).toBe('in-progress')
    expect(decide({ lastWorkoutAt: at(2026, 1, 15, 8).toISOString() }).quiet).toBe('already-trained')
    expect(decide({ log: [record({ shownAt: at(2026, 1, 15, 8).toISOString(), action: 'shown' })] }).quiet).toBe('one-a-day')
    expect(decide({ quietUntil: at(2026, 1, 20).toISOString() }).quiet).toBe('pause')
    expect(decide({ now: at(2026, 1, 15, 22) }).quiet).toBe('quiet-hours')
    expect(decide({ now: at(2026, 1, 15, 6) }).quiet).toBe('quiet-hours')
  })

  it('counts the week and stops at the cap', () => {
    const twoThisWeek = [record({ shownAt: iso(2), action: 'opened' }), record({ shownAt: iso(4), action: 'opened' })]
    expect(decide({ log: twoThisWeek }).quiet).toBe('weekly-cap')
    expect(decide({ log: twoThisWeek.slice(0, 1), pref: 'quiet' }).quiet).toBe('weekly-cap')
    expect(decide({ log: twoThisWeek, pref: 'quiet' }).quiet).toBe('weekly-cap')
  })

  it('speaks at 7am, not before', () => {
    expect(decide({ now: at(2026, 1, 15, 7) }).nudge).not.toBeNull()
  })

  it('says nothing to someone already in a strong rhythm', () => {
    const strong = signals({ gapDays: 1, sessionsLast28: 12, streakWeeks: 8, tenureDays: 90, plannedToday: true })
    expect(decide({ signals: strong }).quiet).toBe('strong')
  })

  it('still marks a round number for that same person', () => {
    const strong = signals({ gapDays: 1, sessionsLast28: 12, streakWeeks: 8, tenureDays: 90, plannedToday: false })
    const out = decide({ signals: strong, facts: facts({ routineName: null, workoutCount: 9 }) })
    expect(out.nudge?.topic).toBe('milestone')
  })

  it('has nothing to say before the first workout and no plan', () => {
    const out = decide({
      signals: signals({ workoutsTotal: 0, gapDays: null, tenureDays: null, sessionsLast28: 0, streakWeeks: 0 }),
      facts: facts({ routineName: null, workoutCount: 0, liftCount: 0, minutes: 0 }),
    })
    expect(out.quiet).toBe('no-history')
  })

  it('stays quiet when no reason applies', () => {
    const out = decide({
      signals: signals({ gapDays: 2, plannedToday: false, streakWeeks: 0 }),
      facts: facts({ routineName: null }),
    })
    expect(out.quiet).toBe('no-reason')
  })

  it('prefers the kind of note this person actually opens', () => {
    const planIgnored = Array.from({ length: 5 }, (_, i) => record({ id: `plan-${i}`, topic: 'plan', shownAt: iso(14 + i), action: 'ignored' }))
    const streakOpened = Array.from({ length: 5 }, (_, i) => record({ id: `streak-${i}`, topic: 'streak', shownAt: iso(20 + i), action: 'opened' }))
    const out = decide({ log: [...planIgnored, ...streakOpened] })
    expect(out.nudge?.topic).toBe('streak')
  })

  it('halves the weekly cap after two notes go unanswered', () => {
    const ignored = [record({ shownAt: iso(9), action: 'ignored' }), record({ shownAt: iso(10), action: 'ignored' })]
    expect(decide({ log: ignored }).nudge).not.toBeNull()
    expect(decide({ log: [...ignored, record({ shownAt: iso(11), action: 'ignored' })] }).quiet).toBeNull() // three ignores pause at the next step
  })

  it('names one note a day and gives it a stable id', () => {
    const out = decide()
    expect(out.nudge?.id).toBe('nudge-2026-01-15-streak')
    expect(out.nudge?.day).toBe('2026-01-15')
  })
})

describe('copy', () => {
  const all = (['plan', 'streak', 'comeback', 'progress', 'milestone'] as const).map((topic) =>
    composeNudge(topic, facts({ pr: { lift: 'Bench Press', gain: 5, unit: 'lb' } }), signals({ gapDays: 6 }), 'Kelvin'),
  )

  it('never shouts', () => {
    for (const n of all) expect(`${n.title}${n.body}${n.notify}`).not.toContain('!')
  })

  it('states the real number in a comeback note', () => {
    const back = all.find((n) => n.topic === 'comeback')!
    expect(back.body).toContain('6 days')
    expect(back.title).toContain('Kelvin')
  })

  it('leaves the time out when it is unknown', () => {
    const plan = composeNudge('plan', facts({ minutes: 0 }), signals())
    expect(plan.body).not.toContain('0 min')
  })

  it('puts the plan name and the lift gain in the words', () => {
    expect(all.find((n) => n.topic === 'plan')!.title).toContain('Upper A')
    expect(all.find((n) => n.topic === 'progress')!.title).toContain('+5 lb')
  })

  it('prints the promise with the same numbers the decision uses', () => {
    const line = rulesLine()
    expect(line).toContain(String(NUDGE_CONTRACT.weeklyCap.balanced))
    expect(line).toContain(`${NUDGE_CONTRACT.quietEndHour}:00`)
    expect(line).toContain(String(NUDGE_CONTRACT.pauseDays))
  })
})

describe('progressGain', () => {
  const set = (daysAgo: number, weight: number, over: Partial<SetRow & { exerciseId: string }> = {}): SetRow & { exerciseId: string } => ({
    sessionId: `s-${daysAgo}`,
    exerciseId: 'bench',
    setType: 'working',
    reps: 5,
    weightKg: weight / 2.20462,
    displayWeight: weight,
    loggedUnit: 'lb',
    completedAt: at(2026, 1, 15 - daysAgo).toISOString(),
    ...over,
  })
  const lifts = new Map([
    ['bench', { name: 'Bench Press', loadMode: 'external' as const }],
    ['pushup', { name: 'Push-up', loadMode: 'bodyweight_plus_extra' as const }],
  ])

  it('reports a real rise against the weeks before', () => {
    const pr = progressGain([set(30, 100), set(7, 110)], lifts, 'lb', now)
    expect(pr?.lift).toBe('Bench Press')
    expect(pr?.gain).toBeGreaterThan(0)
    expect(pr?.unit).toBe('lb')
  })

  it('says nothing when the numbers only held still or fell', () => {
    expect(progressGain([set(30, 100), set(7, 100)], lifts, 'lb', now)).toBeNull()
    expect(progressGain([set(30, 110), set(7, 100)], lifts, 'lb', now)).toBeNull()
  })

  it('needs a comparison window, not a single spike', () => {
    expect(progressGain([set(7, 200)], lifts, 'lb', now)).toBeNull()
  })

  it('leaves bodyweight lifts out', () => {
    expect(progressGain([set(30, 100, { exerciseId: 'pushup' }), set(7, 120, { exerciseId: 'pushup' })], lifts, 'lb', now)).toBeNull()
  })

  it('ignores warm-ups and very old sessions', () => {
    expect(progressGain([set(30, 50), set(60, 200), set(7, 60, { setType: 'warmup' })], lifts, 'lb', now)).toBeNull()
  })
})
