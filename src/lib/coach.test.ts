import { describe, expect, it } from 'vitest'
import {
  APPAREL_PARTNER,
  FEMALE_COACH_KITS,
  getCoachKit,
  getCoachKitForAsset,
  kitPrimaryUrl,
  MALE_COACH_KITS,
} from '../data/coachKits'
import { dailyCoachCopy } from '../screens/daily/dailyCoachCopy'
import { coachWelcomeCopy } from '../screens/onboarding/coachWelcomeCopy'
import {
  cleanCoachStyle,
  COACH_DISCLOSURE,
  COACH_NAMES,
  COACH_STYLE_OPTIONS,
  coachArtUrl,
  coachAssetFor,
  coachLiftBriefing,
  coachPreviewLine,
  coachRestDayBriefing,
  coachStyleLabel,
  clearLastCoachGreetingSlot,
  DAILY_COACH_STORAGE_KEY,
  defaultCoachStyleForExperience,
  FEMALE_KIT_COUNT,
  isStandaloneColdLaunch,
  localDateKey,
  localGreetingSlot,
  localTimeOfDay,
  MALE_KIT_COUNT,
  nextCoachStyle,
  pickCoachForDate,
  pickKitNumberForDate,
  readLastCoachGreetingSlot,
  resolveCoachStyle,
  shouldPlayLaunchLogo,
  shouldShowDailyCoachCheckin,
  writeLastCoachGreetingSlot,
  type CoachSex,
  type CoachStyle,
  type TimeOfDay,
} from './coach'
import { coachIntroLine, weekCoachSchedule } from './coachOptions'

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
    expect(APPAREL_PARTNER.domain).toBe('gymbuddies.online')
    expect(APPAREL_PARTNER.url).toBe('https://gymbuddies.online/')

    for (const kit of [...MALE_COACH_KITS, ...FEMALE_COACH_KITS]) {
      expect(kit.name).not.toMatch(/kobe/i)
      expect(kit.items.length).toBeGreaterThan(0)
      for (const item of kit.items) {
        expect(item.title).not.toMatch(/kobe/i)
        expect(item.url).toMatch(/^https:\/\/gymbuddies\.online\//)
        expect(item.url).not.toMatch(/[?&]|utm_/i)
      }
      expect(getCoachKit(kit.sex, kit.kitNumber).id).toBe(kit.id)
      expect(kitPrimaryUrl(kit)).toBe(kit.items[0].url)
    }
  })

  it('maps pose assets to their exact matching Gym Buddies outfit', () => {
    expect(getCoachKitForAsset({ sex: 'male', pose: 'ready', kitNumber: 5 }).id).toBe('m-kit1')
    expect(getCoachKitForAsset({ sex: 'female', pose: 'ready', kitNumber: 5 }).id).toBe('f-kit2')
    expect(getCoachKitForAsset({ sex: 'male', pose: 'pr', kitNumber: 5 }).id).toBe('m-kit2')
    expect(getCoachKitForAsset({ sex: 'female', pose: 'pr', kitNumber: 5 }).id).toBe('f-kit1')
    expect(getCoachKitForAsset({ sex: 'male', pose: 'rest', kitNumber: 5 }).id).toBe('m-kit4')
    expect(getCoachKitForAsset({ sex: 'female', pose: 'rest', kitNumber: 5 }).id).toBe('f-kit3')
    expect(getCoachKitForAsset({ sex: 'male', pose: 'kit', kitNumber: 7 }).id).toBe('m-kit7')
    expect(getCoachKitForAsset({ sex: 'female', pose: 'kit', kitNumber: 4 }).id).toBe('f-kit4')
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

  it('builds full-screen post-personalization coach welcome copy for Theo, Tess, and Both (named and unnamed)', () => {
    const tessNamed = coachWelcomeCopy('female', 'Kelvin', '4-day Upper / Lower', 'Commercial Gym')
    expect(tessNamed).toEqual({
      badge: 'Your coach',
      speaker: 'Tess',
      greetingTop: 'Hi Kelvin,',
      greetingBottom: "welcome to C' Lifts.",
      leadPrefix: "I'm Tess.",
      leadBody: "I'll be your coach throughout your journey. Your 4-day Upper / Lower plan is matched to Commercial Gym.",
      disclosure: 'Tess is an invented coach with scripted tips.',
    })

    const theoUnnamed = coachWelcomeCopy('male', '', '3-day Full Body', 'Home Gym')
    expect(theoUnnamed.greetingTop).toBe('Welcome to')
    expect(theoUnnamed.greetingBottom).toBe("C' Lifts.")
    expect(theoUnnamed.leadPrefix).toBe("I'm Theo.")
    expect(theoUnnamed.disclosure).toBe('Theo is an invented coach with scripted tips.')

    const bothNamed = coachWelcomeCopy('both', 'Sam', '4-day Upper / Lower', 'Commercial Gym')
    expect(bothNamed.badge).toBe('Your coaches')
    expect(bothNamed.speaker).toBe('Theo & Tess')
    expect(bothNamed.leadPrefix).toBe("We're Theo and Tess.")
    expect(bothNamed.leadBody).toContain('take turns coaching you throughout your journey')
    expect(bothNamed.disclosure).toBe('Theo and Tess are invented coaches with scripted tips.')

    for (const c of [tessNamed, theoUnnamed, bothNamed]) {
      for (const field of Object.values(c)) {
        expect(field).not.toMatch(BANNED_RE)
      }
    }
  })
})

