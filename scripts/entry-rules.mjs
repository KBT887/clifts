// Shared entry-bundle and PWA precache guardrails.
// Raising a budget here is a reviewed architectural change, never incidental to a feature PR.

export const BUDGETS = {
  // 121 (was 120): the fail-closed boot now reconciles the app lock with IndexedDB before the first paint,
  // which costs ~0.07 kB gzip in the entry. The old 120 ceiling was already 119.98 kB, i.e. 20 bytes of
  // headroom, so it could not absorb any change at all.
  entryJsGzipKb: 121,
  entryCssGzipKb: 16,
  lazyChunkGzipKb: 32,
  // 1720 (was 1705 on feature/form-guide-3d): adds Direction E FormGuideSheet (faint equator drag-to-360°,
  // swipeable collapsible dock, Details BodyMap drawer, hold/hover icon tooltips) and the lazy KBTech Global
  // launch-screen credit while keeping entry JS/CSS at +0 B and precache entries at 85/86.
  precacheKb: 1720,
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

export const FORBIDDEN_PRECACHE = [/^demos\//, /^form-guides\//, /^coach\/[fm]-kit\d+\.webp$/, /archivo-(latin-ext|vietnamese)-/]

export const ENTRY_ALLOWLIST = 'scripts/entry-allowlist.json'
