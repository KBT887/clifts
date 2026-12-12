import { describe, expect, it } from 'vitest'
import researchReport from '../../docs/research/youtube-fitness.md?raw'
import { COACHING_GUIDES, RESEARCH_SOURCES, liftCoachingFor, type LiftCoaching } from './coaching'
import { LIFTS } from './lifts'

const researchedLifts = LIFTS.map((lift) => ({ lift, coaching: liftCoachingFor(lift) })).filter(
  (entry): entry is { lift: (typeof LIFTS)[number]; coaching: LiftCoaching } => entry.coaching !== undefined,
)

const allCoaching = [
  ...researchedLifts.map((entry) => entry.coaching),
  ...COACHING_GUIDES,
]

describe('researched coaching catalog', () => {
  it('adds substantial guidance to major movement patterns without covering custom lifts', () => {
    expect(researchedLifts.length).toBeGreaterThanOrEqual(15)
    expect(liftCoachingFor({ id: 'custom_squat', isCustom: true })).toBeUndefined()
    expect(liftCoachingFor({ id: 'not_a_lift', isCustom: false })).toBeUndefined()
    for (const { lift, coaching } of researchedLifts) {
      expect(lift.isCustom).toBe(false)
      expect(coaching.refine.length).toBeGreaterThan(80)
      expect(coaching.adapt.length).toBeGreaterThan(80)
      expect(coaching.refine.length).toBeLessThanOrEqual(300)
      expect(coaching.adapt.length).toBeLessThanOrEqual(300)
      expect(coaching.sourceIds.length).toBeGreaterThan(0)
    }
  })

  it('keeps goal guides optional, inclusive and free of universal prescriptions', () => {
    expect(COACHING_GUIDES.map((guide) => guide.title)).toContain('If fat loss is your goal')
    expect(COACHING_GUIDES).toHaveLength(4)
    for (const guide of COACHING_GUIDES) {
      expect(guide.body.length).toBeGreaterThan(100)
      expect(guide.body.length).toBeLessThanOrEqual(400)
      expect(guide.sourceIds.length).toBeGreaterThan(0)
    }
    const copy = [
      ...researchedLifts.flatMap(({ coaching }) => [coaching.refine, coaching.adapt]),
      ...COACHING_GUIDES.flatMap((guide) => [guide.title, guide.body]),
    ].join(' ')
    expect(copy).not.toContain('!')
    expect(copy).not.toMatch(/\b(my girls|booty|perfect body|guaranteed|must-do|spot reduction)\b/i)
    expect(copy).not.toMatch(/\b\d+(?:\.\d+)?\s*(?:calories|grams of protein|pounds per week)\b/i)
  })

  it('uses only declared sources and puts every source to work', () => {
    const used = new Set(allCoaching.flatMap((item) => item.sourceIds))
    expect(used.size).toBe(Object.keys(RESEARCH_SOURCES).length)
    for (const item of allCoaching) {
      for (const id of item.sourceIds) expect(RESEARCH_SOURCES[id]).toBeDefined()
    }
  })

  it('keeps every runtime source and source ID in the reviewed Markdown report', () => {
    expect(researchReport).toContain('**Review date:** 2026-12-12')
    expect(researchReport).toContain('## Runtime implementation map')
    for (const [id, source] of Object.entries(RESEARCH_SOURCES)) {
      expect(source.url).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=/)
      expect(researchReport).toContain(`\`${id}\``)
      expect(researchReport).toContain(source.channel)
      expect(researchReport).toContain(source.title)
      expect(researchReport).toContain(source.url)
    }
  })
})
