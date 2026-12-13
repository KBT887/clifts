// Shared entry-bundle and PWA precache guardrails.
// Raising a budget here is a reviewed architectural change, never incidental to a feature PR.

export const BUDGETS = {
  entryJsGzipKb: 120,
  entryCssGzipKb: 16,
  lazyChunkGzipKb: 32,
  precacheKb: 1650,
  precacheEntries: 86,
}

export const FORBIDDEN_ENTRY_MODULES = [
  'src/db/index.ts',
  'src/db/sessions.ts',
  'src/db/backup.ts',
  'src/db/lifts.ts',
  'src/db/routines.ts',
  'src/db/gym.ts',
  'src/db/history.ts',
  'src/db/importer.ts',
  'src/db/undoDelete.ts',
  'src/db/photos.ts',
  'src/db/bodyLog.ts',
  'src/db/liftNotes.ts',
  'src/db/syncQueue.ts',
  'src/online/auth.ts',
  'src/online/api.ts',
  'src/online/sync.ts',
  'src/online/AccountSheet.tsx',
  'src/online/FeedScreen.tsx',
  'src/online/PeopleSheet.tsx',
  'src/online/ProfileSheet.tsx',
  'src/online/ConsistencyRankingsCard.tsx',
  'src/data/lifts.ts',
  'src/data/coaching.ts',
  'src/data/morePlans.ts',
  'src/data/templates.ts',
  'src/data/coachInsights.ts',
  'src/lib/progression.ts',
  'src/lib/analytics.ts',
  'src/lib/supersets.ts',
  'src/lib/matcher.ts',
  'src/lib/recap.ts',
  'src/lib/storageHealth.ts',
  'src/config/legal.ts',
  'src/components/Legal.tsx',
  'src/components/InstallGuide.tsx',
  'src/components/SettingsSheet.tsx',
  'src/components/MiniLoad.tsx',
]

export const FORBIDDEN_ENTRY_PREFIXES = ['src/online/']

export const FORBIDDEN_PRECACHE = [/^demos\//, /^coach\/[fm]-kit\d+\.webp$/, /archivo-(latin-ext|vietnamese)-/, /^assets\/online-/]

export const ENTRY_ALLOWLIST = 'scripts/entry-allowlist.json'
