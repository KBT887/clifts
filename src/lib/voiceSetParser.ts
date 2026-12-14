// Deterministic, zero-dependency spoken strength-set parser ("185 for 8", "one eighty five for eight",
// "80 kg for 10", "bodyweight for 12", "same weight for 8", "add 5 for 6", "45 seconds").
// Never mutates Dexie; callers always show a 1-tap confirmation chip before logging.

import type { LoadMode, SetType } from '../db/schema'
import { MAX_LOGGABLE_WEIGHT } from './progression'
import { displayWeightIn, makeStoredWeight, type Unit } from './units'

export interface VoiceParseContext {
  unit: Unit
  currentWeight: number | null
  currentReps: number
  timed?: boolean
  loadMode?: LoadMode
}

export interface VoiceSetParseResult {
  weight: number
  reps: number
  setType?: SetType
  spokenUnit?: Unit
  convertedFrom?: { weight: number; unit: Unit }
  transcript: string
  summary: string
}

const MAX_REPS = 100
const MAX_SECONDS = 600
const MAX_TRANSCRIPT_LEN = 120

const ONES: Record<string, number> = {
  zero: 0,
  oh: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
}

const TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
}

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
}

function isDigitWord(w: string): boolean {
  return w in ONES && ONES[w] >= 1 && ONES[w] <= 9
}

function isZeroWord(w: string): boolean {
  return w === 'zero' || w === 'oh'
}

function isNumberWord(w: string): boolean {
  return w in ONES || w in TEENS || w in TENS || w === 'hundred'
}

/** Parses a contiguous span of English number words (including gym 3-digit shorthand like "one eighty five" -> 185). */
function parseNumberWordSpan(words: string[]): number | null {
  if (words.length === 0) return null

  // Standard "X hundred [and] Y"
  const hundredIdx = words.indexOf('hundred')
  if (hundredIdx !== -1) {
    const before = words.slice(0, hundredIdx)
    const after = words.slice(hundredIdx + 1).filter((w) => w !== 'and')
    if (before.length > 1) return null
    const hMult = before.length === 0 ? 1 : isDigitWord(before[0]) ? ONES[before[0]] : null
    if (hMult === null) return null
    if (after.length === 0) return hMult * 100
    const tail = parseUnderHundred(after)
    if (tail === null) return null
    return hMult * 100 + tail
  }

  // Gym 3-digit shorthand: "one eighty five" (185), "three fifteen" (315), "four oh five" (405), "two twenty" (220)
  if (words.length >= 2 && isDigitWord(words[0])) {
    const lead = ONES[words[0]]
    if (words.length === 2 && words[1] in TEENS) return lead * 100 + TEENS[words[1]]
    if (words.length === 2 && words[1] in TENS) return lead * 100 + TENS[words[1]]
    if (words.length === 3 && words[1] in TENS && isDigitWord(words[2])) {
      return lead * 100 + TENS[words[1]] + ONES[words[2]]
    }
    if (words.length === 3 && isZeroWord(words[1]) && isDigitWord(words[2])) {
      return lead * 100 + ONES[words[2]]
    }
  }

  return parseUnderHundred(words)
}

function parseUnderHundred(words: string[]): number | null {
  if (words.length === 1) {
    const w = words[0]
    if (w in ONES) return ONES[w]
    if (w in TEENS) return TEENS[w]
    if (w in TENS) return TENS[w]
    return null
  }
  if (words.length === 2 && words[0] in TENS && isDigitWord(words[1])) {
    return TENS[words[0]] + ONES[words[1]]
  }
  return null
}

