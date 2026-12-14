import type { CoachSex } from '../coach'
import type { CoachStyle } from '../coachStyle'
import { sanitizeCoachReply } from './guardrails'
import type { CoachContextPacket, CoachProposal, MedicalSeverity } from './types'

const STALL_RE = /\b(stall|stalled|plateau|stuck|miss|missed|not going up|heavier|reset|failed)\b/i
const WEEK_RE = /\b(week|review|summary|progress|streak|volume|sets|how am i doing|how's my week)\b/i
const LOAD_RE = /\b(weight|load|how much|target|next set|plate|kg|lb|pounds)\b/i
const SHORT_RE = /\b(short|quick|fast|rush|busy|20 min|30 min|less time|trim)\b/i
const FORM_RE = /\b(form|cue|cues|technique|setup|mistake|how do i|how to)\b/i
const SWAP_RE = /\b(swap|replace|alternative|instead|sore|ache|hurts?|cranky|bother|pinch|pain|switch)\b/i
const REST_RE = /\b(rest day|recovery|sleep|soreness|tired|fatigue|deload|easy week)\b/i

function styleTail(sex: CoachSex, style: CoachStyle, explainWhy: string, encourage: string): string {
  if (style === 'straight') return ''
  if (style === 'encouraging') return ` ${encourage}`
  return sex === 'male' ? ` ${explainWhy}` : ` ${explainWhy}`
}

/**
 * Instant, 0-ms, 100% offline grounded coaching engine built strictly from Dexie data.
 * Serves as both the zero-crash fallback on low-RAM phones / older Safari tabs and the baseline sanity fallback.
 */
export function generateLocalGroundedReply(
  question: string,
  packet: CoachContextPacket,
  proposals: readonly CoachProposal[],
  medicalSeverity: MedicalSeverity,
): string {
  const { coachSex: sex, coachStyle: style, unit } = packet
  const namePrefix = packet.firstName && question.length % 3 === 0 ? `${packet.firstName}, ` : ''
  let draft = ''

  // 1. Joint caution / swap
  if (SWAP_RE.test(question) || medicalSeverity !== 'none') {
    const swap = proposals.find((p) => p.kind === 'swap_lift')
    if (swap && swap.kind === 'swap_lift') {
      draft =
        sex === 'male'
          ? `${namePrefix}Swap ${swap.fromName} for ${swap.toName} today. It fits ${packet.gymName} and keeps the muscle working without forcing a bad angle.`
          : `${namePrefix}You can swap ${swap.fromName} for ${swap.toName} today using what you have in ${packet.gymName}. Keeping the movement comfortable matters more than forcing one bar.`
    } else if (medicalSeverity === 'urgent') {
      draft = 'Rest the area today and skip loading it until a doctor or physio clears you.'
    } else {
      draft =
        sex === 'male'
          ? `${namePrefix}Drop the load or switch to a controlled dumbbell or cable angle that moves pain-free.`
          : `${namePrefix}Lower the load or pick a pain-free variation from your gym today. Good form always beats forcing through discomfort.`
    }
  }
  // 2. Short on time
  else if (SHORT_RE.test(question)) {
    const shortProp = proposals.find((p) => p.kind === 'start_short_session')
    if (shortProp && shortProp.kind === 'start_short_session') {
      draft =
        sex === 'male'
          ? `${namePrefix}Cut ${packet.todayRoutineName ?? 'today'} to 2 hard working sets on your main lifts (~${shortProp.shortMinutes} min).` +
            styleTail(sex, style, 'Two focused sets hold most of your strength work.', 'Getting in beats skipping.')
          : `${namePrefix}Trim ${packet.todayRoutineName ?? 'today'} down to 2 solid working sets on the main lifts so you finish in about ${shortProp.shortMinutes} minutes.` +
            styleTail(sex, style, 'Two hard sets carry most of the stimulus when time is tight.', 'Showing up on a busy day still moves you forward.')
    } else {
      draft =
        sex === 'male'
          ? `${namePrefix}Do two hard working sets on your first two compound lifts and call it.`
          : `${namePrefix}Focus on two clean working sets of your main lifts today. Fewer sets is completely fine on a busy day.`
    }
  }
  // 3. Stall / plateau diagnosis
  else if (STALL_RE.test(question)) {
    const stalled = packet.focusedLift && packet.focusedLift.consecutiveMissCount >= 2 ? packet.focusedLift : packet.stalledLifts[0]
    if (stalled) {
      const targetStr = stalled.targetWeight !== null ? `${stalled.targetWeight} ${unit}` : 'your current weight'
      const effortNote =
        stalled.avgRepsLeft !== null && stalled.avgRepsLeft <= 0.5
          ? ' Your recent sets were near your limit.'
          : ''
      draft =
        sex === 'male'
          ? `${namePrefix}${stalled.name} missed target ${stalled.consecutiveMissCount} times at ${targetStr}.${effortNote} Take a 10% reset or an easy week.`
          : `${namePrefix}${stalled.name} has stalled for ${stalled.consecutiveMissCount} sessions around ${targetStr}.${effortNote} A light reset week lets fatigue clear so the bar moves up again.`
    } else if (packet.focusedLift) {
      const f = packet.focusedLift
      draft =
        sex === 'male'
          ? `${namePrefix}${f.name} is not stalled yet (${f.consecutiveMissCount} misses). Keep hitting the top of ${f.repRange} cleanly.`
          : `${namePrefix}${f.name} is still moving fine with ${f.consecutiveMissCount} misses on file. Stay patient with ${f.repRange} and earn the next jump.`
    } else {
      draft =
        sex === 'male'
          ? `${namePrefix}No lift in your log shows a two-session stall. Keep adding clean reps inside your range.`
          : `${namePrefix}Your log shows no stalled lifts right now. Steady reps at the same weight build the base for the next jump.`
    }
  }
  // 4. Form cues
  else if (FORM_RE.test(question)) {
    const lift =
      packet.focusedLift ??
      packet.lifts.find((l) => question.toLowerCase().includes(l.name.toLowerCase())) ??
      packet.lifts[0]
    if (lift && lift.setupCue) {
      draft =
        sex === 'male'
          ? `${lift.name}: ${lift.setupCue} ${lift.mistakeCue ?? ''}`.trim()
          : `On ${lift.name}, start here: ${lift.setupCue} ${lift.executionCue ?? ''}`.trim()
    } else {
      draft = 'Open any lift in your session to see its three setup cues and animated form clip.'
    }
  }
  // 5. Next weight / load
  else if (LOAD_RE.test(question)) {
    const lift = packet.focusedLift ?? packet.lifts[0]
    if (lift && lift.targetWeight !== null) {
      draft =
        sex === 'male'
          ? `${namePrefix}${lift.name}: ${lift.targetWeight} ${unit} for ${lift.repRange}.${lift.lastSetLabel ? ` Last logged: ${lift.lastSetLabel}.` : ''}`
          : `${namePrefix}Your current target on ${lift.name} is ${lift.targetWeight} ${unit} for ${lift.repRange}.${lift.lastSetLabel ? ` Last time you hit ${lift.lastSetLabel}.` : ''}`
    } else if (lift) {
      draft = `${namePrefix}Start ${lift.name} light for ${lift.repRange} with a weight you could lift 3 or 4 more times.`
    } else {
      draft = 'Start each new lift light enough to leave 3 or 4 clean reps in reserve, then let double progression build the load.'
    }
  }
  // 6. Weekly review
  else if (WEEK_RE.test(question)) {
    const lagging = packet.muscles.filter((m) => m.target > 0 && m.done < m.target).sort((a, b) => a.done / a.target - b.done / b.target)[0]
    const top = packet.muscles.filter((m) => m.done > 0).sort((a, b) => b.done - a.done)[0]
    const musclePart = top
      ? ` ${top.label} leads at ${top.done}/${top.target} sets${lagging && lagging.muscle !== top.muscle ? `, while ${lagging.label} is at ${lagging.done}/${lagging.target}` : ''}.`
      : ''
    draft =
      sex === 'male'
        ? `${namePrefix}${packet.sessionsThisWeek} of ${packet.sessionsTarget} sessions done this week (${packet.streakWeeks}-week streak).${musclePart}` +
          styleTail(sex, style, 'Consistent weeks drive progression.', 'Solid pace.')
        : `${namePrefix}You have logged ${packet.sessionsThisWeek} of ${packet.sessionsTarget} sessions this week with a ${packet.streakWeeks}-week streak.${musclePart}` +
          styleTail(sex, style, 'Spreading sets cleanly across the week builds strength without burning out.', 'Good steady work.')
  }
  // 7. Rest / recovery / easy week
  else if (REST_RE.test(question)) {
    draft = packet.isEasyWeek
      ? `${namePrefix}You are already on an easy week (~85% load, one fewer set). Protect your sleep and keep reps crisp.`
      : sex === 'male'
        ? `${namePrefix}Protect sleep and take an easy week if your last two sessions felt heavy across the board.`
        : `${namePrefix}Strength builds between sessions. If your lifts feel unusually heavy all week, switching on an easy week clears fatigue without losing targets.`
  }
  // 8. Grounded default citing real current state
  else {
    if (packet.todayRoutineName) {
      draft =
        sex === 'male'
          ? `${namePrefix}Today is ${packet.todayRoutineName} (${packet.todayLiftCount} lifts, ~${packet.todayEstimatedMinutes} min). ${packet.sessionsThisWeek}/${packet.sessionsTarget} sessions logged this week.`
          : `${namePrefix}You have ${packet.todayRoutineName} scheduled today (${packet.todayLiftCount} lifts, about ${packet.todayEstimatedMinutes} min), and you are at ${packet.sessionsThisWeek} of ${packet.sessionsTarget} sessions this week.`
    } else if (packet.isRestDay) {
      draft = `${namePrefix}Today is a rest day. You have ${packet.sessionsThisWeek} of ${packet.sessionsTarget} sessions done this week.`
    } else {
      draft = `${namePrefix}You are looking at the sample day (${packet.totalCompletedWorkouts} workouts logged so far). Ask about your week, a stalled lift, or a quick swap.`
    }
  }

  return sanitizeCoachReply(draft, {
    coachSex: sex,
    medicalSeverity,
    fallbackText: draft,
  })
}
