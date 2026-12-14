# C' Lifts — Native Shell Architecture (Capacitor 9)

C' Lifts ships from a single codebase to Web PWA (`npm run build`), iOS (`ios/`), and Android (`android/`) with **zero web entry JS bloat** and **100% offline local asset bundling**.

## 1. Bundle & Web PWA Isolation

- **Web PWA builds (`npm run build`):** `vite.config.ts` defines `__NATIVE_SHELL__ = false`. Vite/Rolldown dead-code eliminates every `@capacitor/*`, `@capgo/*`, `src/lib/native/*`, `src/lib/voiceSetParser.ts`, and native UI import. Entry JS, entry CSS, and Workbox precache stay strictly inside `scripts/entry-rules.mjs` budgets (`<= 120 kB` entry JS, `<= 16 kB` CSS, `<= 1,650 kB` / `<= 86` precache entries).
- **Native builds (`npm run build:native`):** sets `CLIFTS_NATIVE=1`, injects `__NATIVE_SHELL__ = true`, bundles all native plugin bridges into `dist/`, and disables Workbox Service Worker registration (`dist/` is packaged directly inside the `.ipa` / `.apk`).

## 2. Apple App Store Guideline 4.2 Compliance

- **Local bundle only:** `capacitor.config.ts` serves `webDir: 'dist'` with **no `server.url`** (verified by automated unit test). The app works completely offline in dead gym signal on first launch.
- **No PWA install prompts inside native apps:** `InstallGuide`, Onboarding's `InstallStep`, Settings' `"Install on your phone"` section, and the Service Worker `UpdateBanner` are all suppressed whenever `isNativeApp()` is true.
- **Genuine native integrations shipped in PR #3, PR #4 & PR #5:**
  1. **iOS Taptic Engine & Android Haptics** (`@capacitor/haptics` via `src/lib/haptics.ts`) — selection ticks on gestures, impact pulse on set logging, notification pulse on rest expiry and workout completion.
  2. **Native Face ID / Touch ID / Android BiometricPrompt** (`@capgo/capacitor-native-biometric` via `src/lib/native/biometric.ts`) plugged into `setAppLockAdapter()`, backed by `NSFaceIDUsageDescription` (`ios/App/App/Info.plist`) and `USE_BIOMETRIC` (`AndroidManifest.xml`).
  3. **iOS WKWebView Storage Durability Vault** (`@capacitor/filesystem` via `src/lib/native/vault.ts`) — atomically mirrors all Dexie tables and progress photos into `Library/Application Support/clifts-vault/` (excluded from iOS low-disk cache eviction) with SHA-256 verification, `.prev` rollback fallback, automatic cold-boot recovery if WKWebView IndexedDB is ever evicted, and complete erasure on `"Delete all data"`.
  4. **OS Rest-Complete Notifications with Actions** (`@capacitor/local-notifications` via `src/lib/native/restNotifications.ts`) — schedules exact OS alerts with sound, vibration, and `+15s` / `Next set` actions so locked-pocket rest timers always fire. Requests permission lazily on first rest timer start (never on cold launch) and avoids restricted Android `USE_EXACT_ALARM` permissions for Google Play policy compliance.
  5. **iOS ActivityKit Live Activity + Dynamic Island & Android Ongoing Chronometer** (`ios/App/Shared/RestTimerAttributes.swift`, `ios/App/App/RestTimerLivePlugin.swift`, `ios/App/LiveActivityWidget/RestTimerLiveActivity.swift`, `android/.../RestTimerPlugin.java`, `RestTimerActionReceiver.java`) — OS-native zero-battery `Text(timerInterval:)` and Android `Chronometer` countdowns with `+15s` / `Skip` actions (`clifts://rest/*` deep links on iOS, non-exported `BroadcastReceiver` on Android).
  6. **Opt-in Apple Health (HealthKit) & Android Health Connect Strength Write-Back** (`ios/App/App/HealthSyncPlugin.swift`, `android/.../HealthSyncPlugin.kt`, `HealthConnectRationaleActivity.java`, `src/lib/native/health.ts`, `healthPayload.ts`) — first-party write-only plugin (chosen over `@capgo/capacitor-health`, which lacks workout-write support and declares 47 unused Health Connect permissions). Off by default, zero prompts on launch, writes `HKWorkoutActivityTypeTraditionalStrengthTraining` / `EXERCISE_TYPE_STRENGTH_TRAINING` on workout finish with exact start/end timestamps, duration, and `sessionId` deduplication (never reads health data or invents calories/HR).
  7. **Native EXIF-Stripped Progress Photo Camera** (`@capacitor/camera` MIT via `src/lib/native/camera.ts` + `src/screens/body/NativeCameraButtons.tsx`) — captures progress photos with `saveToGallery: false, includeMetadata: false` and feeds every image through `src/lib/photoImage.ts` (canvas re-encode stripping all EXIF/GPS, max `1600 px` JPEG `q=0.82` + `320 px` thumb, Dexie + native durability vault), while Web PWA keeps `<input type="file">` and `camera=()`.
  8. **Opt-in On-Device Voice Set Logging** (`ios/App/App/VoiceSetPlugin.swift`, `android/.../VoiceSetPlugin.java`, `src/lib/voiceSetParser.ts`, `src/lib/native/voice.ts`, `src/screens/live/NativeVoiceSetControl.tsx`) — off by default, requests on-device speech recognition (`requiresOnDeviceRecognition` / `createOnDeviceSpeechRecognizer`) whenever supported, parses natural strength phrasing deterministically (`"185 for 8"`, `"one eighty five for eight"`, `"80 kg for 10"`, `"bodyweight for 12"`, `"same weight for 8"`, `"add 5 for 6"`, warmup/drop/failure tags), and **always** shows a 1-tap confirmation chip before writing to Dexie.
  9. **Native Lifecycle, Hardware Controls & Gestures** (`@capacitor/app`, `@capacitor/status-bar`, `@capacitor/splash-screen`, `src/lib/sheetDrag.ts`, `src/lib/edgeSwipe.ts`, `src/lib/setSwipe.ts`).