const BANNED_RE = /!|[\u{1F300}-\u{1FAFF}]|\b(rpe|rir|calories?|weight\s*loss|burn\s*fat|injury|physio|doctor|medical|huberman|nippard|israetel|body\s*fat|shredded|crush\s*it|beast\s*mode)\b/iu
const SEXES: readonly CoachSex[] = ['male', 'female']
const STYLES: readonly CoachStyle[] = ['explain', 'encouraging', 'straight']

describe('coaching style & voice system', () => {
  it('exposes the three ordered coaching style options and labels', () => {
    expect(COACH_STYLE_OPTIONS).toEqual([
      ['explain', 'Explain why'],
      ['encouraging', 'Encouraging'],
      ['straight', 'Straight'],
    ])
    expect(coachStyleLabel('explain')).toBe('Explain why')
    expect(coachStyleLabel('encouraging')).toBe('Encouraging')
    expect(coachStyleLabel('straight')).toBe('Straight')
    expect(nextCoachStyle('explain')).toBe('encouraging')
    expect(nextCoachStyle('encouraging')).toBe('straight')
    expect(nextCoachStyle('straight')).toBe('explain')
  })

  it('sanitizes coachStyle values strictly', () => {
    expect(cleanCoachStyle('explain')).toBe('explain')
    expect(cleanCoachStyle('encouraging')).toBe('encouraging')
    expect(cleanCoachStyle('straight')).toBe('straight')
    expect(cleanCoachStyle('hype')).toBeUndefined()
    expect(cleanCoachStyle('')).toBeUndefined()
    expect(cleanCoachStyle(null)).toBeUndefined()
    expect(cleanCoachStyle(42)).toBeUndefined()
  })

  it('derives default coaching style from onboarding experience', () => {
    expect(defaultCoachStyleForExperience('new')).toBe('explain')
    expect(defaultCoachStyleForExperience('beginner')).toBe('explain')
    expect(defaultCoachStyleForExperience(undefined)).toBe('explain')
    expect(defaultCoachStyleForExperience(null)).toBe('explain')
    expect(defaultCoachStyleForExperience('some')).toBe('encouraging')
    expect(defaultCoachStyleForExperience('experienced')).toBe('straight')
  })

  it('resolves explicit coachStyle over onboarding profile fallback', () => {
    expect(resolveCoachStyle(undefined)).toBe('explain')
    expect(resolveCoachStyle({ coachStyle: 'straight', onboardingProfile: { daysPerWeek: 3, focus: 'balanced', equipment: [], tuning: { beginner: true } } })).toBe('straight')
    expect(resolveCoachStyle({ coachStyle: undefined, onboardingProfile: { daysPerWeek: 3, focus: 'balanced', equipment: [], tuning: { beginner: true } } })).toBe('explain')
  })

  it('provides distinct persona-aligned preview lines for Theo across all 3 styles', () => {
    expect(coachPreviewLine('male', 'straight')).toBe('Heavier than last time.')
    expect(coachPreviewLine('male', 'encouraging')).toBe('Heavier than last time. Earned.')
    expect(coachPreviewLine('male', 'explain')).toBe('Heavier than last time. Small jumps keep the bar moving up.')
  })

  it('provides distinct persona-aligned preview lines for Tess across all 3 styles', () => {
    expect(coachPreviewLine('female', 'straight')).toBe('That is heavier than last time.')
    expect(coachPreviewLine('female', 'encouraging')).toBe('That is heavier than last time. You earned that one.')
    expect(coachPreviewLine('female', 'explain')).toBe('That is heavier than last time. Small steps like this are what add up.')
  })

  it('returns null lift briefing when a lift has no cues', () => {
    expect(coachLiftBriefing({ name: 'Custom', cues: null }, 'male', 'straight')).toBeNull()
  })

  it('builds 3 numbered lift briefing beats preserving factual cues across all 6 coach × style pairs', () => {
    const lift = {
      name: 'Barbell bench press',
      cues: {
        setup: 'Eyes under the bar, shoulder blades pinned back.',
        execution: 'Lower to mid-chest, then press over shoulders.',
        mistake: 'Bouncing the bar off the ribs.',
      },
    }
    const leads = new Set<string>()
    for (const sex of SEXES) {
      for (const style of STYLES) {
        const b = coachLiftBriefing(lift, sex, style)
        expect(b).not.toBeNull()
        leads.add(b!.lead)
        expect(b!.lead).toContain('Barbell bench press')
        expect(b!.beats.map((x) => [x.num, x.label])).toEqual([
          ['01', 'Setup'],
          ['02', 'Move'],
          ['03', 'Watch for'],
        ])
        expect(b!.beats.map((x) => x.text)).toEqual([lift.cues.setup, lift.cues.execution, lift.cues.mistake])
      }
    }
    expect(leads.size).toBe(6)
  })

  it('builds calm rest-day briefings naming the next session when scheduled', () => {
    for (const sex of SEXES) {
      for (const style of STYLES) {
        const withNext = coachRestDayBriefing(sex, style, 'Pull Day', 'Monday')
        expect(withNext).toContain('Rest day')
        expect(withNext).toContain('Pull Day')
        expect(withNext).toContain('Monday')
      }
    }
  })

  it('builds calm rest-day briefings when no next session is scheduled', () => {
    for (const sex of SEXES) {
      for (const style of STYLES) {
        const withoutNext = coachRestDayBriefing(sex, style, null, null)
        expect(withoutNext).toContain('Rest day')
        expect(withoutNext).not.toContain('null')
      }
    }
  })

  it('exposes the honest scripted disclosure text', () => {
    expect(COACH_DISCLOSURE).toBe('Theo and Tess are invented coaches with scripted tips.')
  })

  it('keeps every generated coach voice line free of exclamation marks, emojis, hype, and banned words', () => {
    const sampleLift = {
      name: 'Barbell back squat',
      cues: { setup: 'Feet shoulder width.', execution: 'Sit between hips.', mistake: 'Knees caving in.' },
    }
    const lines: string[] = [COACH_DISCLOSURE]
    for (const sex of SEXES) {
      for (const style of STYLES) {
        lines.push(coachPreviewLine(sex, style))
        lines.push(coachLiftBriefing(sampleLift, sex, style)!.lead)
        lines.push(coachRestDayBriefing(sex, style, 'Upper A', 'Thursday'))
        lines.push(coachRestDayBriefing(sex, style))
      }
    }
    for (const line of lines) {
      expect(line).not.toMatch(BANNED_RE)
    }
  })
})

