# How Your Data Stays Safe

C' Lifts works offline with **no account, no ads, no analytics, and no cookies**. By default, everything you log stays on your phone. Every statement below matches the code and the in-app [Privacy Policy](src/config/legal.ts#L69-L145).

> **Two honest limits:**
> - **App Lock hides your screen — it does not encrypt your files.** Someone with full access to your phone's files or device backups could still read the saved log ([`AppLockGate.tsx`](src/components/AppLockGate.tsx#L665-L667), [`SECURITY.md`](SECURITY.md#L5-L7)).
> - **Backup files are not encrypted.** Keep exported ZIP, JSON, or CSV backups in a private folder only you can open ([`SettingsSheet.tsx`](src/components/SettingsSheet.tsx#L318)).

## Where Your Data Lives and Goes

```mermaid
flowchart TB
  subgraph PHONE["Stays on your phone (default — offline, no account, no tracking)"]
    direction TB
    LOCK["App & Body Lock (optional)<br/>Face ID, fingerprint, or passcode<br/>Hides the screen · No disk encryption"]
    APP["C' Lifts App<br/>Runs offline · No analytics or cookies<br/>Checks for app updates only when online"]
    CRASH["Crash Report (only on crash)<br/>Error details only · No workout data<br/>Clipboard copy on tap · Never auto-sent"]

    subgraph LOCAL["Saved on this phone"]
      direction TB
      DATA["Workout Log & Settings<br/>Sets, routines, body log, optional<br/>first name & quiet reminder notes"]
      PHOTOS["Progress Photos<br/>Location & camera info stripped<br/>before saving"]
      VAULT["Local Safety Mirror (iOS & Android)<br/>Protects your log if the phone<br/>clears browser storage"]

      DATA -->|"copied locally"| VAULT
      PHOTOS -->|"copied locally"| VAULT
    end

    DELETE["Delete All Data (type DELETE)<br/>Erases your log, photos, caches<br/>and local mirror on this phone"]

    LOCK -.->|"locks app, Body tab & exports"| APP
    APP -->|"saves locally"| DATA
    APP -->|"strips photo info"| PHOTOS
    APP -.->|"if app crashes"| CRASH
    VAULT ~~~ DELETE
    LOCAL ==>|"erased by"| DELETE
  end

  subgraph OPTIN["Optional exports & phone features"]
    direction TB
    BACKUP["Backups & CSV Import<br/>ZIP (with photos), JSON, or CSV you save<br/>Optional folder sync · Not encrypted"]
    HEALTH["Apple Health / Health Connect (app)<br/>Off by default · Saves finished workouts<br/>Never reads health data · May sync via OS"]
    VOICE["Voice Set Logging (app)<br/>Off by default · On-device when available<br/>OS fallback to Apple/Google · Audio not saved"]
  end

  subgraph SERVER["Only things that touch our servers (HTTPS)"]
    direction TB
    SHIELD["Strict Web Protections<br/>Blocks third-party scripts, trackers,<br/>and browser camera, mic & location"]
    REST["Web Rest-Timer Alerts (web, opt-in)<br/>Sends push address, timer & next-set text<br/>Encrypted to your browser · Deleted after firing"]
    FEEDBACK["Send Feedback (only when you tap Send)<br/>Sends topic, message & app version to developer<br/>IP hash kept 10 min for spam control only"]

    SHIELD -->|"web opt-in"| REST
    SHIELD -->|"manual tap"| FEEDBACK
  end

  DELETE ~~~ BACKUP
  DELETE ~~~ HEALTH
  CRASH ~~~ VOICE
  DATA <-->|"export / restore / import"| BACKUP
  PHOTOS -->|"optional in ZIP or Save"| BACKUP
  APP -->|"if turned on"| HEALTH
  APP -->|"when you tap mic"| VOICE

  BACKUP ~~~ SHIELD
  HEALTH ~~~ SHIELD
  VOICE ~~~ SHIELD
  APP -->|"only when opt-in or tapped"| SHIELD

  style LOCK stroke:#10b981,stroke-width:2px
  style APP stroke:#10b981,stroke-width:2px
  style DATA stroke:#10b981,stroke-width:2px
  style PHOTOS stroke:#10b981,stroke-width:2px
  style VAULT stroke:#10b981,stroke-width:2px
  style CRASH stroke:#10b981,stroke-width:2px
  style DELETE stroke:#ef4444,stroke-width:2px
  style BACKUP stroke:#3b82f6,stroke-width:2px
  style HEALTH stroke:#3b82f6,stroke-width:2px
  style VOICE stroke:#3b82f6,stroke-width:2px
  style SHIELD stroke:#f59e0b,stroke-width:2px
  style REST stroke:#f59e0b,stroke-width:2px
  style FEEDBACK stroke:#f59e0b,stroke-width:2px
```

## Plain-English Legend

| Box | What happens with your data | Code proof |
| --- | --- | --- |
| **C' Lifts App** | Works offline with no accounts, cookies, or trackers (`analytics.ts` is local lift math only). On the web, it checks `/sw.js` for app updates when online and caches app files and form clips locally. Native builds bundle everything offline and disable Android cloud Auto Backup. | [`src/lib/analytics.ts`](src/lib/analytics.ts#L1-L173), [`src/lib/launchUpdate.ts`](src/lib/launchUpdate.ts#L70-L195), [`src/lib/swUpdate.ts`](src/lib/swUpdate.ts#L44-L51), [`vite.config.ts`](vite.config.ts#L166-L226), [`capacitor.config.ts`](capacitor.config.ts#L9-L29), [`AndroidManifest.xml`](android/app/src/main/AndroidManifest.xml#L5), [`PrivacyInfo.xcprivacy`](ios/App/App/PrivacyInfo.xcprivacy#L5-L10) |
| **App & Body Lock** | Optional screen lock for the Body tab or whole app (`LockScope`). Uses your phone's Face ID / Touch ID / Biometrics or a 4–6 digit salted passcode hash (with 5-try cooldown). Biometrics never leave the OS, and lock settings stay off exported backups. **Does not encrypt stored files.** | [`src/lib/appLock.ts`](src/lib/appLock.ts#L14-L77), [`src/lib/appLock.ts`](src/lib/appLock.ts#L317-L364), [`src/lib/appLock.ts`](src/lib/appLock.ts#L456-L683), [`src/components/AppLockGate.tsx`](src/components/AppLockGate.tsx#L270-L487), [`src/lib/native/biometric.ts`](src/lib/native/biometric.ts#L86-L143) |
| **Workout Log & Settings** | Saved in your browser's local database (`IndexedDB`), plus small preferences in browser storage. Your optional first name and quiet reminder history (up to 60 notes) stay on your phone, read no location or Wi-Fi, and show reminder notifications locally. | [`src/db/schema.ts`](src/db/schema.ts#L192-L266), [`src/db/settings.ts`](src/db/settings.ts#L22-L67), [`src/lib/momentum.ts`](src/lib/momentum.ts#L1-L6), [`src/screens/today/useNudge.ts`](src/screens/today/useNudge.ts#L120-L122), [`src/lib/notify.ts`](src/lib/notify.ts#L1-L49) |
| **Progress Photos** | Every photo is redrawn on a local canvas before saving, stripping camera EXIF and GPS location data. Stored locally (`progressPhotos` and thumbnail-only `PhotoMeta`) and never saved to your phone's gallery unless you tap **Save to phone**. | [`src/lib/photoImage.ts`](src/lib/photoImage.ts#L4-L59), [`src/db/photos.ts`](src/db/photos.ts#L8-L76), [`src/lib/native/camera.ts`](src/lib/native/camera.ts#L125-L154), [`src/screens/body/PhotoSheets.tsx`](src/screens/body/PhotoSheets.tsx#L160-L171) |
| **Local Safety Mirror** | In the iOS and Android app, a verified copy (checked with SHA-256) of your log, photos, and lock is kept inside the app's private `Application Support/clifts-vault` folder (`VAULT_DIR`) so the phone cannot silently wipe your log under low disk space. | [`src/lib/native/vault.ts`](src/lib/native/vault.ts#L11-L15), [`src/lib/native/vault.ts`](src/lib/native/vault.ts#L228-L435) |
| **Crash Report** | If the app crashes, it builds a short report (`buildCrashLog`) with only the time, app version, browser info, and error stack — zero workout or personal data. Nothing is sent; it only copies to your clipboard if you tap **Copy Sanitized Crash Log**. | [`src/components/crashLog.ts`](src/components/crashLog.ts#L1-L12), [`src/components/ErrorBoundary.tsx`](src/components/ErrorBoundary.tsx#L33-L70) |
| **Delete All Data** | Requires typing `DELETE` (and unlocking first in Settings). Erases your local database, photos, browser storage, offline caches, linked sync handle, service worker, and native vault on this phone. | [`src/db/backup.ts`](src/db/backup.ts#L551-L619), [`src/components/SettingsSheet.tsx`](src/components/SettingsSheet.tsx#L439-L472), [`src/lib/native/vault.ts`](src/lib/native/vault.ts#L438-L456) |
| **Backups & CSV Import** | Export a full ZIP (with EXIF-stripped photos), JSON, or spreadsheet-safe CSV, or opt into saving to a folder you pick (such as iCloud Drive or Google Drive). Restores check file integrity before replacing data. Strong and Hevy CSV imports run 100% locally. **Backup files are not encrypted.** | [`src/db/backup.ts`](src/db/backup.ts#L48-L515), [`src/lib/zip.ts`](src/lib/zip.ts#L7-L44), [`src/lib/backupSync.ts`](src/lib/backupSync.ts#L85-L234), [`src/lib/import/parse.ts`](src/lib/import/parse.ts#L88-L199), [`src/db/importer.ts`](src/db/importer.ts#L67-L222) |
| **Apple Health / Health Connect** | Native app only, off by default (`HEALTH_SYNC_STORAGE_KEY`). Writes completed strength workouts (times, duration, routine name, set count, optional notes) to your phone's health store. Never reads health data, invents calories/heart rate, or sends data to our servers. Your phone may sync it to your Apple or Google account. | [`src/lib/native/health.ts`](src/lib/native/health.ts#L10-L226), [`src/lib/native/healthPayload.ts`](src/lib/native/healthPayload.ts#L26-L56), [`HealthSyncPlugin.swift`](ios/App/App/HealthSyncPlugin.swift#L81-L154), [`HealthSyncPlugin.kt`](android/app/src/main/java/dev/ghostaistudio/clifts/HealthSyncPlugin.kt#L37-L38) |
| **Voice Set Logging** | Native app only, off by default, listens only when you tap the mic on a set. Prefers on-device speech recognition; if unavailable, your phone sends audio to Apple or Google speech recognition. C' Lifts never saves audio and asks for your tap before logging. | [`src/lib/native/voice.ts`](src/lib/native/voice.ts#L9-L200), [`VoiceSetPlugin.swift`](ios/App/App/VoiceSetPlugin.swift#L147-L171), [`VoiceSetPlugin.java`](android/app/src/main/java/dev/ghostaistudio/clifts/VoiceSetPlugin.java#L110-L135), [`NativeVoiceSetControl.tsx`](src/screens/live/NativeVoiceSetControl.tsx#L221-L263) |
| **Strict Web Protections** | Every page, form clip, and API reply sends strict HTTP security headers (`CSP`, `PERMISSIONS_POLICY`, `SECURITY_HEADERS`): only our own scripts and connections are allowed, referrers are stripped, framing is blocked, and browser camera/mic/location access is turned off. | [`functions/_shared/headers.ts`](functions/_shared/headers.ts#L7-L53), [`public/_headers`](public/_headers#L1-L8), [`functions/demos/[file].ts`](functions/demos/%5Bfile%5D.ts#L62-L74) |
| **Web Rest-Timer Alerts** | Web app only, off by default (the iOS & Android app uses 100% on-device notifications and Live Activities with no server). When turned on, our Cloudflare relay holds only your browser's anonymous push address, the countdown (up to 15 min), and the alert text. It deletes all stored data on cancel or right before sending an encrypted alert to Apple/Google/Mozilla/Windows push servers. | [`src/lib/restPush.ts`](src/lib/restPush.ts#L305-L378), [`functions/api/rest-push.ts`](functions/api/rest-push.ts#L98-L250), [`workers/rest-push/src/index.ts`](workers/rest-push/src/index.ts#L121-L180), [`workers/rest-push/src/webpush.ts`](workers/rest-push/src/webpush.ts#L119-L303), [`src/lib/native/restNotifications.ts`](src/lib/native/restNotifications.ts#L215-L305) |
| **Send Feedback** | Sent only when you tap **Send**. Shares three things with the developer's private Discord channel: topic, message, and app version — no name, email, or workout data. For spam limits, the relay stores a one-way salted hash of your IP for 10 minutes, never alongside your message and never logged. | [`src/lib/feedback.ts`](src/lib/feedback.ts#L30-L51), [`src/components/PostWorkout.tsx`](src/components/PostWorkout.tsx#L123-L181), [`functions/api/feedback.ts`](functions/api/feedback.ts#L201-L344) |

## Deleting Your Data

- **On your phone (`Settings → Delete all data`, or from the lock screen):** type `DELETE` to erase every local workout, photo, setting, cache, and native vault file ([`src/db/backup.ts`](src/db/backup.ts#L551-L619)).
- **On the web rest-alert relay:** turning **Rest timer alerts** off or skipping a rest timer cancels and deletes the pending alert immediately; otherwise the relay deletes it as soon as the timer fires (within 15 minutes) ([`workers/rest-push/src/index.ts`](workers/rest-push/src/index.ts#L140-L154)).
- **Copies outside C' Lifts:** already-sent feedback messages stay in the developer's channel (email `privacy@ghostaistudio.dev` to ask for removal), workouts already saved to Apple Health or Health Connect stay there until you remove them, and backup files you saved stay wherever you put them ([`src/config/legal.ts`](src/config/legal.ts#L119-L126)).
