// CONTRACT STUB (Milestone 2). The props are the agreed interface: keep them, replace the body.
import type { MuscleId } from '../data/muscles'
import type { MuscleVolume } from '../lib/volume'

export interface MusclePickerProps {
  selected: readonly MuscleId[]
  onToggle: (muscle: MuscleId) => void
  /** When given, each tile shows that muscle's weekly working sets as done / target. */
  volume?: readonly MuscleVolume[]
}

/** 3-column grid of muscle tiles (small silhouette, name, sets). Each tile is a toggle button of at least 48 x 48 px. */
export function MusclePicker(props: MusclePickerProps) {
  return <p className="t-small text-muted">Muscle picker: not built yet ({props.selected.length} selected).</p>
}