const REINTRO_RE = /welcome to c['’]?\s*lifts|i['’]?m\s+(theo|tess)|good to meet you/i

describe('time-of-day coach check-in gating and copy', () => {
  it('classifies all 24 local hours into morning, afternoon, evening, and night slots and safely reads/writes session storage', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localDateKey(new Date(2026, 11, 14, 8, 0))).toBe('2026-12-14')

    for (let h = 0; h < 24; h++) {
      const expected: TimeOfDay = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night'
      expect(localTimeOfDay(new Date(2026, 11, 14, h, 30))).toBe(expected)
    }
    expect(localGreetingSlot(new Date(2026, 11, 14, 6, 30))).toBe('2026-12-14:morning')
    expect(localGreetingSlot(new Date(2026, 11, 14, 14, 15))).toBe('2026-12-14:afternoon')
    expect(localGreetingSlot(new Date(2026, 11, 14, 19, 45))).toBe('2026-12-14:evening')
    expect(localGreetingSlot(new Date(2026, 11, 14, 23, 10))).toBe('2026-12-14:night')

    const map = new Map<string, string>()
    const memStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v)
      },
    }
    expect(readLastCoachGreetingSlot(memStorage)).toBeNull()
    writeLastCoachGreetingSlot('2026-12-14', memStorage)
    expect(map.has(DAILY_COACH_STORAGE_KEY)).toBe(false)
    writeLastCoachGreetingSlot('2026-12-14:morning', memStorage)
    expect(readLastCoachGreetingSlot(memStorage)).toBe('2026-12-14:morning')

    // Corrupted or throwing storage never crashes.
    map.set(DAILY_COACH_STORAGE_KEY, 'not-a-slot')
    expect(readLastCoachGreetingSlot(memStorage)).toBeNull()
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readLastCoachGreetingSlot(broken)).toBeNull()
    expect(() => writeLastCoachGreetingSlot('2026-12-14:evening', broken)).not.toThrow()
  })

  it('greets on fresh app launch and time-of-day transitions while suppressing same-slot reloads and interruptions', () => {
    const base = {
      currentSlot: '2026-12-15:morning',
      lastGreetingSlot: null as string | null,
      hasPlan: true,
      showCoach: true,
      firstOpen: false,
      activeLoggedCount: 0,
      hasOverlayOrDeepLink: false,
    }

    // Fresh launch (sessionStorage cleared after quitting app) -> greets!
    expect(shouldShowDailyCoachCheckin(base)).toBe(true)
    // Same session + same time-of-day reload -> suppressed!
    expect(shouldShowDailyCoachCheckin({ ...base, lastGreetingSlot: '2026-12-15:morning' })).toBe(false)
    // Same day, new local time-of-day window (morning -> afternoon / evening / night) -> greets!
    expect(shouldShowDailyCoachCheckin({ ...base, currentSlot: '2026-12-15:afternoon', lastGreetingSlot: '2026-12-15:morning' })).toBe(true)
    expect(shouldShowDailyCoachCheckin({ ...base, currentSlot: '2026-12-15:evening', lastGreetingSlot: '2026-12-15:afternoon' })).toBe(true)
    expect(shouldShowDailyCoachCheckin({ ...base, currentSlot: '2026-12-15:night', lastGreetingSlot: '2026-12-15:evening' })).toBe(true)
    // Next calendar day -> greets!
    expect(shouldShowDailyCoachCheckin({ ...base, currentSlot: '2026-12-16:morning', lastGreetingSlot: '2026-12-15:night' })).toBe(true)
    // First open onboarding -> suppressed!
    expect(shouldShowDailyCoachCheckin({ ...base, firstOpen: true })).toBe(false)
    // No saved plan -> suppressed!
    expect(shouldShowDailyCoachCheckin({ ...base, hasPlan: false })).toBe(false)
    // Coach hidden in settings -> suppressed!
    expect(shouldShowDailyCoachCheckin({ ...base, showCoach: false })).toBe(false)
    // Active workout auto-resuming -> suppressed!
    expect(shouldShowDailyCoachCheckin({ ...base, activeLoggedCount: 2 })).toBe(false)
    // Deep link or overlay open -> suppressed!
    expect(shouldShowDailyCoachCheckin({ ...base, hasOverlayOrDeepLink: true })).toBe(false)

    // Launch logo blend plays ONLY on a fresh cold boot (sessionStorage empty after quitting app).
    expect(shouldPlayLaunchLogo(true, null)).toBe(true)
    expect(shouldPlayLaunchLogo(true, '2026-12-15:morning')).toBe(false)
    expect(shouldPlayLaunchLogo(false, null)).toBe(false)
    expect(shouldPlayLaunchLogo(false, '2026-12-15:morning')).toBe(false)

    // Installed standalone PWA cold launches (`navigate` or missing nav entry) reset stale iOS sessionStorage;
    // in-place reloads (`reload`) and browser tabs (`standalone = false`) do not.
    expect(isStandaloneColdLaunch(true, 'navigate')).toBe(true)
    expect(isStandaloneColdLaunch(true, undefined)).toBe(true)
    expect(isStandaloneColdLaunch(true, 'reload')).toBe(false)
    expect(isStandaloneColdLaunch(true, 'back_forward')).toBe(false)
    expect(isStandaloneColdLaunch(false, 'navigate')).toBe(false)

    const map = new Map<string, string>([[DAILY_COACH_STORAGE_KEY, '2026-12-15:morning']])
    clearLastCoachGreetingSlot({ removeItem: (k) => void map.delete(k) })
    expect(map.has(DAILY_COACH_STORAGE_KEY)).toBe(false)
  })

  it('honors coachChoice strictly and rotates to a different outfit on consecutive returning days', () => {
    for (const choice of ['male', 'female'] as const) {
      for (let offset = 0; offset < 10; offset++) {
        const d1 = coachAssetFor(choice, 'kit', day(offset))
        const d2 = coachAssetFor(choice, 'kit', day(offset + 1))
        expect(d1.sex).toBe(choice)
        expect(d2.sex).toBe(choice)
        expect(d1.assetId).not.toBe(d2.assetId)
      }
    }

    // Under Both, consecutive days always alternate coach AND never show the same assetId back-to-back.
    for (let offset = 0; offset < 14; offset++) {
      const d1 = coachAssetFor('both', 'kit', day(offset))
      const d2 = coachAssetFor('both', 'kit', day(offset + 1))
      expect(d1.sex).not.toBe(d2.sex)
      expect(d1.assetId).not.toBe(d2.assetId)
    }
  })

  it('builds natural time-of-day training and rest copy across all 4 periods × coach × style without re-intro or banned words', () => {
    const periods: readonly TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night']
    const expectedTrainTop: Record<TimeOfDay, RegExp> = {
      morning: /^Good morning/,
      afternoon: /^Good afternoon/,
      evening: /^Good evening/,
      night: /^Late session/,
    }
    const expectedRestTop: Record<TimeOfDay, RegExp> = {
      morning: /^Good morning/,
      afternoon: /^Good afternoon/,
      evening: /^Good evening/,
      night: /^Rest up tonight/,
    }

    for (const timeOfDay of periods) {
      for (const sex of SEXES) {
        for (const style of STYLES) {
          for (const firstName of ['Kelvin', '']) {
            for (const dayNumber of [100, 101]) {
              for (const isEasyWeek of [false, true]) {
                const training = dailyCoachCopy({
                  sex,
                  style,
                  firstName,
                  timeOfDay,
                  dayNumber,
                  dayName: 'Tuesday',
                  routineName: 'Upper B',
                  liftCount: 5,
                  totalSets: 16,
                  isEasyWeek,
                })
                expect(training.speaker).toBe(COACH_NAMES[sex])
                expect(training.greetingTop).toMatch(expectedTrainTop[timeOfDay])
                expect(training.primaryCta).toBe('Start workout')
                expect(training.secondaryCta).toBe("See today's workout")
                expect(training.lead).toContain('Upper B')
                expect(training.lead).toContain('5 lifts')
                if (isEasyWeek) expect(training.badge).toMatch(/^Easy week · /)
                if (firstName) expect(`${training.greetingTop} ${training.greetingBottom}`).toContain(firstName)
                for (const field of Object.values(training)) {
                  if (typeof field !== 'string') continue
                  expect(field).not.toMatch(BANNED_RE)
                  expect(field).not.toMatch(REINTRO_RE)
                }
              }

              const rest = dailyCoachCopy({
                sex,
                style,
                firstName,
                timeOfDay,
                dayNumber,
                dayName: 'Wednesday',
                routineName: null,
                nextName: 'Lower B',
                nextDay: 'Thursday',
              })
              expect(rest.badge).toMatch(/^Rest day · /)
              expect(rest.greetingTop).toMatch(expectedRestTop[timeOfDay])
              expect(rest.primaryCta).toBe('Go to Today')
              expect(rest.secondaryCta).toBeNull()
              expect(rest.lead).toContain('Lower B')
              expect(rest.lead).toContain('Thursday')
              if (firstName) expect(rest.greetingTop).toContain(firstName)
              for (const field of Object.values(rest)) {
                if (typeof field !== 'string') continue
                expect(field).not.toMatch(BANNED_RE)
                expect(field).not.toMatch(REINTRO_RE)
              }
            }
          }
        }
      }
    }
  })
})
