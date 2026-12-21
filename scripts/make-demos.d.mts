export interface DemoManifestEntry {
  coach: 'theo' | 'tess'
  hash: string
}

export type DemoManifest = Record<string, DemoManifestEntry>

export type FormGuideManifest = Record<string, Record<string, string>>

export const DEFAULT_SOURCE_DIR: string
export const DEFAULT_FORM_GUIDES_DIR: string
export const DEFAULT_FACTORY_DIR: string
export const DENY_LIFTS: ReadonlySet<string>
export const RETRY_CLIP_BYTES: number
export const MAX_CLIP_BYTES: number

export function parseDemoFilename(name: string): { liftId: string; coach: 'theo' | 'tess' } | null
export function hasPassingCheck(sourceDir: string, liftId: string, coach: 'theo' | 'tess'): boolean
export function planSeedanceDemos(
  sourceDir: string,
  options?: { denyLifts?: ReadonlySet<string> },
): { liftId: string; coach: 'theo' | 'tess'; fileName: string; inputPath: string }[]
export function hasFfmpeg(ffmpegBin?: string): boolean
export function syncDemos(
  root: string,
  options?: {
    sourceDir?: string
    ffmpegBin?: string
    encode?: (inputPath: string, outDir: string, liftId: string, opts?: { ffmpegBin?: string }) => { hash: string; mp4Bytes: number }
  },
): DemoManifest
export interface FormGuideMetaResult {
  compact: Record<string, string>
  urlsFile: string
}

export function syncFormGuideMeta(root: string, slotsByLift: FormGuideManifest): FormGuideMetaResult
export function syncFormGuides(
  root: string,
  options?: {
    sourceDir?: string
    ffmpegBin?: string
    specs?: unknown[]
    encodeAsset?: (inputPath: string, outDir: string, liftId: string, asset: unknown, opts?: { ffmpegBin?: string }) => { hash: string; bytes: number }
  },
): FormGuideManifest
