// Sanitizers for small enum-like settings that are read back from IndexedDB or a backup file.
// A backup is user-supplied JSON: one bad string used to reach FIGURE_PAIR[...] (render crash) and the
// BodyMap SVG id (innerHTML sink), and unit values reached PLATES[unit] lookups.

export type CleanBodyFigure = 'female' | 'male' | 'mixed'

const BODY_FIGURES: ReadonlySet<unknown> = new Set<CleanBodyFigure>(['female', 'male', 'mixed'])

/** Sanitizes a persisted or imported body figure choice; unknown values fall back to 'mixed'. */
export function cleanBodyFigure(raw: unknown): CleanBodyFigure {
  return BODY_FIGURES.has(raw) ? (raw as CleanBodyFigure) : 'mixed'
}

/** Sanitizes a unit system; anything but 'kg' means 'lb'. */
export function cleanUnitSystem(raw: unknown): 'lb' | 'kg' {
  return raw === 'kg' ? 'kg' : 'lb'
}

/** Sanitizes the Today note preference; anything unknown falls back to 'balanced'. */
export function cleanNudgePref(raw: unknown): 'off' | 'quiet' | 'balanced' {
  return raw === 'off' || raw === 'quiet' ? raw : 'balanced'
}
