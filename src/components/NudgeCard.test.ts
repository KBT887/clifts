import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NudgeCard } from './NudgeCard'
import { composeNudge } from '../lib/nudges'

const nudge = {
  ...composeNudge(
    'comeback',
    { routineName: null, liftCount: 0, minutes: 0, weeklyTarget: 3, thisWeek: 1, streakWeeks: 2, workoutCount: 8, gapDays: 6, pr: null },
    { gapDays: 6, tenureDays: 40, sessionsLast28: 3, weeklyTarget: 3, thisWeek: 1, streakWeeks: 2, plannedToday: false, activeSession: false, ignoresInARow: 0, nudgesLast7: 0, workoutsTotal: 8 },
  ),
  id: 'nudge-2026-01-15-comeback',
  day: '2026-01-15',
}

const html = (onStart = () => {}, onDismiss = () => {}) =>
  renderToStaticMarkup(createElement(NudgeCard, { nudge, onStart, onDismiss }))

describe('NudgeCard', () => {
  it('shows the reason, the fact and the two ways out', () => {
    const out = html()
    expect(out).toContain('Welcome back')
    expect(out).toContain('6 days since the last one')
    expect(out).toContain('Start')
    expect(out).toContain('Not today')
  })

  it('labels the start button so it never competes with the main one by name', () => {
    expect(html()).toContain('aria-label="Start today&#x27;s workout"')
  })

  it('keeps the promise folded away, one tap from view', () => {
    const out = html()
    expect(out).toContain('Why this note?')
    expect(out).toContain('aria-expanded="false"')
    expect(out).not.toContain('At most 2 notes a week')
  })

  it('is a quiet region with a heading, not a dialog', () => {
    const out = html()
    expect(out).toContain('data-testid="nudge-card"')
    expect(out).toContain('aria-labelledby="nudge-title"')
    expect(out).not.toContain('role="dialog"')
  })
})
