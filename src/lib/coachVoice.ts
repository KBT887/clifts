import type { Exercise } from '../db/schema'
import type { CoachSex } from './coach'
import type { CoachStyle } from './coachStyle'

export const COACH_DISCLOSURE = 'Theo and Tess are invented coaches with scripted tips.'

const PREVIEW_LINES: Record<CoachSex, Record<CoachStyle, string>> = {
  male: {
    straight: 'Heavier than last time.',
    encouraging: 'Heavier than last time. Earned.',
    explain: 'Heavier than last time. Small jumps keep the bar moving up.',
  },
  female: {
    straight: 'That is heavier than last time.',
    encouraging: 'That is heavier than last time. You earned that one.',
    explain: 'That is heavier than last time. Small steps like this are what add up.',
  },
}

/** Persona-aligned live preview line for the Coaching style picker in CoachSheet. */
export function coachPreviewLine(sex: CoachSex, style: CoachStyle): string {
  return PREVIEW_LINES[sex][style]
}

export interface CoachBriefingBeat {
  num: '01' | '02' | '03'
  label: 'Setup' | 'Move' | 'Watch for'
  text: string
}

export interface CoachLiftBriefing {
  lead: string
  beats: readonly CoachBriefingBeat[]
}

/** Build the Editorial Briefing lead and numbered beats for a lift's form cues. */
export function coachLiftBriefing(
  lift: Pick<Exercise, 'name' | 'cues'>,
  sex: CoachSex,
  style: CoachStyle,
): CoachLiftBriefing | null {
  if (!lift.cues) return null
  const name = lift.name
  let lead: string
  if (sex === 'male') {
    lead =
      style === 'straight'
        ? `${name}: lock the setup, control every rep.`
        : style === 'encouraging'
          ? `${name}: set up clean and take your time on each rep.`
          : `${name}: clean setup first so every rep stays steady under load.`
  } else {
    lead =
      style === 'straight'
        ? `For ${name}, set your position and keep every rep controlled.`
        : style === 'encouraging'
          ? `Take your time with ${name}. Clean reps build steady strength.`
          : `Set up patiently on ${name} so the target muscles do the work.`
  }
  return {
    lead,
    beats: [
      { num: '01', label: 'Setup', text: lift.cues.setup },
      { num: '02', label: 'Move', text: lift.cues.execution },
      { num: '03', label: 'Watch for', text: lift.cues.mistake },
    ],
  }
}

/** Calm spoken recovery briefing for a rest day on Today. */
export function coachRestDayBriefing(
  sex: CoachSex,
  style: CoachStyle,
  nextName?: string | null,
  nextDay?: string | null,
): string {
  const hasNext = Boolean(nextName && nextDay)
  if (sex === 'male') {
    const tail = hasNext ? ` Next: ${nextName}, ${nextDay}.` : ''
    if (style === 'straight') return `Rest day.${tail}`
    if (style === 'encouraging') return `Rest day. The work is done.${tail}`
    return `Rest day. Muscle is built between sessions.${tail}`
  }
  const tail = hasNext ? ` ${nextName} is next, on ${nextDay}.` : ''
  if (style === 'straight') return hasNext ? `Rest day.${tail}` : 'Rest day. Take the day off.'
  if (style === 'encouraging') return `Rest day. You have done the work this week.${tail}`
  return `Rest day. Muscle builds between sessions, so today counts too.${tail}`
}
