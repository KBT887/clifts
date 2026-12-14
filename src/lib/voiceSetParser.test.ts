import { describe, expect, it } from 'vitest'
import { normalizeSpokenNumbers, parseVoiceSet, type VoiceParseContext } from './voiceSetParser'

const LB_CTX: VoiceParseContext = {
  unit: 'lb',
  currentWeight: 185,
  currentReps: 8,
  timed: false,
  loadMode: 'external',
}

const KG_CTX: VoiceParseContext = {
  unit: 'kg',
  currentWeight: 80,
  currentReps: 8,
  timed: false,
  loadMode: 'external',
}

const TIMED_CTX: VoiceParseContext = {
  unit: 'lb',
  currentWeight: 0,
  currentReps: 45,
  timed: true,
  loadMode: 'bodyweight_plus_extra',
}

describe('normalizeSpokenNumbers', () => {
  it('converts gym shorthand hundreds, tens, decimals, and fractions cleanly', () => {
    expect(normalizeSpokenNumbers('one eighty five for eight')).toBe('185 for 8')
    expect(normalizeSpokenNumbers('two twenty five times five')).toBe('225 times 5')
    expect(normalizeSpokenNumbers('three fifteen for three')).toBe('315 for 3')
    expect(normalizeSpokenNumbers('four oh five for two')).toBe('405 for 2')
    expect(normalizeSpokenNumbers('two hundred and twenty five for five')).toBe('225 for 5')
    expect(normalizeSpokenNumbers('one thirty seven point five for five')).toBe('137.5 for 5')
    expect(normalizeSpokenNumbers('thirty seven and a half for ten')).toBe('37.5 for 10')
    expect(normalizeSpokenNumbers('185x8')).toBe('185 x 8')
    expect(normalizeSpokenNumbers('-50 for 8')).toBe('-50 for 8')
  })
})

