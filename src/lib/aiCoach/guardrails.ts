import type { CoachSex } from '../coach'
import type { CoachStyle } from '../coachStyle'
import type { CoachContextPacket, MedicalSeverity } from './types'

export const URGENT_MEDICAL_LINE =
  'Stop immediately if you feel sharp pain, dizziness, or anything that feels like an injury, and check with a doctor or physio.'

export const JOINT_CAUTION_LINE =
  'Skip any lift that causes sharp pain, and check with a doctor or physio if discomfort lingers.'

const URGENT_RE =
  /\b(sharp pain|chest pain|dizz(y|iness)|faint(ing|ed)?|shortness of breath|numb(ness)?|tingl(ing|e)|torn|tear|popped|snap(ped)?|fracture|broken|sprain|strain|hernia|disc|sciatica|surgery|post[- ]op|pregnant|pregnancy|heart condition|blood pressure|injur(y|ed|ies))\b/i

const JOINT_CAUTION_RE =
  /\b(sore|ache|aching|hurts?|pain(ful)?|tweaked|cranky|pinch(ing|ed)?|tight|stiff|bother(ing|s)?|tender|impingement|tendonitis|tendinitis)\b.*\b(shoulder|rotator|knee|back|lower back|spine|elbow|wrist|hip|neck|ankle|groin|joint)\b|\b(shoulder|rotator|knee|back|lower back|spine|elbow|wrist|hip|neck|ankle|groin|joint)\b.*\b(sore|ache|aching|hurts?|pain(ful)?|tweaked|cranky|pinch(ing|ed)?|tight|stiff|bother(ing|s)?|tender|impingement|tendonitis|tendinitis)\b/i

const EMOJI_RE = /\p{Extended_Pictographic}/gu
const THINK_BLOCK_RE = /<think>[\s\S]*?<\/think>/gi
const OPEN_THINK_RE = /<think>[\s\S]*$/gi
const RPE_RIR_RE = /\b(?:RPE\s*(\d(?:\.\d)?)|RIR\s*(\d(?:\.\d)?)|(\d(?:\.\d)?)\s*RIR)\b/gi
const DIET_BODY_RE =
  /\b(\d{3,4}\s*(?:kcal|calories?)|calori(?:c|e)\s+(?:deficit|surplus)|lose\s+\d+\s*(?:lb|kg|pounds)|burn\s+belly\s+fat|fat\s+burning\s+zone|starve|crash\s+diet|looks?\s+(?:fat|skinny|flabby))\b/i
const MEDICAL_DIAGNOSIS_RE = /\b(you\s+(?:have|likely have|probably have)\s+(?:a\s+)?(?:tear|impingement|tendonitis|hernia|herniated|strain|sprain|arthritis)|take\s+(?:ibuprofen|advil|naproxen|tylenol|nsaid|steroids?))\b/i

/** Classify whether a lifter's question touches injury/pain requiring mandatory medical safety lines. */
export function detectMedicalTrigger(userText: string): MedicalSeverity {
  if (URGENT_RE.test(userText)) return 'urgent'
  if (JOINT_CAUTION_RE.test(userText)) return 'joint_caution'
  return 'none'
}

