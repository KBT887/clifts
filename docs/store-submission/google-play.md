# C' Lifts — Google Play Pre-Submission Pack

**Application ID:** `dev.ghostaistudio.clifts`  
**Min / Target SDK:** From `android/variables.gradle` (`minSdk 26` for Health Connect, `targetSdk 36`)  
**Versioning:** Automatically synced from `package.json` (`versionName`) with deterministic `versionCode` (`major*10000 + minor*100 + patch`, overridable via `CLIFTS_VERSION_CODE` env var)  
**Release Shrinker & Alignment:** R8 `minifyEnabled true` + `shrinkResources true` (`android/app/proguard-rules.pro` verified in CI) + `useLegacyPackaging = false` (Android 15+ 16 KB page-size compliant)  
**Cost Gate:** Google Play Console **US$25 one-time** (+ mandatory 14-day / 12-tester closed test for personal accounts created after 13 Nov 2023) — do not enroll or upload without owner confirmation.

---

## 1. Play Store Listing Metadata (Canada Competition Act Compliant)

- **App name (30 chars max):** `C' Lifts`
- **Short description (80 chars max):** `Offline strength log, plate calculator, rest timer & local backups. No account.` (79 chars)
- **Category:** `Health & Fitness`
- **Content rating:** Everyone (IARC questionnaire: no user-to-user chat, no ads, no IAP, no location sharing)
- **Privacy Policy URL:** `https://clifts.ghostaistudio.dev/#/privacy`
- **Support email:** `privacy@ghostaistudio.dev` / GitHub Discussions `https://github.com/KBT887/clifts/discussions`

---

## 2. Google Play Data Safety Form Answers

| Question | Answer | Notes |
|---|---|---|
| Does your app collect or share any of the required user data types? | **Yes (Optional feedback only)** — OR **No** if checking strictly collected personal data (see note below) | C' Lifts collects **zero** analytics, crash reports, device IDs, or workout data. Workouts, measurements, and EXIF-stripped photos stay exclusively on-device. The only network feature C' Lifts itself sends is the optional, user-initiated *"Send feedback"* button (`POST /api/feedback`), which sends the text the user chooses to type (not linked to identity, encrypted in transit over HTTPS, no account). Opt-in voice set logging uses on-device speech recognition when available and otherwise falls back to Google/Apple cloud speech recognition (audio is never recorded or stored by C' Lifts); opt-in Health Connect write-back stores workouts in Health Connect, which may sync through the user's Google account. Disclose *User content / Feedback text* as **Optional**, **App functionality**, **Not shared with third parties**, **Encrypted in transit**. |
| Is all user data encrypted in transit? | **Yes** | HTTPS/TLS only (`https://clifts.ghostaistudio.dev/api/feedback`). |
| Do you provide a way for users to request data deletion? | **Yes (local wipe in-app)** | No accounts exist; *Settings -> Delete all data* erases all local IndexedDB + native vault records immediately. |
| Does your app use Health Connect? | **Yes — Write-only `WRITE_EXERCISE`** | Strictly opt-in (off by default). Zero `READ_*` permissions declared. |

---

## 3. Permissions & Play Policy Declarations

| Permission | Policy Justification |
|---|---|
| `android.permission.health.WRITE_EXERCISE` | Opt-in write-back of completed strength training sessions (`EXERCISE_TYPE_STRENGTH_TRAINING`, start/end time, manual entry metadata). Zero read permissions (`READ_*` blocked by automated test). Backed by `HealthConnectRationaleActivity` handling both `ACTION_SHOW_PERMISSIONS_RATIONALE` and `VIEW_PERMISSION_USAGE`. |
| `android.permission.POST_NOTIFICATIONS` | Ongoing rest timer chronometer with `+15s` and `Skip` actions (`RestTimerPlugin.java`) and rest-complete alert. **Explicitly omits `USE_EXACT_ALARM`** (restricted on Google Play to alarm clocks/calendars; enforced by automated test). |
| `android.permission.RECORD_AUDIO` | Strictly opt-in voice set logging (`VoiceSetPlugin.java`, off by default, requests `createOnDeviceSpeechRecognizer` on API 31+ / `EXTRA_PREFER_OFFLINE`, and falls back to the standard speech recognizer where on-device recognition is unavailable). Never records in background; always requires 1-tap confirmation chip before logging; audio is not stored. |
| `android.permission.USE_BIOMETRIC` | Optional on-device BiometricPrompt lock for Body tab / whole app. |
| `android.permission.VIBRATE` | Haptic rest timer and set-logging pulses. |
| `android:allowBackup="false"` | Prevents unencrypted OS cloud backup of private Body progress photos; backups happen only when the user exports them: unencrypted ZIP or JSON files saved where the user chooses, which the app tells users to keep in a private folder. |
| `<uses-feature android:required="false">` | Camera and microphone are declared optional so Android tablets and Chromebooks remain eligible. |

---

## 4. Signed Release `.aab` Build Steps (Windows / Codemagic, `$0` CI)

1. Generate upload keystore locally once (never commit keystore or passwords to git):
   ```powershell
   keytool -genkeypair -v -keystore clifts-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias clifts-upload
   ```
2. Set environment variables (locally or in Codemagic `clifts_android_signing` encrypted group):
   - `CLIFTS_KEYSTORE_PATH`
   - `CLIFTS_KEYSTORE_PASSWORD`
   - `CLIFTS_KEY_ALIAS`
   - `CLIFTS_KEY_PASSWORD`
   - Optional: `CLIFTS_VERSION_CODE` (strictly increasing integer per Play upload)
3. Build signed App Bundle:
   ```powershell
   npm.cmd run build:native
   npx.cmd cap sync android
   cd android
   .\gradlew.bat bundleRelease
   ```
   Output: `android/app/build/outputs/bundle/release/app-release.aab` (or run Codemagic manual workflow `android-play-release-manual`).

---

## 5. Mandatory 14-Day / 12-Tester Closed Testing Runbook

Personal Google Play accounts created after 13 Nov 2023 must complete a closed test before Production access is unlocked:

1. Upload signed `.aab` to **Testing -> Closed testing** track in Play Console (manual owner upload).
2. Complete Health Connect declaration form (write-only `WRITE_EXERCISE` + link to `https://clifts.ghostaistudio.dev/#/privacy`) and Data Safety form.
3. Recruit at least **12 opted-in Android testers** (aim for 15–18 for buffer so dropouts never reset the 14-day clock).
4. Testers keep the app installed and actively open/test for **14 continuous days** (verify TalkBack, Android text scaling 200%, ongoing chronometer `+15s`/`Skip`, Health Connect write, EXIF-stripped camera, voice confirm chip, tablet landscape 2-pane layout).
5. Answer Google's closed-test production questionnaire accurately with real tester feedback and fixes shipped during the 14 days, then apply for Production access.