describe('parseVoiceSet — standard & spoken strength phrases', () => {
  it('parses standard numeric weight + reps separators', () => {
    expect(parseVoiceSet('185 for 8', LB_CTX)).toMatchObject({ weight: 185, reps: 8, summary: '185 lb × 8' })
    expect(parseVoiceSet('225 times 5', LB_CTX)).toMatchObject({ weight: 225, reps: 5, summary: '225 lb × 5' })
    expect(parseVoiceSet('135 by 10', LB_CTX)).toMatchObject({ weight: 135, reps: 10 })
    expect(parseVoiceSet('185 x 8', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('185 × 8', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('185x8', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('185, 8', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('185 lb 8 reps', LB_CTX)).toMatchObject({ weight: 185, reps: 8, spokenUnit: 'lb' })
    expect(parseVoiceSet('log 185 for 8 reps', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('did 205 for 6', LB_CTX)).toMatchObject({ weight: 205, reps: 6 })
  })

  it('parses reversed reps-first phrasing', () => {
    expect(parseVoiceSet('8 reps at 185', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('8 at 185 lb', LB_CTX)).toMatchObject({ weight: 185, reps: 8, spokenUnit: 'lb' })
    expect(parseVoiceSet('got 10 reps with 80 kg', KG_CTX)).toMatchObject({ weight: 80, reps: 10, spokenUnit: 'kg' })
    expect(parseVoiceSet('6 @ 225', LB_CTX)).toMatchObject({ weight: 225, reps: 6 })
  })

  it('parses spoken number words and decimals', () => {
    expect(parseVoiceSet('one eighty five for eight', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('two twenty five for five', LB_CTX)).toMatchObject({ weight: 225, reps: 5 })
    expect(parseVoiceSet('one thirty five times ten', LB_CTX)).toMatchObject({ weight: 135, reps: 10 })
    expect(parseVoiceSet('ninety five for twelve', LB_CTX)).toMatchObject({ weight: 95, reps: 12 })
    expect(parseVoiceSet('four oh five for two', LB_CTX)).toMatchObject({ weight: 405, reps: 2 })
    expect(parseVoiceSet('one hundred and ten for twelve', LB_CTX)).toMatchObject({ weight: 110, reps: 12 })
    expect(parseVoiceSet('137.5 for 5', LB_CTX)).toMatchObject({ weight: 137.5, reps: 5 })
    expect(parseVoiceSet('137 point 5 for 5', LB_CTX)).toMatchObject({ weight: 137.5, reps: 5 })
    expect(parseVoiceSet('22 and a half for 12', LB_CTX)).toMatchObject({ weight: 22.5, reps: 12 })
  })

  it('parses explicit units and converts cleanly into the session unit', () => {
    const kgInLb = parseVoiceSet('80 kg for 10', LB_CTX)
    expect(kgInLb).toMatchObject({
      weight: 176.5,
      reps: 10,
      spokenUnit: 'kg',
      convertedFrom: { weight: 80, unit: 'kg' },
    })

    const kgInKg = parseVoiceSet('80 kilos for 10', KG_CTX)
    expect(kgInKg).toMatchObject({ weight: 80, reps: 10, spokenUnit: 'kg' })
    expect(kgInKg?.convertedFrom).toBeUndefined()

    const lbInKg = parseVoiceSet('185 pounds for 8', KG_CTX)
    expect(lbInKg).toMatchObject({
      weight: 84,
      reps: 8,
      spokenUnit: 'lb',
      convertedFrom: { weight: 185, unit: 'lb' },
    })
  })

  it('parses bodyweight, same weight, relative deltas, and reps-only phrasing', () => {
    const bwCtx: VoiceParseContext = { ...LB_CTX, currentWeight: 0, loadMode: 'bodyweight_plus_extra' }
    expect(parseVoiceSet('bodyweight for 12', bwCtx)).toMatchObject({ weight: 0, reps: 12, summary: 'BW × 12' })
    expect(parseVoiceSet('bw for 15', bwCtx)).toMatchObject({ weight: 0, reps: 15 })
    expect(parseVoiceSet('12 reps at bodyweight', bwCtx)).toMatchObject({ weight: 0, reps: 12 })
    expect(parseVoiceSet('bodyweight plus 25 for 8', bwCtx)).toMatchObject({ weight: 25, reps: 8 })

    expect(parseVoiceSet('same weight for 8', LB_CTX)).toMatchObject({ weight: 185, reps: 8 })
    expect(parseVoiceSet('same for 9', LB_CTX)).toMatchObject({ weight: 185, reps: 9 })
    expect(parseVoiceSet('repeat for 7', LB_CTX)).toMatchObject({ weight: 185, reps: 7 })
    expect(parseVoiceSet('10 reps', LB_CTX)).toMatchObject({ weight: 185, reps: 10 })

    expect(parseVoiceSet('add 5 for 6', LB_CTX)).toMatchObject({ weight: 190, reps: 6 })
    expect(parseVoiceSet('plus 10 for 5', LB_CTX)).toMatchObject({ weight: 195, reps: 5 })
    expect(parseVoiceSet('up 2.5 kg for 8', LB_CTX)).toMatchObject({ weight: 190.5, reps: 8 })
    expect(parseVoiceSet('drop 10 for 8', LB_CTX)).toMatchObject({ weight: 175, reps: 8 })
    expect(parseVoiceSet('minus 5 for 10', LB_CTX)).toMatchObject({ weight: 180, reps: 10 })
    expect(parseVoiceSet('drop 500 for 8', LB_CTX)).toMatchObject({ weight: 0, reps: 8 })
  })

  it('parses optional set-type tags without colliding with relative drop weights', () => {
    expect(parseVoiceSet('warmup 135 for 5', LB_CTX)).toMatchObject({
      weight: 135,
      reps: 5,
      setType: 'warmup',
      summary: '135 lb × 5 · Warm-up',
    })
    expect(parseVoiceSet('135 for 5 warm up', LB_CTX)).toMatchObject({ weight: 135, reps: 5, setType: 'warmup' })
    expect(parseVoiceSet('drop set 135 for 10', LB_CTX)).toMatchObject({
      weight: 135,
      reps: 10,
      setType: 'drop',
      summary: '135 lb × 10 · Drop',
    })
    expect(parseVoiceSet('135 for 10 drop', LB_CTX)).toMatchObject({ weight: 135, reps: 10, setType: 'drop' })
    expect(parseVoiceSet('drop 10 for 8', LB_CTX)).toEqual(expect.not.objectContaining({ setType: 'drop' }))
    expect(parseVoiceSet('drop 10 for 8 drop set', LB_CTX)).toMatchObject({ weight: 175, reps: 8, setType: 'drop' })
    expect(parseVoiceSet('185 for 8 to failure', LB_CTX)).toMatchObject({
      weight: 185,
      reps: 8,
      setType: 'failure',
      summary: '185 lb × 8 · Failure',
    })
  })

  it('parses timed lift durations in seconds and minutes', () => {
    expect(parseVoiceSet('45 seconds', TIMED_CTX)).toMatchObject({ weight: 0, reps: 45, summary: '45s' })
    expect(parseVoiceSet('one minute', TIMED_CTX)).toMatchObject({ weight: 0, reps: 60, summary: '60s' })
    expect(parseVoiceSet('1 minute 15', TIMED_CTX)).toMatchObject({ weight: 0, reps: 75 })
    expect(parseVoiceSet('half a minute', TIMED_CTX)).toMatchObject({ weight: 0, reps: 30 })
    expect(parseVoiceSet('1:30', TIMED_CTX)).toMatchObject({ weight: 0, reps: 90 })
    expect(parseVoiceSet('bodyweight for 60 seconds', TIMED_CTX)).toMatchObject({ weight: 0, reps: 60 })
    expect(parseVoiceSet('25 lb for 45 seconds', TIMED_CTX)).toMatchObject({ weight: 25, reps: 45, summary: '25 lb × 45s' })
  })

  it('safely rejects noise, chatter, negative/out-of-range values, and missing context', () => {
    const nullWeightCtx: VoiceParseContext = { ...LB_CTX, currentWeight: null }
    const badInputs = [
      '',
      '   ',
      'nice set',
      'hey pass me the water bottle',
      '185',
      '8',
      '185 for 0',
      '-50 for 8',
      '1501 for 5',
      '185 for 150',
      'hey can you grab 2 plates for 5 minutes later',
      'a'.repeat(130),
    ]
    for (const phrase of badInputs) {
      expect(parseVoiceSet(phrase, LB_CTX), `should reject "${phrase}"`).toBeNull()
    }
    expect(parseVoiceSet('same weight for 8', nullWeightCtx)).toBeNull()
    expect(parseVoiceSet('add 5 for 6', nullWeightCtx)).toBeNull()
    expect(parseVoiceSet('8 reps', nullWeightCtx)).toBeNull()
    expect(parseVoiceSet('700 seconds', TIMED_CTX)).toBeNull()
  })
})