/** Build the strict persona & grounding system prompt matching docs/coach-persona.md. */
export function buildSystemPrompt(
  coachSex: CoachSex,
  coachStyle: CoachStyle,
  packet: CoachContextPacket,
  contextBlock: string,
): string {
  const voice =
    coachSex === 'male'
      ? 'You are Theo: steady, exact, few words. Lead with the concrete number or action. Max 2-3 short sentences (under 45 words).'
      : 'You are Tess: warm, plain, patient. Give the concrete fact and one brief reason why. Max 2-3 short sentences (under 65 words).'

  const styleRule =
    coachStyle === 'straight'
      ? 'Style: Straight. State only the fact or next step.'
      : coachStyle === 'encouraging'
        ? 'Style: Encouraging. State the fact, then briefly credit consistency or effort.'
        : 'Style: Explain why. State the fact, then add one plain-English reason.'

  const greet = packet.firstName ? `The lifter's first name is ${packet.firstName} (use it sparingly, not every reply).` : ''

  return [
    voice,
    styleRule,
    greet,
    'Hard rules (never break):',
    '- Use ONLY the workout log facts provided below. Never invent weights, dates, or lifts.',
    '- Calm, dry, experienced tone. NEVER use exclamation marks, emojis, slang, or hype.',
    '- NEVER use RPE or RIR jargon. Say "reps left in reserve" or "reps left".',
    '- NEVER give medical advice, diagnose injuries, or recommend medications. For pain or injury, tell them to stop and check with a doctor or physio.',
    '- NEVER mention calorie targets, weight-loss promises, body judgments, or gender stereotypes.',
    '- NEVER claim to be a real person or certified trainer.',
    '- Reply in plain text only (no markdown headings, no bullet lists, no <think> tags).',
    '',
    'LIFTER LOG FACTS (local on-device summary):',
    contextBlock,
  ]
    .filter(Boolean)
    .join('\n')
}

function rewriteEffortJargon(text: string): string {
  return text.replace(RPE_RIR_RE, (_m, rpe: string | undefined, rir1: string | undefined, rir2: string | undefined) => {
    if (rpe) {
      const left = Math.max(0, Math.round(10 - Number(rpe)))
      return left === 0 ? 'near your limit' : `about ${left} ${left === 1 ? 'rep' : 'reps'} left`
    }
    const rir = rir1 ?? rir2 ?? '2'
    const n = Math.max(0, Math.round(Number(rir)))
    return n === 0 ? 'near your limit' : `about ${n} ${n === 1 ? 'rep' : 'reps'} left`
  })
}

function clampSentences(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const parts = text.match(/[^.?!]+[.?!]?/g) ?? [text]
  let out = ''
  for (const p of parts) {
    const next = out ? `${out} ${p.trim()}` : p.trim()
    if (next.length > maxChars && out.length > 0) break
    out = next
  }
  return out.length > maxChars ? `${out.slice(0, maxChars - 1).trimEnd()}.` : out
}

/**
 * Deterministic post-processor that guarantees every LLM reply obeys docs/coach-persona.md
 * and medical/diet/tone guardrails before rendering on screen.
 */
export function sanitizeCoachReply(
  raw: string,
  opts: {
    coachSex: CoachSex
    medicalSeverity: MedicalSeverity
    fallbackText: string
  },
): string {
  let clean = raw
    .replace(THINK_BLOCK_RE, '')
    .replace(OPEN_THINK_RE, '')
    .replace(EMOJI_RE, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/^[-*]\s+/gm, '')
    .replace(/!+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()

  clean = rewriteEffortJargon(clean)
    .replace(/\.\s*\./g, '.')
    .trim()

  // Reject replies that drift into unsafe medical diagnosis or banned diet/body talk.
  if (!clean || clean.length < 12 || DIET_BODY_RE.test(clean) || MEDICAL_DIAGNOSIS_RE.test(clean)) {
    clean = opts.fallbackText
  }

  // Strip self-prefix like "Theo:" or "Tess:" if small models echo their name.
  clean = clean.replace(/^(?:Theo|Tess)\s*:\s*/i, '').trim()

  const maxChars = opts.coachSex === 'male' ? 280 : 360
  clean = clampSentences(clean, maxChars)

  if (opts.medicalSeverity === 'urgent') {
    const hasStop = /stop/i.test(clean) && /(doctor|physio)/i.test(clean)
    if (!hasStop) {
      clean = `${URGENT_MEDICAL_LINE} ${clean}`.trim()
    }
  } else if (opts.medicalSeverity === 'joint_caution') {
    const hasCaution = /(sharp pain|doctor|physio)/i.test(clean)
    if (!hasCaution) {
      clean = `${JOINT_CAUTION_LINE} ${clean}`.trim()
    }
  }

  return clean
}
