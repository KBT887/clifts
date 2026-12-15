// Split from legal.ts so App.tsx can compare the stored clickwrap version without bundling legal prose.
// Web PWA stays on '2026-12-14' (0 B delta); native shell builds bump to disclose opt-in Health, Camera & Voice.
export const LEGAL_VERSION = typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__ ? '2026-12-14-native-2' : '2026-12-14'
export type LegalSlug = 'terms' | 'privacy' | 'medical'
