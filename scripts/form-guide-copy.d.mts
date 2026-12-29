import type { FormGuide } from '../src/data/formGuides'

export interface FormGuideCopyEntry {
  overviewCue: string
  overviewNote: string
  checkpoints: readonly {
    id: string
    label: string
    okSlot: string
    errSlot?: string
    do: string
    feel: string
    watchFor?: string
    mistake?: string
    why?: string
  }[]
}

export const FORM_GUIDE_COPY: Readonly<Record<string, FormGuideCopyEntry>>
export function buildFormGuideData(liftId: string, slots: Record<string, string>): FormGuide | null
