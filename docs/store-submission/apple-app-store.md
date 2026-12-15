# C' Lifts — Apple App Store Pre-Submission Pack

**Bundle ID:** `dev.ghostaistudio.clifts`  
**Widget Extension ID:** `dev.ghostaistudio.clifts.LiveActivityWidget`  
**App Group:** `group.dev.ghostaistudio.clifts`  
**URL Scheme:** `clifts://`  
**Minimum OS:** iOS 16.0 (`LiveActivityWidget`: iOS 16.2)  
**Target Devices:** iPhone & iPad (`TARGETED_DEVICE_FAMILY: "1,2"` — adaptive 2-pane layout on iPad / landscape `>= 960 px`)  
**Export Compliance:** `ITSAppUsesNonExemptEncryption = false` (standard OS HTTPS + local WebCrypto/Keychain only)  
**Cost Gate:** Apple Developer Program **US$99/year** — do not enroll or submit without owner confirmation.

---

## 1. App Store Connect Metadata (Canada Competition Act Compliant)

No unverified superlatives (`#1`, `best`, `fastest`) or body/result promises.

- **Name (30 chars max):** `C' Lifts`
- **Subtitle (30 chars max):** `Offline Strength & Plate Log` (28 chars)
- **Category:** Primary `Health & Fitness`, Secondary `Utilities`
- **Price:** Free (no in-app purchases, no ads, no accounts required)
- **Privacy Policy URL:** `https://clifts.ghostaistudio.dev/#/privacy`
- **Support URL:** `https://github.com/KBT887/clifts/discussions`
- **Marketing URL:** `https://clifts.ghostaistudio.dev`
- **Promotional Text (170 chars max):**
  > Offline strength training log with live barbell plate loading, rest timer Live Activities, and local backups. No account, no trackers, your data stays on your device.
- **Description:**
  > C' Lifts is an offline strength training log built for basement gyms, spotty reception, and lifters who want their data on their own phone.
  >
  > - **Plate stack is the calculator:** See the exact bumper plates to load on your bar based on your gym's bar weight and plate inventory.
  > - **Automatic double progression:** Log working sets in one tap; C' Lifts tracks rep ranges, warm-up ramps, multi-week training blocks with planned easy weeks, and optional "Reps left" notes.
  > - **Rest timer on Lock Screen & Dynamic Island:** ActivityKit Live Activities and scheduled local notifications keep your rest countdown visible and audible when your phone is locked, with +15s and Skip actions.
  > - **Private Body log & EXIF-stripped progress photos:** Track weight, height, measurements, and side-by-side photos with EXIF/GPS metadata stripped locally. Protect the Body tab or the whole app with Face ID / Touch ID and a local passcode.
  > - **Opt-in Apple Health write-back:** Optionally save completed strength sessions (start/end time and duration) to Apple Health. Off by default; never reads your Health data.
  > - **Opt-in voice set logging:** Tap the mic to speak weight and reps ("185 for 8") and review a one-tap confirmation chip before anything is saved. Uses on-device speech recognition when your phone supports it; otherwise Apple speech recognition turns the words into text. C' Lifts never stores the audio.
  > - **Own your history:** Import CSV workouts from Strong or Hevy, export full photo-inclusive ZIP backups or CSVs anytime, and wipe everything in one action.
  >
  > No account. No analytics SDKs. Open-source (AGPL-3.0).

---

## 2. Privacy Manifest (`PrivacyInfo.xcprivacy`) & App Privacy Nutrition Labels

### Bundled Manifests (Verified in CI)
- `ios/App/App/PrivacyInfo.xcprivacy`:
  - `NSPrivacyTracking`: `false`
  - `NSPrivacyTrackingDomains`: `[]`
  - `NSPrivacyCollectedDataTypes`: `[]`
  - `NSPrivacyAccessedAPITypes`:
    - `NSPrivacyAccessedAPICategoryUserDefaults` — Reason `CA92.1` (local app preferences)
    - `NSPrivacyAccessedAPICategoryFileTimestamp` — Reason `C617.1` (local `Library/Application Support/clifts-vault` atomic durability vault)
- `ios/App/LiveActivityWidget/PrivacyInfo.xcprivacy`:
  - `NSPrivacyTracking`: `false`, `NSPrivacyCollectedDataTypes`: `[]`, `NSPrivacyAccessedAPITypes`: `[]`

