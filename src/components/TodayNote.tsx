import { resolveCoachStyle } from '../lib/coach'
import { NudgeCard } from './NudgeCard'
import { useNudge, type NudgeInput } from '../screens/today/useNudge'

/**
 * Mounted on Today. It decides once per open whether today deserves a note, writes down what
 * happened, and renders nothing on most days. Loaded on demand so the home screen stays small.
 */
export function TodayNote(props: NudgeInput) {
  const note = useNudge(props)
  return note.nudge ? (
    <NudgeCard
      nudge={note.nudge}
      onStart={note.start}
      onDismiss={note.dismiss}
      coachChoice={props.settings.coachChoice ?? 'both'}
      coachStyle={resolveCoachStyle(props.settings)}
      showCoach={props.settings.showCoach !== false}
      now={props.now}
    />
  ) : null
}
