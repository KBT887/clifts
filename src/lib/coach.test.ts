import { describe, expect, it } from 'vitest'
import { APPAREL_PARTNER, FEMALE_COACH_KITS, getCoachKit, MALE_COACH_KITS } from '../data/coachKits'
import {
  COACH_NAMES,
  coachArtUrl,
  coachIntroLine,
  coachAssetFor,
  FEMALE_KIT_COUNT,
  MALE_KIT_COUNT,
  pickCoachForDate,
  pickKitNumberForDate,
  weekCoachSchedule,
} from './coach'

const day = (offset: number) => new Date(2026, 11, 11 + offset)

describe('coach daily rotation', () => {
  it('cycles every male kit once before repeating', () => {
    const kits = Array.from({ length: MALE_KIT_COUNT }, (_, i) => pickKitNumberForDate('male', 'male', day(i)))
    expect(new Set(kits).size).toBe(MALE_KIT_COUNT)
    expect(pickKitNumberForDate('male', 'male', day(MALE_KIT_COUNT))).toBe(kits[0])
  })

  it('cycles every female kit once before repeating', () => {
    const kits = Array.from({ length: FEMALE_KIT_COUNT }, (_, i) => pickKitNumberForDate('female', 'female', day(i)))
    expect(new Set(kits).size).toBe(FEMALE_KIT_COUNT)
    expect(pickKitNumberForDate('female', 'female', day(FEMALE_KIT_COUNT))).toBe(kits[0])
  })

  it('alternates coaches day by day under Both without skipping any kit in either wardrobe', () => {
    const sexes = Array.from({ length: 16 }, (_, i) => pickCoachForDate('both', day(i)))
    for (let i = 1; i < sexes.length; i++) {
      expect(sexes[i]).not.toBe(sexes[i - 1])
    }

    const maleKits = Array.from({ length: 16 }, (_, i) => day(i))
      .filter((d) => pickCoachForDate('both', d) === 'male')
      .map((d) => pickKitNumberForDate('male', 'both', d))
    expect(new Set(maleKits).size).toBe(MALE_KIT_COUNT)

    const femaleKits = Array.from({ length: 12 }, (_, i) => day(i))
      .filter((d) => pickCoachForDate('both', d) === 'female')
      .map((d) => pickKitNumberForDate('female', 'both', d))
    expect(new Set(femaleKits).size).toBe(FEMALE_KIT_COUNT)
  })

  it('resolves pose asset IDs and automatically activates WebP URLs when present in build manifest', () => {
    const fallback = coachAssetFor('male', 'pr', day(0), [])
    expect(fallback.assetId).toBe('m-pr')
    expect(fallback.artUrl).toBeNull()

    const live = coachAssetFor('male', 'pr', day(0), ['m-pr', 'm-kit1'])
    expect(live.artUrl).toBe('/coach/m-pr.webp')
    expect(coachArtUrl('f-rest', ['m-pr'])).toBeNull()
  })

  it('builds a 7-day Monday-to-Sunday strip with exactly one today flag', () => {
    const strip = weekCoachSchedule('both', new Date(2026, 11, 11), []) // Fri Dec 11, 2026
    expect(strip.map((d) => d.label)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(strip.filter((d) => d.isToday).map((d) => d.label)).toEqual(['Fri'])
  })
})

describe('coach wardrobe data hygiene', () => {
  it('covers all 8 male and 6 female kits with clean Gym Buddies links and zero tracking or uncleared names', () => {
    expect(MALE_COACH_KITS).toHaveLength(MALE_KIT_COUNT)
    expect(FEMALE_COACH_KITS).toHaveLength(FEMALE_KIT_COUNT)
    expect(APPAREL_PARTNER.brand).toBe('Gym Buddies Athleisure')

    for (const kit of [...MALE_COACH_KITS, ...FEMALE_COACH_KITS]) {
      expect(kit.name).not.toMatch(/kobe/i)
      expect(kit.items.length).toBeGreaterThan(0)
      for (const item of kit.items) {
        expect(item.title).not.toMatch(/kobe/i)
        expect(item.url).toMatch(/^https:\/\/gymbuddies\.online\//)
        expect(item.url).not.toMatch(/[?&]|utm_/i)
      }
      expect(getCoachKit(kit.sex, kit.kitNumber).id).toBe(kit.id)
    }
  })
})

describe('coach names and intro', () => {
  it('names the coaches', () => {
    expect(COACH_NAMES).toEqual({ male: 'Theo', female: 'Tess' })
  })

  it('introduces one or both coaches, with or without a name', () => {
    expect(coachIntroLine('both', '')).toBe("I'm Theo, this is Tess. We take turns coaching you.")
    expect(coachIntroLine('male', '')).toBe("I'm Theo. I'll be coaching you.")
    expect(coachIntroLine('female', '')).toBe("I'm Tess. I'll be coaching you.")
    expect(coachIntroLine('both', 'Kelvin')).toBe("Good to meet you, Kelvin. I'm Theo, this is Tess. We take turns coaching you.")
    expect(coachIntroLine('female', 'Kelvin')).toBe("Good to meet you, Kelvin. I'm Tess. I'll be coaching you.")
  })
})
