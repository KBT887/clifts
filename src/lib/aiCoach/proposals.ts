import type { MuscleId } from '../../data/muscles'
import type { Exercise, Routine } from '../../db/schema'
import { rankSimilar } from '../similarLifts'
import { estimateMinutes } from '../../screens/today/helpers'
import type { RawCoachData } from './context'
import type { CoachProposal } from './types'

const JOINT_TO_MUSCLES: { rx: RegExp; muscles: MuscleId[]; avoidEquipment?: string[]; preferEquipment?: string[] }[] = [
  {
    rx: /\b(shoulder|rotator|delts?|overhead|bench|chest)\b/i,
    muscles: ['chest', 'shoulders'],
    avoidEquipment: ['barbell'],
    preferEquipment: ['dumbbell', 'machine', 'cable'],
  },
  {
    rx: /\b(knee|patella|quads?|squat|lunge)\b/i,
    muscles: ['quads', 'glutes'],
    avoidEquipment: ['barbell'],
    preferEquipment: ['machine', 'cable', 'dumbbell'],
  },
  {
    rx: /\b(lower back|spine|lumbar|deadlift|hinge|back)\b/i,
    muscles: ['hamstrings', 'glutes', 'upper_back', 'lats'],
    avoidEquipment: ['barbell'],
    preferEquipment: ['machine', 'cable', 'dumbbell'],
  },
  {
    rx: /\b(elbow|wrist|forearm|curl|tricep|triceps)\b/i,
    muscles: ['biceps', 'triceps'],
    avoidEquipment: ['barbell'],
    preferEquipment: ['cable', 'dumbbell', 'machine'],
  },
]

const SWAP_INTENT_RE = /\b(swap|replace|alternative|instead|sore|ache|hurts?|cranky|bother|pinch|pain|substitute|switch)\b/i
const SHORT_INTENT_RE = /\b(short|quick|fast|rush|busy|20 min|30 min|less time|trim|cut short)\b/i
const EASY_INTENT_RE = /\b(easy week|deload|burnt out|exhausted|worn out|tired|fatigued|stall|stalled|plateau|beat up|recovery week)\b/i
const FORM_INTENT_RE = /\b(form|cue|cues|technique|setup|demo|video|how do i|how to)\b/i

function findMentionedExercise(question: string, candidates: readonly Exercise[]): Exercise | null {
  const q = question.toLowerCase()
  let best: Exercise | null = null
  let bestLen = 0
  for (const ex of candidates) {
    const name = ex.name.toLowerCase()
    if (q.includes(name) && name.length > bestLen) {
      best = ex
      bestLen = name.length
      continue
    }
    // Check significant single-word or 2-word stems (e.g., "bench", "squat", "deadlift", "row", "pulldown")
    const tokens = name.split(/\s+/).filter((t) => t.length >= 4 && t !== 'barbell' && t !== 'dumbbell' && t !== 'cable' && t !== 'seated' && t !== 'standing')
    for (const tok of tokens) {
      if (new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i').test(q) && tok.length > bestLen) {
        best = ex
        bestLen = tok.length
      }
    }
  }
  return best
}

function buildShortRoutine(routine: Routine): Routine {
  const trimmedSlots = routine.slots
    .slice(0, Math.max(2, Math.min(4, routine.slots.length)))
    .map((slot, idx) => ({
      ...slot,
      order: idx,
      targetSets: Math.max(2, Math.min(slot.targetSets, idx < 2 ? 2 : 2)),
      restSeconds: Math.min(slot.restSeconds, idx < 2 ? 120 : 75),
    }))
  return {
    ...routine,
    id: `adhoc_short_${routine.id}`,
    name: `${routine.name} (Short)`,
    slots: trimmedSlots,
  }
}

/**
 * Deterministically builds 1-tap validated action proposals grounded strictly in the user's real gym,
 * routines, and lifts. Never mutates Dexie; every proposal requires explicit user confirmation.
 */
