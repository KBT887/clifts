# C' Lifts — Native Shell Architecture (Capacitor 9)

C' Lifts ships from a single codebase to Web PWA (`npm run build`), iOS (`ios/`), and Android (`android/`) with **zero web entry JS bloat** and **100% offline local asset bundling**.

## 1. Bundle & Web PWA Isolation

- **Web PWA builds (`npm run build`):** `vite.config.ts` defines `__NATIVE_SHELL__ = false`. Vite/Rolldown dead-code eliminates every `@capacitor/*`, `@capgo/*`, `src/lib/native/plugins.ts`, `src/lib/native/biometric.ts`, and `src/lib/native/vault.ts` import. Entry JS, entry CSS, and Workbox precache stay strictly inside `scripts/entry-rules.mjs` budgets (`<= 120 kB` entry JS, `<= 16 kB` CSS, `<= 1,650 kB` / `<= 86` precache entries).
- **Native builds (`npm run build:native`):** sets `CLIFTS_NATIVE=1`, injects `__NATIVE_SHELL__ = true`, bundles all native plugin bridges into `dist/`, and disables Workbox Service Worker registration (`dist/` is packaged directly inside the `.ipa` / `.apk`).

## 2. Apple App Store Guideline 4.2 Compliance

- **Local bundle only:** `capacitor.config.ts` serves `webDir: 'dist'` with **no `server.url`** (verified by automated unit test). The app works completely offline in dead gym signal on first launch.
- **No PWA install prompts inside native apps:** `InstallGuide`, Onboarding's `InstallStep`, Settings' `"Install on your phone"` section, and the Service Worker `UpdateBanner` are all suppressed whenever `isNativeApp()` is true.
- **Genuine native integrations shipped in PR #3:**
  1. **iOS Taptic Engine & Android Haptics** (`@capacitor/haptics` via `src/lib/haptics.ts`) — selection ticks on gestures, impact pulse on set logging, notification pulse on rest expiry and workout completion.
  2. **Native Face ID / Touch ID / Android BiometricPrompt** (`@capgo/capacitor-native-biometric` via `src/lib/native/biometric.ts`) plugged into `setAppLockAdapter()`, backed by `NSFaceIDUsageDescription` (`ios/App/App/Info.plist`) and `USE_BIOMETRIC` (`AndroidManifest.xml`).
  3. **iOS WKWebView Storage Durability Vault** (`@capacitor/filesystem` via `src/lib/native/vault.ts`) — atomically mirrors all Dexie tables and progress photos into `Library/Application Support/clifts-vault/` (excluded from iOS low-disk cache eviction) with SHA-256 verification, `.prev` rollback fallback, automatic cold-boot recovery if WKWebView IndexedDB is ever evicted, and complete erasure on `"Delete all data"`.
  4. **Native Lifecycle & Hardware Controls** (`@capacitor/app`, `@capacitor/status-bar`, `@capacitor/splash-screen`) — privacy curtain + vault flush on background, dark/light status bar theme sync, and Android hardware Back dismissing the topmost `<dialog>` sheet.
  5. **Native-feel Gestures** (shared across Web PWA & Native) — vertical drag-to-dismiss on bottom `<Sheet>` grab handles (`src/lib/sheetDrag.ts`), left-edge swipe-back (`src/lib/edgeSwipe.ts`), and swipe-to-complete on live set rows (`src/lib/setSwipe.ts`).

## 3. Windows Zero-Mac Build Workflow

- **Bundle ID:** `dev.ghostaistudio.clifts` (neutral reverse-DNS matching `clifts.ghostaistudio.dev`; can be updated before creating the first App Store Connect / Play Console app record).
- **Android local/cloud sync:** `npm run cap:android` compiles `dist/` and syncs `android/` cleanly on Windows (all 6 plugins detected).
- **iOS cloud CI (no Mac required):** Capacitor 9 uses Swift Package Manager (`ios/App/CapApp-SPM/Package.swift`). On Windows without Developer Mode, `npx cap sync ios` skips creating SPM symlinks; macOS cloud CI (**Codemagic** `codemagic.yaml`, 500 free M2 min/mo, or **GitHub Actions** `.github/workflows/native-build.yml` on `macos-15`) runs `npm run build:native && npx cap sync ios`, applies `native/trapeze.yaml`, and builds deterministically.
- **Store cost gates (owner approval required before any spend or submission):**
  - Apple Developer Program: US$99/year (required for TestFlight & App Store).
  - Google Play Console: US$25 one-time (+ 14-day / 12-tester closed test for personal accounts).
  - Unsigned iOS Simulator compile + Android debug APK CI: **$0**.

## 4. Next Track C PRs

- **PR #4 (`feature/native-live-activities-notifs`):** `@capacitor/local-notifications` actionable rest alerts + SwiftUI ActivityKit Live Activity & Dynamic Island (`native/ios-project.yml` XcodeGen target) + Android ongoing timer.
- **PR #5 (`feature/native-health-multimodal`):** Apple Health / Health Connect strength session write-back (`@capgo/capacitor-health`), native EXIF-stripped camera capture, opt-in voice set logging.
- **PR #6 (`feature/adaptive-i18n-store-prep`):** Locale-aware `Intl` defaults, tablet/landscape 2-pane shell, VoiceOver/TalkBack audit, Apple Privacy Labels / Google Data Safety / PIPEDA + Law 25 checklist.