/** Converts spoken numbers, fractions ("22 and a half"), and decimals ("137 point 5") into numeric strings. */
export function normalizeSpokenNumbers(raw: string): string {
  // Preserve mm:ss, decimals (137.5), and negative numbers (so negative weights reject safely).
  const text = raw
    .toLowerCase()
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/(\d+)\s*:\s*(\d{2})\b/g, '$1:$2')
    .replace(/(\d)\s*[x×]\s*(\d)/g, '$1 x $2')
    .replace(/[×]/g, ' x ')
    .replace(/(\d)(kg|kgs|lb|lbs|sec|secs|min|mins|s)\b/g, '$1 $2')
    .replace(/([a-z])-([a-z])/g, '$1 $2')
    .replace(/[!?;\u2026]+/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // Tokenize keeping commas as standalone tokens so "185, 8" retains its separator.
  const tokens = text
    .replace(/,/g, ' , ')
    .split(/\s+/)
    .filter(Boolean)

  const out: string[] = []
  let i = 0
  while (i < tokens.length) {
    // Handle "a half" / "half a" for minutes ("half a minute" -> "0.5 minute")
    if (tokens[i] === 'half' && tokens[i + 1] === 'a' && /^min/.test(tokens[i + 2] ?? '')) {
      out.push('0.5')
      i += 2
      continue
    }
    if (tokens[i] === 'a' && /^min/.test(tokens[i + 1] ?? '')) {
      out.push('1')
      i += 1
      continue
    }

    if (isNumberWord(tokens[i])) {
      let j = i
      while (j < tokens.length) {
        const tok = tokens[j]
        if (isNumberWord(tok)) {
          j += 1
          continue
        }
        if (tok === 'and' && j > i && tokens[j - 1] === 'hundred' && j + 1 < tokens.length && isNumberWord(tokens[j + 1])) {
          j += 1
          continue
        }
        break
      }
      const span = tokens.slice(i, j)
      const parsed = parseNumberWordSpan(span)
      if (parsed !== null) {
        out.push(String(parsed))
        i = j
        continue
      }
      // Fall back to trying progressively shorter prefixes if two unrelated number words sat adjacent.
      let matchedPrefix = false
      for (let len = span.length - 1; len >= 1; len -= 1) {
        const sub = parseNumberWordSpan(span.slice(0, len))
        if (sub !== null) {
          out.push(String(sub))
          i += len
          matchedPrefix = true
          break
        }
      }
      if (matchedPrefix) continue
    }

    out.push(tokens[i])
    i += 1
  }

  let joined = out.join(' ')

  // Combine "<num> point <digit>" (e.g., "137 point 5" -> "137.5")
  joined = joined.replace(/\b(\d+)\s+point\s+(\d+)\b/g, '$1.$2')
  // Combine "<num> and a half" / "<num> and a quarter" / "<num> and three quarters"
  joined = joined.replace(/\b(\d+)\s+and\s+a\s+half\b/g, (_, n: string) => String(Number(n) + 0.5))
  joined = joined.replace(/\b(\d+)\s+and\s+a\s+quarter\b/g, (_, n: string) => String(Number(n) + 0.25))
  joined = joined.replace(/\b(\d+)\s+and\s+3\s+quarters?\b/g, (_, n: string) => String(Number(n) + 0.75))

  return joined
}

function parseUnitToken(raw: string | undefined): Unit | undefined {
  if (!raw) return undefined
  const u = raw.toLowerCase()
  if (u === 'kg' || u === 'kgs' || u === 'kilo' || u === 'kilos' || u === 'kilogram' || u === 'kilograms') return 'kg'
  if (u === 'lb' || u === 'lbs' || u === 'pound' || u === 'pounds') return 'lb'
  return undefined
}

function roundWeight(value: number): number {
  return Math.round(value * 100) / 100
}

function convertWeightToSession(weight: number, spokenUnit: Unit | undefined, sessionUnit: Unit): { weight: number; convertedFrom?: { weight: number; unit: Unit } } {
  if (!spokenUnit || spokenUnit === sessionUnit) {
    return { weight: roundWeight(weight) }
  }
  const rounded = displayWeightIn(makeStoredWeight(weight, spokenUnit), sessionUnit)
  return { weight: rounded, convertedFrom: { weight: roundWeight(weight), unit: spokenUnit } }
}

function extractSetType(text: string): { text: string; setType?: SetType } {
  let out = text
  let setType: SetType | undefined

  if (/\b(?:warm\s*up|warmup)\s*(?:set)?\b/.test(out)) {
    setType = 'warmup'
    out = out.replace(/\b(?:warm\s*up|warmup)\s*(?:set)?\b/g, ' ')
  } else if (/\b(?:to\s+)?(?:failure|fail|amrap)\b/.test(out)) {
    setType = 'failure'
    out = out.replace(/\b(?:to\s+)?(?:failure|fail|amrap)\b/g, ' ')
  } else if (/\b(?:drop\s*set|dropset)\b/.test(out)) {
    setType = 'drop'
    out = out.replace(/\b(?:drop\s*set|dropset)\b/g, ' ')
  } else if (/\bdrop\s*$/.test(out)) {
    setType = 'drop'
    out = out.replace(/\bdrop\s*$/, ' ')
  }

  return { text: out.replace(/\s+/g, ' ').trim(), setType }
}

