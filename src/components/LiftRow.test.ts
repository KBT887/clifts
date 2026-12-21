import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TodayKitCredit } from './CoachKitCredit'
import { KbTechCredit } from './KbTechCredit'
import { PlannedLiftRow } from './LiftRow'
import { WeekStrip } from '../screens/today/WeekStrip'

describe('PlannedLiftRow accessibility', () => {
  it('exposes scheme, weight, and last reps to screen readers without nesting a heading inside a button', () => {
    const html = renderToStaticMarkup(
      createElement(PlannedLiftRow, {
        name: 'Barbell bench press',
        scheme: '3 × 6–10',
        equipment: 'barbell',
        primaryMuscles: ['chest'],
        secondaryMuscles: ['triceps'],
        lastReps: 8,
        unit: 'lb',
        starter: { weight: 135, reason: 'Light start from your gym' },
        onSelect: () => {},
      }),
    )

    expect(html).not.toContain('<h3')
    expect(html).toContain('<span class="v32-lift-name">Barbell bench press</span>')
    expect(html).not.toMatch(/<button[^>]*aria-label=/)
    expect(html).toContain('3 × 6–10 reps')
    expect(html).toContain('135 lb')
    expect(html).toContain('Last 8 reps')
    expect(html).toContain('class="sr-only"')
    expect(html).toContain('View target muscles and form cues')
  })
})

describe('TodayKitCredit, KbTechCredit, and WeekStrip', () => {
  it('gives TodayKitCredit a >=44px target and hides the kit name below 390px', () => {
    const html = renderToStaticMarkup(
      createElement(TodayKitCredit, {
        choice: 'male',
        date: new Date(2026, 4, 10),
      }),
    )

    expect(html).toContain('min-h-11')
    expect(html).toContain('hidden min-[390px]:inline')
    expect(html).toContain('gymbuddies.online')
  })

  it('drives KbTechCredit ring colour from the reactive CSS custom property', () => {
    const html = renderToStaticMarkup(createElement(KbTechCredit))
    expect(html).toContain('var(--kb-ring, #22e8ff)')
  })

  it('exposes a spoken week summary in WeekStrip aria-label starting with Open week plan', () => {
    const html = renderToStaticMarkup(
      createElement(WeekStrip, {
        todayIndex: 2,
        trainingDays: new Set([0, 2, 4]),
        doneDays: new Set([0]),
        now: new Date(2026, 4, 13),
        onOpenPlan: () => {},
      }),
    )

    expect(html).toContain('aria-label="Open week plan. Today is Wednesday, training day. 1 of 3 training days done this week."')
  })
})