## 3. Windows Zero-Mac Build Workflow

- **Bundle ID:** `dev.ghostaistudio.clifts` (neutral reverse-DNS matching `clifts.ghostaistudio.dev`; App Group `group.dev.ghostaistudio.clifts`; URL scheme `clifts://`).
- **Android local/cloud sync:** `npm run cap:android` compiles `dist/` and syncs `android/` cleanly on Windows (all 8 plugins + first-party `RestTimerPlugin`, `HealthSyncPlugin`, and `VoiceSetPlugin` registered in `MainActivity.java`).
- **iOS cloud CI (no Mac required):** Capacitor 9 uses Swift Package Manager (`ios/App/CapApp-SPM/Package.swift`). macOS cloud CI (**Codemagic** `codemagic.yaml`, 500 free M2 min/mo, or **GitHub Actions** `.github/workflows/native-build.yml` on `macos-15`) runs `npm run build:native && npx cap sync ios`, regenerates `ios/App/App.xcodeproj` with both `App` and `LiveActivityWidget` targets via `xcodegen generate --spec ios/App/project.yml --project ios/App`, applies `native/trapeze.yaml`, and builds deterministically.
- **Store cost gates (owner approval required before any spend or submission):**
  - Apple Developer Program: US$99/year (required for TestFlight & App Store).
  - Google Play Console: US$25 one-time (+ 14-day / 12-tester closed test for personal accounts).
  - Unsigned iOS Simulator compile + Android debug APK CI: **$0**.

## 4. Next Track C PR

- **PR #6 (`feature/adaptive-i18n-store-prep`):** Locale-aware `Intl` defaults, tablet/landscape 2-pane shell, VoiceOver/TalkBack audit, Apple Privacy Labels / Google Data Safety / PIPEDA + Law 25 checklist.
