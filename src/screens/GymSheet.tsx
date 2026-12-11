// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'

/** Gym profiles: switch the active gym, add a gym, and edit a gym's equipment checklist and weights. */
export function GymSheet(props: { open: boolean; onClose: () => void; requireLegal: RequireLegal }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Gyms">
      <p className="mt-1 t-body text-muted">Not built yet.</p>
    </Sheet>
  )
}
