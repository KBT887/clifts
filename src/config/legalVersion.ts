// Split from legal.ts so App.tsx can compare the stored clickwrap version without bundling legal prose.
// 2026-12-16: both bumped so users re-accept the corrected rest-alert disclosure (lift name and next set are sent).
export const LEGAL_VERSION = typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__ ? '2026-12-16-native' : '2026-12-16'
export type LegalSlug = 'terms' | 'privacy' | 'medical'
