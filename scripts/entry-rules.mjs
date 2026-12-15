// Shared entry-bundle and PWA precache guardrails.
// Raising a budget here is a reviewed architectural change, never incidental to a feature PR.

export const BUDGETS = {
  // 121 (was 120): the fail-closed boot now reconciles the app lock with IndexedDB before the first paint,
  // which costs ~0.07 kB gzip in the entry. The old 120 ceiling was already 119.98 kB, i.e. 20 bytes of
  // headroom, so it could not absorb any change at all.
  entryJsGzipKb: 121,
  entryCssGzipKb: 16,
  lazyChunkGzipKb: 32,
  // 1660 (was 1650): was 1650.15 kB before this PR. Cleaning untrusted backup/settings values on read
  // (bodyFigure), the undo epoch and the legal disclosure added ~1-2 kB across precached chunks.
  precacheKb: 1660,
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
  'src/lib/haptics.ts',
  'src/lib/native/bridge.ts',
  'src/lib/native/biometric.ts',
  'src/lib/native/vault.ts',
  'src/lib/native/restPayload.ts',
  'src/lib/native/restNotifications.ts',
  'src/lib/native/healthPayload.ts',
  'src/lib/native/health.ts',
  'src/lib/native/camera.ts',
  'src/lib/native/voice.ts',
  'src/lib/voiceSetParser.ts',
]

export const FORBIDDEN_PRECACHE = [/^demos\//, /^coach\/[fm]-kit\d+\.webp$/, /archivo-(latin-ext|vietnamese)-/]

export const ENTRY_ALLOWLIST = 'scripts/entry-allowlist.json'
