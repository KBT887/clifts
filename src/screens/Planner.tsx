// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'

export interface PlannerProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** Opens the 3-step matcher to build a new plan. */
  onOpenBuild: () => void
}

/** Week planner: Monday to Sunday with the routine on each day, plus the list of routines to edit or add. */
export function Planner(props: PlannerProps) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Week plan" full>
      <p className="mt-1 t-body text-muted">Not built yet.</p>
    </Sheet>
  )
}
