import { COACH_NAMES, type CoachSex, type CoachStyle, type TimeOfDay } from '../../lib/coach'

export interface DailyCoachCopyInput {
  sex: CoachSex
  style: CoachStyle
  firstName: string
  /** Local time-of-day period derived from the user's device timezone. */
  timeOfDay: TimeOfDay
  /** Integer local day counter for deterministic phrasing variety. */
  dayNumber: number
  /** Full weekday name, e.g. 'Monday'. */
  dayName: string
  /** Scheduled routine name on a training day, or null on a rest day. */
  routineName: string | null
  liftCount?: number
  totalSets?: number
  isEasyWeek?: boolean
  /** Next scheduled session for rest-day copy. */
  nextName?: string | null
  nextDay?: string | null
}

export interface DailyCoachCopy {
  badge: string
  speaker: string
  eyebrow: string
  greetingTop: string
  greetingBottom: string
  lead: string
  primaryCta: string
  secondaryCta: string | null
  disclosure: string
}

const TIME_BADGE_LABEL: Record<TimeOfDay, string> = {
  morning: 'Morning check-in',
  afternoon: 'Afternoon check-in',
  evening: 'Evening check-in',
  night: 'Late-night check-in',
}

const TIME_SHORT_LABEL: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
}

function salutationLine(timeOfDay: TimeOfDay, firstName: string, isRestDay: boolean): string {
  if (timeOfDay === 'morning') return firstName ? `Good morning, ${firstName}.` : 'Good morning.'
  if (timeOfDay === 'afternoon') return firstName ? `Good afternoon, ${firstName}.` : 'Good afternoon.'
  if (timeOfDay === 'evening') return firstName ? `Good evening, ${firstName}.` : 'Good evening.'
  if (isRestDay) return firstName ? `Rest up tonight, ${firstName}.` : 'Rest up tonight.'
  return firstName ? `Late session, ${firstName}?` : 'Late session?'
}

/**
 * Time-of-day coach check-in copy for Theo & Tess.
 * Uses the user's local timezone (morning / afternoon / evening / night), stays grounded and encouraging,
 * never re-introduces the coach, zero exclamation marks, zero emojis, zero hype.
 */
export function dailyCoachCopy(input: DailyCoachCopyInput): DailyCoachCopy {
  const {
    sex,
    style,
    firstName,
    timeOfDay,
    dayNumber,
    dayName,
    routineName,
    liftCount = 0,
    totalSets = 0,
    isEasyWeek = false,
    nextName,
    nextDay,
  } = input
  const speaker = COACH_NAMES[sex]
  const disclosure = `${speaker} is an invented coach with scripted tips.`

  if (!routineName) {
    const greetingTop = salutationLine(timeOfDay, firstName, true)
    const greetingBottom =
      timeOfDay === 'morning'
        ? 'Rest day today.'
        : timeOfDay === 'afternoon'
          ? 'Take today easy.'
          : timeOfDay === 'evening'
            ? 'Recovery builds strength.'
            : 'Good work this week.'

    const nextTheo = nextName && nextDay ? ` Next up: ${nextName} on ${nextDay}.` : ''
    const nextTess = nextName && nextDay ? ` ${nextName} is next on ${nextDay}.` : ''
    let lead: string
    if (sex === 'male') {
      lead =
        style === 'straight'
          ? `No lifting scheduled today.${nextTheo}`
          : style === 'encouraging'
            ? `Good work putting in the sessions. Protect your sleep today.${nextTheo}`
            : `Muscle is built between sessions, so today counts too.${nextTheo}`
    } else {
      lead =
        style === 'straight'
          ? `No workout on the calendar today. Take the recovery day.${nextTess}`
          : style === 'encouraging'
            ? `You have been putting in steady work. Enjoy the rest day and recharge.${nextTess}`
            : `Recovery is where the growth happens, so good sleep and food today pay off next session.${nextTess}`
    }

    return {
      badge: `Rest day · ${TIME_SHORT_LABEL[timeOfDay]}`,
      speaker,
      eyebrow: `${dayName} · Recovery day`,
      greetingTop,
      greetingBottom,
      lead,
      primaryCta: 'Go to Today',
      secondaryCta: null,
      disclosure,
    }
  }

  const greetingTop = salutationLine(timeOfDay, firstName, false)
  const variant = ((dayNumber % 2) + 2) % 2
  const greetingBottom =
    timeOfDay === 'night'
      ? `${routineName} is ready.`
      : variant === 0
        ? `Ready for ${routineName}?`
        : 'Ready for your next workout?'

  const liftWord = liftCount === 1 ? 'lift' : 'lifts'
  const setWord = totalSets === 1 ? 'set' : 'sets'
  const facts = totalSets > 0 ? `${liftCount} ${liftWord}, ${totalSets} ${setWord}` : `${liftCount} ${liftWord}`

  let lead: string
  if (isEasyWeek) {
    if (sex === 'male') {
      lead =
        style === 'straight'
          ? `Easy week ${routineName}. ${facts} at lighter loads. Targets stay saved.`
          : style === 'encouraging'
            ? `Easy week ${routineName}. ${facts} with lighter weight so you recover and come back sharp.`
            : `Easy week ${routineName}. ${facts} at lighter weight clears fatigue while keeping your movement groove sharp.`
    } else {
      lead =
        style === 'straight'
          ? `Easy week ${routineName} today, ${facts} at lighter loads. Your target weights stay saved.`
          : style === 'encouraging'
            ? `Easy week ${routineName} with ${facts}. Keeping it lighter today lets your body catch up without losing rhythm.`
            : `Easy week ${routineName} has ${facts} at lighter loads so fatigue clears before your next build week.`
    }
  } else if (sex === 'male') {
    lead =
      style === 'straight'
        ? `${routineName} on deck. ${facts}. Targets are loaded.`
        : style === 'encouraging'
          ? `${routineName} on deck. ${facts}. Show up, move well, and build on last time.`
          : `${routineName} on deck. ${facts}. Start focused on the first lift while you are fresh.`
  } else {
    lead =
      style === 'straight'
        ? `${routineName} is set for today with ${facts}. Everything is queued up for you.`
        : style === 'encouraging'
          ? `Good to have you back for ${routineName}. ${facts} today — steady sessions like this add up.`
          : `${routineName} has ${facts} today. Taking your time on the opening lift sets up the whole session.`
  }

  return {
    badge: isEasyWeek ? `Easy week · ${TIME_SHORT_LABEL[timeOfDay]}` : TIME_BADGE_LABEL[timeOfDay],
    speaker,
    eyebrow: isEasyWeek ? `${dayName} · Easy week` : `${dayName} · ${routineName}`,
    greetingTop,
    greetingBottom,
    lead,
    primaryCta: 'Start workout',
    secondaryCta: "See today's workout",
    disclosure,
  }
}