function parseDurationSeconds(phrase: string): number | null {
  const clean = phrase.trim()
  if (!clean) return null

  // mm:ss
  const clock = /^(\d+):(\d{2})$/.exec(clean)
  if (clock) {
    const mins = Number(clock[1])
    const secs = Number(clock[2])
    if (secs >= 60) return null
    const total = mins * 60 + secs
    return total >= 1 && total <= MAX_SECONDS ? total : null
  }

  // "1 minute 15 [seconds]" / "1 min 30" / "0.5 minutes"
  const minSec = /^(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)(?:\s+(?:and\s+)?(\d+)\s*(?:seconds?|secs?|s)?)?$/.exec(clean)
  if (minSec) {
    const mins = Number(minSec[1])
    const extra = minSec[2] ? Number(minSec[2]) : 0
    const total = Math.round(mins * 60 + extra)
    return total >= 1 && total <= MAX_SECONDS ? total : null
  }

  // "45 seconds" / "45 sec" / "45s"
  const secOnly = /^(\d+)\s*(?:seconds?|secs?|s)$/.exec(clean)
  if (secOnly) {
    const total = Number(secOnly[1])
    return total >= 1 && total <= MAX_SECONDS ? total : null
  }

  return null
}

function formatSummary(weight: number, reps: number, ctx: VoiceParseContext, setType?: SetType): string {
  const tag = setType === 'warmup' ? ' · Warm-up' : setType === 'drop' ? ' · Drop' : setType === 'failure' ? ' · Failure' : ''
  const score = ctx.timed
    ? weight > 0
      ? `${weight} ${ctx.unit} × ${reps}s`
      : `${reps}s`
    : weight === 0 && ctx.loadMode === 'bodyweight_plus_extra'
      ? `BW × ${reps}`
      : `${weight} ${ctx.unit} × ${reps}`
  return `${score}${tag}`
}

function finalize(
  rawWeight: number,
  rawReps: number,
  spokenUnit: Unit | undefined,
  setType: SetType | undefined,
  transcript: string,
  ctx: VoiceParseContext,
): VoiceSetParseResult | null {
  if (!Number.isFinite(rawWeight) || !Number.isFinite(rawReps)) return null
  if (rawWeight < 0) return null
  const reps = Math.round(rawReps)
  if (reps !== rawReps || reps < 1) return null
  if (ctx.timed ? reps > MAX_SECONDS : reps > MAX_REPS) return null

  const { weight, convertedFrom } = convertWeightToSession(rawWeight, spokenUnit, ctx.unit)
  if (weight < 0 || weight > MAX_LOGGABLE_WEIGHT[ctx.unit]) return null

  return {
    weight,
    reps,
    ...(setType ? { setType } : {}),
    ...(spokenUnit ? { spokenUnit } : {}),
    ...(convertedFrom ? { convertedFrom } : {}),
    transcript,
    summary: formatSummary(weight, reps, ctx, setType),
  }
}

const UNIT_RE = '(?:lb|lbs|pound|pounds|kg|kgs|kilo|kilos|kilogram|kilograms)'
const NUM_RE = '(\\d+(?:\\.\\d+)?)'
const INT_RE = '(\\d+)'
const SEP_RE = '(?:for|times|by|x|of|,)'
const REPS_SUFFIX = '(?:\\s*(?:reps?|r))?'

/**
 * Parses a spoken gym phrase into a validated weight + reps (+ optional setType) proposal.
 * Returns `null` on noise, gibberish, missing required values, or out-of-range numbers.
 */
