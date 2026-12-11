import type { MuscleId } from '../muscles'

export type BodyView = 'front' | 'back'
export type Figure = 'male' | 'female'

export interface ViewArt {
  viewBox: string
  /** Closed contour of the whole figure; filled, it is the silhouette. */
  silhouette: string
  muscles: Partial<Record<MuscleId, string[]>>
  /** Head, hair, neck, hands, knees, ankles, feet, tibialis: drawn, never selectable. */
  detail: string[]
}

export interface FigureArt {
  front: ViewArt
  back: ViewArt
  /** 4:3 window per muscle for the picker tiles, in the view that shows it best. */
  tiles: Record<MuscleId, { view: BodyView; box: string }>
}

// Each figure is its own lazy chunk, so the art stays out of the entry bundle.
export const loadFigure = (figure: Figure): Promise<FigureArt> =>
  (figure === 'male' ? import('./male') : import('./female')).then((m) => m.default)

// Mixed: each muscle is drawn on the figure whose gym-goers focus on it more; drawing only, never used for training logic.
export const MIXED_FIGURE: Record<MuscleId, Figure> = {
  chest: 'male',
  shoulders: 'male',
  biceps: 'male',
  triceps: 'male',
  forearms: 'male',
  upper_back: 'male',
  lats: 'male',
  abs: 'female',
  lower_back: 'female',
  glutes: 'female',
  quads: 'female',
  hamstrings: 'female',
  adductors: 'female',
  calves: 'female',
}
