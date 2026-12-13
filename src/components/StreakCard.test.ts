import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StreakCard } from './StreakCard'

describe('StreakCard', () => {
  const sample = {
    weeks: 2,
    thisWeek: 2,
    target: 3,
    hasPlan: true,
    doneDays: [1, 3],
    plannedDays: [1, 3, 4],
  }

  it('renders 7 circular day nodes with checkmarks on done days and a pill progress bar', () => {
    const html = renderToStaticMarkup(
      createElement(StreakCard, {
        streak: sample,
        todayIndex: 3,
        note: 'Weeks with 3 workouts or more, as planned.',
        testId: 'progress-streak',
      }),
    )

    expect(html).toContain('Workout streak')
    expect(html).toContain('2 weeks')
    expect(html).toContain('This week: <strong class="font-semibold text-ink">2 of 3</strong>')
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuemax="3"')
    expect(html).toContain('aria-valuenow="2"')
    expect(html).toMatch(/scaleX\(0\.666/)
    expect(html).toContain('bg-progress')
    expect(html).toContain('recessed-well')
    expect(html).not.toContain('bg-sweep')
    expect(html.match(/data-done="true"/g)).toHaveLength(2)
    expect(html.match(/data-done="false"/g)).toHaveLength(5)
    expect(html.match(/<svg /g)).toHaveLength(2)
    expect(html).toContain('Tuesday: completed')
    expect(html).toContain('Thursday: completed')
    expect(html).toContain('Friday: planned')
    expect(html).toContain('Monday: rest day')
  })

  it('animates the newly completed day and pill bar advance only when transitioning forward', () => {
    const html = renderToStaticMarkup(
      createElement(StreakCard, {
        streak: { ...sample, thisWeek: 3, weeks: 3, doneDays: [1, 3, 4] },
        todayIndex: 4,
        highlightDay: 4,
        previousRatio: 2 / 3,
        headingAs: 'h3',
        testId: 'finish-streak',
      }),
    )

    expect(html).toContain('<h3 ')
    expect(html.match(/streak-node-pop/g)).toHaveLength(1)
    expect(html).toContain('streak-bar-advance')
    expect(html).toContain('--streak-from:0.6666')
    expect(html).toContain('--streak-to:1')
    expect(html).toContain('scaleX(1)')
  })

  it('clamps progress bar values when workouts exceed target and uses only the Competition Emerald progress token class', () => {
    const html = renderToStaticMarkup(
      createElement(StreakCard, {
        streak: { weeks: 1, thisWeek: 5, target: 3, hasPlan: true, doneDays: [0, 1, 2, 3, 4], plannedDays: [0, 2, 4] },
        todayIndex: 4,
      }),
    )

    expect(html).toContain('1 week')
    expect(html).toContain('aria-valuenow="3"')
    expect(html).toContain('scaleX(1)')
    expect(html).toContain('bg-progress')
    expect(html).toContain('recessed-well')
    expect(html).not.toContain('bg-sweep')
    // Colour guard: zero plate colours or inline hex accents in the streak card.
    expect(html).not.toMatch(/plate-(red|blue|yellow|green)/i)
    expect(html).not.toMatch(/#[0-9a-f]{3,6}/i)
  })

  it('keeps zero bg-sweep or One sweep gradient tokens anywhere in src/', () => {
    const sources = import.meta.glob<string>(['/src/**/*.{css,ts,tsx}', '!/src/**/*.test.ts'], {
      query: '?raw',
      eager: true,
      import: 'default',
    })
    const offenders = Object.entries(sources)
      .filter(([, text]) => /bg-sweep|--sweep-(bg|ink)|#ff6b63|#fa7a3c|#eaa53a|#a9b84e|#5bb576/i.test(text))
      .map(([path]) => path)
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    expect(offenders).toEqual([])
  })
})
