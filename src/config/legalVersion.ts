// Split from legal.ts so App.tsx can compare the stored clickwrap version without bundling legal prose.
export const LEGAL_VERSION = '2026-12-12'
// Ready to promote to LEGAL_VERSION once Kelvin approves live M6a staging/production rollout.
export const M6A_LEGAL_VERSION_READY = '2026-12-13'
export type LegalSlug = 'terms' | 'privacy' | 'medical'
