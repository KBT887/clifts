// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'

export interface OnboardingProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** "Build my own" in the skip menu: the app opens an empty routine editor. */
  onBuildOwn: () => void
  /** Called after the matched plan has been saved. */
  onSaved: () => void
}

/** 3-step routine matcher: days per week, goal, gym. Previewing is free; saving goes through the legal gate. */
export function Onboarding(props: OnboardingProps) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Build my plan" full>
      <p className="mt-1 t-body text-muted">Not built yet.</p>
    </Sheet>
  )
}
