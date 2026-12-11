// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { RequireLegal } from '../components/Legal'

/** Body tab: front and back silhouettes shaded by this week's working sets, and the muscle picker that filters the lift library. */
export function Body(props: { requireLegal: RequireLegal }) {
  void props
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <h1 className="t-title">Body</h1>
      <p className="mt-1 t-body text-muted">Arrives in a later update.</p>
    </div>
  )
}
