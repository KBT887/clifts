// Split from legal.ts so App.tsx can compare the stored clickwrap version without bundling legal prose.
// 2026-12-20: both bumped so users re-accept the anonymous user count disclosure.
export const LEGAL_VERSION = typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__ ? '2026-12-20-native' : '2026-12-20'
export type LegalSlug = 'terms' | 'privacy' | 'medical'
