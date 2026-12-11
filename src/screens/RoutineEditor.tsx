// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'

export interface RoutineEditorProps {
  /** A routine id to edit, 'new' for an empty routine, null when closed. */
  routineId: string | 'new' | null
  onClose: () => void
  requireLegal: RequireLegal
}

/** Full-screen editor for one routine: name, lifts (add, remove, reorder), sets, rep range, rest and training days. */
export function RoutineEditor(props: RoutineEditorProps) {
  return (
    <Sheet open={props.routineId !== null} onClose={props.onClose} title="Routine" full>
      <p className="mt-1 t-body text-muted">Not built yet.</p>
    </Sheet>
  )
}