### App Store Connect "App Privacy" Questionnaire Answers
- **Do you or your third-party partners collect data from this app?**
  - **Core training log, body log, photos, Apple Health, camera, text output of voice logging:** **Not collected** by the developer (stored on-device; zero analytics/crash/ad SDKs). Voice audio is processed on-device when supported; if not, the spoken words go to Apple speech recognition to be converted to text — C' Lifts never stores or transmits the audio itself. Workouts you sync to Apple Health may also be copied to iCloud by your own Health settings.
  - **Optional in-app Feedback sheet ("Send feedback"):** User-initiated **Other User Content** (optional text message typed and sent by the user to `https://clifts.ghostaistudio.dev/api/feedback`, forwarded to the developer's private feedback channel; not linked to identity, not used for tracking). Declare **Other User Content** -> *App Functionality*, *Not Linked to You*, *Not Used for Tracking* — OR verify Apple's "Optional User-Submitted Feedback" disclosure rule at submission time.
- **HealthKit Compliance (Guideline 27 / 5.1.3):** Health data is **write-only** (`read: []`), opt-in, off by default, never used for advertising/marketing/data broking, and never sent off-device.

---

## 3. Apple Accessibility Nutrition Labels (Verified in PR #6)

Only check labels backed by verified automated & manual checks:

| Nutrition Label | Status | Verified Implementation |
|---|---|---|
| **VoiceOver** | Ready (verify on physical iPhone before ticking) | Native `<button>`, `<dialog>` focus traps, descriptive `aria-label` on all icon buttons, `aria-live="polite"` / `role="status"` announcements, Skip-to-content link, tab `document.title` sync. |
| **Larger Text (Dynamic Type)** | Ready | Root `rem` typography scale in `src/index.css` + `CliftsBridgeViewController` `UIContentSizeCategory.didChangeNotification` / `UIFontMetrics.default.scaledValue(for: 16)` bridge (`14–32 px`), `min-h-*` rows verified at 200% zoom with 0 horizontal overflow. |
| **Dark Interface** | Ready | Native Studio Glass Dark Rubber Floor theme (default) + Light Concrete theme + System follow. |
| **Differentiate Without Color Alone** | Ready | Checkmarks, labels, numeric targets, borders, and `@media (forced-colors: active)` outlines accompany all colour indicators. |
| **Sufficient Contrast** | Ready | WCAG 2.2 AA contrast verified across Dark & Light tokens (`#141517` on Liquid Chalk `13.66:1`, `#F6F6F4` on Obsidian `13.45:1`, Emerald progress >= `3.86:1` / `6.59:1`). |
| **Reduced Motion** | Ready | Complete `@media (prefers-reduced-motion: reduce)` fallbacks across welcome intro, sheets, swipe-back, streaks, toasts, and form demos (still poster frame). |
| **Captions / Audio Descriptions** | N/A | Silent animated form loops (no spoken audio tracks). |

---

## 4. App Review Notes (Guideline 4.2 Minimum Functionality)

Paste into **App Review Information -> Notes** (no demo login required — zero accounts):

> C' Lifts requires no account or login. All app code and assets are bundled locally inside the binary (zero remote web wrapper) so the app works completely offline.
>
> **Native iOS integrations to test:**
> 1. **ActivityKit Live Activity & Dynamic Island + Local Notifications:** Tap *Try the sample day* -> *Start workout* -> accept the disclaimer -> tap *Log set 1*. A rest countdown starts and posts an ActivityKit Live Activity to the Lock Screen and Dynamic Island with working *+15s* and *Skip* deep-link buttons (`clifts://rest/add15`, `clifts://rest/skip`) plus an OS rest-complete alert if the app is backgrounded.
> 2. **Taptic Engine Haptics:** Tactile feedback on set logging, tab switches, sheet swipe-to-dismiss, and rest timer completion.
> 3. **Face ID / Touch ID Lock:** Open *Settings* (top-right icon on Workout) -> *Privacy & Lock* to lock the Body tab or whole app with native Face ID / Touch ID + local passcode fallback.
> 4. **Apple Health Write-Back (Opt-in):** Open *Settings* -> *Apple Health* (off by default) -> toggle on -> grant write-only workout permission -> finish a workout to write a `Traditional Strength Training` workout session with exact timestamps.
> 5. **Native EXIF-Stripped Camera:** Open *Body* -> *Measurements* -> *Progress photos* -> *Take photo* (or *Choose photo*). EXIF and GPS metadata are stripped locally before saving.
> 6. **Opt-in On-Device Voice Set Logging:** Open *Settings* -> *Voice set logging* -> toggle on -> return to an active workout -> tap the mic button on the active set row and say *"185 for 8"*. A one-tap confirmation chip previews the parsed set before anything is logged.
> 7. **iOS Durability Vault:** Logged workouts and photos are atomically mirrored to `Library/Application Support/clifts-vault` so low-disk cache eviction cannot wipe training history.

---

## 5. TestFlight External Beta Checklist (10 Testers)

1. Enroll Apple Developer account (owner action, US$99/yr) and create App ID `dev.ghostaistudio.clifts` + `dev.ghostaistudio.clifts.LiveActivityWidget` with App Group `group.dev.ghostaistudio.clifts` & HealthKit capability.
2. Connect App Store Connect API key (`clifts_asc_key`) in Codemagic and run manual workflow `ios-testflight-manual` (`codemagic.yaml`).
3. Verify `.ipa` passes App Store Connect upload checks (PrivacyInfo, arm64, export compliance, icons).
4. Test on physical iPhone: VoiceOver walk, Dynamic Type 200%, Dynamic Island `+15s`/`Skip`, Face ID lock, Apple Health write, EXIF-stripped photo capture, and voice confirmation chip.
5. Invite 10 external TestFlight testers (first external build goes through Apple Beta App Review); log and resolve any blockers before App Store submission.