export function parseVoiceSet(rawTranscript: string, ctx: VoiceParseContext): VoiceSetParseResult | null {
  const cleanedTranscript = rawTranscript.trim().replace(/\s+/g, ' ')
  if (!cleanedTranscript || cleanedTranscript.length > MAX_TRANSCRIPT_LEN) return null

  const normalized = normalizeSpokenNumbers(cleanedTranscript)
  const { text: withoutTag, setType } = extractSetType(normalized)

  // Strip optional polite leading command words only (never strip "add"/"drop" which carry relative weight meaning).
  const text = withoutTag
    .replace(/^(?:please\s+)?(?:log|logged|record|save|put|did|got|hit|i\s+did|i\s+got|i\s+hit)\s+/i, '')
    .replace(/^(?:a\s+|the\s+)?(?:set\s+(?:of\s+)?)?/i, '')
    .trim()

  if (!text) return null

  // 1. Timed lift duration patterns (explicit seconds/minutes/mm:ss)
  if (ctx.timed) {
    // "<weight> [unit] for <duration>"
    const timedWeighted = new RegExp(`^${NUM_RE}(?:\\s*(${UNIT_RE}))?\\s+${SEP_RE}\\s+(.+)$`).exec(text)
    if (timedWeighted) {
      const dur = parseDurationSeconds(timedWeighted[3])
      if (dur !== null) {
        return finalize(Number(timedWeighted[1]), dur, parseUnitToken(timedWeighted[2]), setType, cleanedTranscript, ctx)
      }
    }
    // "bodyweight [plus <w>] for <duration>"
    const timedBw = /^(?:body\s*weight|bw)(?:\s+(?:plus|\+)\s+(\d+(?:\.\d+)?)(?:\s*(lb|lbs|pounds?|kg|kgs|kilos?|kilograms?))?)?(?:\s+(?:for|x|,)\s+|\s+)(.+)$/.exec(text)
    if (timedBw) {
      const dur = parseDurationSeconds(timedBw[3])
      if (dur !== null) {
        const extra = timedBw[1] ? Number(timedBw[1]) : 0
        return finalize(extra, dur, parseUnitToken(timedBw[2]), setType, cleanedTranscript, ctx)
      }
    }
    // "same [weight] for <duration>"
    const timedSame = /^(?:same(?:\s+weight)?|repeat)(?:\s+(?:for|x|,)\s+|\s+)(.+)$/.exec(text)
    if (timedSame && ctx.currentWeight !== null) {
      const dur = parseDurationSeconds(timedSame[1])
      if (dur !== null) {
        return finalize(ctx.currentWeight, dur, undefined, setType, cleanedTranscript, ctx)
      }
    }
    // Pure duration ("45 seconds", "1 minute 15", "1:15")
    const pureDur = parseDurationSeconds(text)
    if (pureDur !== null) {
      const fallbackWeight = ctx.currentWeight ?? (ctx.loadMode === 'bodyweight_plus_extra' ? 0 : null)
      if (fallbackWeight !== null) {
        return finalize(fallbackWeight, pureDur, undefined, setType, cleanedTranscript, ctx)
      }
    }
  }

  // 2. Bodyweight phrasing: "bodyweight for 12", "bw plus 25 for 8", "12 bodyweight reps"
  const bwPlus = new RegExp(
    `^(?:body\\s*weight|bw)\\s+(?:plus|\\+|with)\\s+${NUM_RE}(?:\\s*(${UNIT_RE}))?\\s*(?:${SEP_RE}\\s+)?${INT_RE}${REPS_SUFFIX}$`,
  ).exec(text)
  if (bwPlus) {
    return finalize(Number(bwPlus[1]), Number(bwPlus[3]), parseUnitToken(bwPlus[2]), setType, cleanedTranscript, ctx)
  }

  const bwBasic = new RegExp(`^(?:body\\s*weight|bw)(?:\\s+${SEP_RE}|\\s*,|\\s+)\\s*${INT_RE}${REPS_SUFFIX}$`).exec(text)
  if (bwBasic) {
    return finalize(0, Number(bwBasic[1]), undefined, setType, cleanedTranscript, ctx)
  }

  const bwReversed = new RegExp(`^${INT_RE}\\s*(?:reps?\\s+)?(?:at\\s+|of\\s+)?(?:body\\s*weight|bw)(?:\\s+reps?)?$`).exec(text)
  if (bwReversed) {
    return finalize(0, Number(bwReversed[1]), undefined, setType, cleanedTranscript, ctx)
  }

  // 3. Relative weight adjustments (require an existing currentWeight)
  if (ctx.currentWeight !== null) {
    // "same weight for 8", "same for 8", "repeat for 9", "same 8 reps"
    const sameMatch = new RegExp(`^(?:same(?:\\s+weight)?|repeat|keep(?:\\s+weight)?)(?:\\s+${SEP_RE}|\\s*,|\\s+)\\s*${INT_RE}${REPS_SUFFIX}$`).exec(text)
    if (sameMatch) {
      return finalize(ctx.currentWeight, Number(sameMatch[1]), undefined, setType, cleanedTranscript, ctx)
    }

    // "add 5 for 6", "plus 2.5 kg for 8", "up 10 for 5"
    const addMatch = new RegExp(
      `^(?:add|plus|\\+|up(?:\\s+by)?|increase(?:\\s+by)?)\\s+${NUM_RE}(?:\\s*(${UNIT_RE}))?(?:\\s+${SEP_RE}|\\s*,|\\s+)\\s*${INT_RE}${REPS_SUFFIX}$`,
    ).exec(text)
    if (addMatch) {
      const spokenUnit = parseUnitToken(addMatch[2])
      const deltaConverted = convertWeightToSession(Number(addMatch[1]), spokenUnit, ctx.unit).weight
      return finalize(roundWeight(ctx.currentWeight + deltaConverted), Number(addMatch[3]), undefined, setType, cleanedTranscript, ctx)
    }

    // "drop 10 for 8", "minus 5 for 10", "down 5 kg for 8", "take off 10 for 8"
    const dropMatch = new RegExp(
      `^(?:drop(?:\\s+by)?|minus|-|down(?:\\s+by)?|subtract|take\\s+off)\\s+${NUM_RE}(?:\\s*(${UNIT_RE}))?(?:\\s+${SEP_RE}|\\s*,|\\s+)\\s*${INT_RE}${REPS_SUFFIX}$`,
    ).exec(text)
    if (dropMatch) {
      const spokenUnit = parseUnitToken(dropMatch[2])
      const deltaConverted = convertWeightToSession(Number(dropMatch[1]), spokenUnit, ctx.unit).weight
      const nextWeight = Math.max(0, roundWeight(ctx.currentWeight - deltaConverted))
      return finalize(nextWeight, Number(dropMatch[3]), undefined, setType, cleanedTranscript, ctx)
    }
  }

  // 4. Reversed reps-first: "8 reps at 185", "8 at 185 lb", "10 reps with 80 kg"
  const reversed = new RegExp(`^${INT_RE}\\s*(?:reps?\\s+)?(?:at|@|with)\\s+${NUM_RE}(?:\\s*(${UNIT_RE}))?$`).exec(text)
  if (reversed) {
    return finalize(Number(reversed[2]), Number(reversed[1]), parseUnitToken(reversed[3]), setType, cleanedTranscript, ctx)
  }

  // 5. Standard weight + separator + reps: "185 for 8", "225 times 5", "80 kg x 10", "137.5, 5"
  const standard = new RegExp(`^${NUM_RE}(?:\\s*(${UNIT_RE}))?\\s*${SEP_RE}\\s*${INT_RE}${REPS_SUFFIX}$`).exec(text)
  if (standard) {
    return finalize(Number(standard[1]), Number(standard[3]), parseUnitToken(standard[2]), setType, cleanedTranscript, ctx)
  }

  // 6. Explicit unit + explicit reps without separator: "185 lb 8 reps", "80 kg 10 reps"
  const explicitBoth = new RegExp(`^${NUM_RE}\\s*(${UNIT_RE})\\s+${INT_RE}\\s*reps?$`).exec(text)
  if (explicitBoth) {
    return finalize(Number(explicitBoth[1]), Number(explicitBoth[3]), parseUnitToken(explicitBoth[2]), setType, cleanedTranscript, ctx)
  }

  // 7. Reps-only phrasing with explicit "rep(s)" keyword: "8 reps", "12 reps"
  if (ctx.currentWeight !== null) {
    const repsOnly = new RegExp(`^${INT_RE}\\s*reps?$`).exec(text)
    if (repsOnly) {
      return finalize(ctx.currentWeight, Number(repsOnly[1]), undefined, setType, cleanedTranscript, ctx)
    }
  }

  return null
}
