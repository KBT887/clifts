// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { Exercise } from '../db'
import type { MuscleId } from '../data/muscles'
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'

export interface LiftLibraryProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** Picking mode (routine editor): a row tap calls this instead of opening the lift's details. */
  onPick?: (lift: Exercise) => void
  /** Muscles already ticked in the filter when the library opens. */
  initialMuscles?: readonly MuscleId[]
}

/** Full-screen lift list: search, muscle filter, "only what this gym has", lift details with cues, and custom lift create, edit, delete. */
export function LiftLibrary(props: LiftLibraryProps) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Lifts" full>
      <p className="mt-1 t-body text-muted">Not built yet.</p>
    </Sheet>
  )
}
