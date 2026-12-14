import type { CoachChoice } from '../../db'
import { COACH_NAMES } from '../../lib/coach'

export interface CoachWelcomeCopy {
  badge: string
  speaker: string
  greetingTop: string
  greetingBottom: string
  leadPrefix: string
  leadBody: string
  disclosure: string
}

/** Full-screen post-personalization coach welcome copy (grounded, zero exclamation marks, honest disclosure). */
export function coachWelcomeCopy(
  choice: CoachChoice,
  firstName: string,
  planSummary?: string | null,
  gymName?: string | null,
  fineTuned?: boolean,
): CoachWelcomeCopy {
  const isBoth = choice === 'both'
  const speaker = isBoth ? `${COACH_NAMES.male} & ${COACH_NAMES.female}` : COACH_NAMES[choice]
  const badge = isBoth ? 'Your coaches' : 'Your coach'
  const greetingTop = firstName ? `Hi ${firstName},` : 'Welcome to'
  const greetingBottom = firstName ? "welcome to C' Lifts." : "C' Lifts."
  const leadPrefix = isBoth ? `We're ${COACH_NAMES.male} and ${COACH_NAMES.female}.` : `I'm ${COACH_NAMES[choice]}.`
  const journey = isBoth
    ? "We'll take turns coaching you throughout your journey."
    : "I'll be your coach throughout your journey."
  const matchNote = fineTuned
    ? planSummary && gymName
      ? ` We kept your ${planSummary} routine and fine tuned it for ${gymName}.`
      : ` We kept your routine and fine tuned it for your gym.`
    : planSummary && gymName
      ? ` Your ${planSummary} plan is matched to ${gymName}.`
      : planSummary
        ? ` Your ${planSummary} plan is ready to review.`
        : ''
  const disclosure = isBoth
    ? `${COACH_NAMES.male} and ${COACH_NAMES.female} are invented coaches with scripted tips.`
    : `${COACH_NAMES[choice]} is an invented coach with scripted tips.`
  return {
    badge,
    speaker,
    greetingTop,
    greetingBottom,
    leadPrefix,
    leadBody: `${journey}${matchNote}`,
    disclosure,
  }
}