export function buildCoachProposals(question: string, data: RawCoachData): CoachProposal[] {
  const proposals: CoachProposal[] = []
  const { packet, gym, todayRoutine, exercises, hiddenSwapLifts } = data
  const avail = gym ? new Set(gym.equipmentIds) : null
  if (avail?.has('adjustable_bench')) avail.add('flat_bench')
  const canDoInGym = (ex: Exercise) => !avail || ex.requiredEquipment.every((id) => avail.has(id))
  const hidden = new Set(hiddenSwapLifts)
  const exById = new Map(exercises.map((e) => [e.id, e]))

  // 1. Lift swap proposal (pain-friendly or direct lift replacement in active gym)
  if (SWAP_INTENT_RE.test(question) && todayRoutine && todayRoutine.slots.length > 0) {
    const todayLifts = todayRoutine.slots
      .map((slot, slotIndex) => ({ slot, slotIndex, ex: exById.get(slot.exerciseId) }))
      .filter((x): x is { slot: Routine['slots'][number]; slotIndex: number; ex: Exercise } => Boolean(x.ex))

    const jointHint = JOINT_TO_MUSCLES.find((j) => j.rx.test(question))
    const focusedEx = packet.focusedLift ? exById.get(packet.focusedLift.exerciseId) ?? null : null
    const mentioned = findMentionedExercise(question, todayLifts.map((t) => t.ex))
    const targetEntry =
      (focusedEx ? todayLifts.find((t) => t.ex.id === focusedEx.id) : undefined) ??
      (mentioned ? todayLifts.find((t) => t.ex.id === mentioned.id) : undefined) ??
      (jointHint ? todayLifts.find((t) => t.ex.primaryMuscles.some((m) => jointHint.muscles.includes(m))) : undefined) ??
      todayLifts[0]

    if (targetEntry) {
      const usedIds = new Set(todayRoutine.slots.map((s) => s.exerciseId))
      const eligible = exercises.filter((ex) => {
        if (ex.id === targetEntry.ex.id || usedIds.has(ex.id) || hidden.has(ex.id)) return false
        if (!canDoInGym(ex)) return false
        return ex.primaryMuscles[0] === targetEntry.ex.primaryMuscles[0]
      })

      const ranked = rankSimilar(targetEntry.ex, eligible).sort((a, b) => {
        if (jointHint) {
          const aPref = jointHint.preferEquipment?.includes(a.lift.equipment) ? 1 : 0
          const bPref = jointHint.preferEquipment?.includes(b.lift.equipment) ? 1 : 0
          if (bPref !== aPref) return bPref - aPref
          const aAvoid = jointHint.avoidEquipment?.includes(a.lift.equipment) ? 1 : 0
          const bAvoid = jointHint.avoidEquipment?.includes(b.lift.equipment) ? 1 : 0
          if (aAvoid !== bAvoid) return aAvoid - bAvoid
        }
        return b.score - a.score
      })

      const pick = ranked[0]?.lift
      if (pick) {
        proposals.push({
          id: `swap_${targetEntry.ex.id}_${pick.id}`,
          kind: 'swap_lift',
          routineId: todayRoutine.id,
          routineName: todayRoutine.name,
          slotIndex: targetEntry.slotIndex,
          fromExerciseId: targetEntry.ex.id,
          fromName: targetEntry.ex.name,
          toExerciseId: pick.id,
          toName: pick.name,
          reason: `Available in ${packet.gymName} and trains the same main muscle with a different setup.`,
        })
      }
    }
  }

  // 2. Short session proposal
  if (SHORT_INTENT_RE.test(question) && todayRoutine && todayRoutine.slots.length >= 3) {
    const origMin = estimateMinutes(todayRoutine.slots)
    const shortRoutine = buildShortRoutine(todayRoutine)
    const shortMin = estimateMinutes(shortRoutine.slots)
    if (shortMin < origMin) {
      proposals.push({
        id: `short_${todayRoutine.id}`,
        kind: 'start_short_session',
        routineName: shortRoutine.name,
        originalMinutes: origMin,
        shortMinutes: shortMin,
        routine: shortRoutine,
        reason: `Keeps your first ${shortRoutine.slots.length} lifts at 2 hard working sets each (~${shortMin} min instead of ~${origMin} min).`,
      })
    }
  }

  // 3. Easy week proposal (when stalled or fatigued and not already in easy week)
  if (EASY_INTENT_RE.test(question) && packet.hasPlan && !packet.isEasyWeek) {
    proposals.push({
      id: 'enable_easy_week',
      kind: 'enable_easy_week',
      reason: 'Lightens weights to ~85% and trims 1 set this week while keeping your progression targets saved.',
    })
  }

  // 4. Open lift details / form clip proposal
  if (FORM_INTENT_RE.test(question)) {
    const targetLift =
      (packet.focusedLift ? exById.get(packet.focusedLift.exerciseId) : null) ??
      findMentionedExercise(question, exercises) ??
      (todayRoutine && todayRoutine.slots[0] ? exById.get(todayRoutine.slots[0].exerciseId) : null)
    if (targetLift) {
      proposals.push({
        id: `details_${targetLift.id}`,
        kind: 'open_lift_details',
        exerciseId: targetLift.id,
        exerciseName: targetLift.name,
        reason: 'Open setup cues and the animated form clip.',
      })
    }
  }

  return proposals.slice(0, 2)
}
