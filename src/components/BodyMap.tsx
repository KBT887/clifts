// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { MuscleId } from '../data/muscles'

export type BodyView = 'front' | 'back'

export interface BodyMapProps {
  view: BodyView
  /** Fill strength per muscle, 0..1 (done / target). Missing means 0. */
  levels?: Partial<Record<MuscleId, number>>
  /** Muscles drawn with the selected outline. */
  selected?: readonly MuscleId[]
  /** Tile mode: draw only this muscle, at full ink, over the base silhouette. */
  only?: MuscleId
  /** When given, muscles are tappable. */
  onToggle?: (muscle: MuscleId) => void
  className?: string
}

/** Original front or back silhouette with one region per muscle. */
export function BodyMap(props: BodyMapProps) {
  return <svg viewBox="0 0 100 200" className={props.className} aria-hidden="true" data-view={props.view} />
}
