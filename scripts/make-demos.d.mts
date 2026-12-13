export interface DemoManifestEntry {
  coach: 'theo' | 'tess'
  hash: string
}

export type DemoManifest = Record<string, DemoManifestEntry>

export const DEFAULT_SOURCE_DIR: string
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
