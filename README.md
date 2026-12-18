# C' Lifts by KB

A free strength training log that works offline. Plan a workout, load the bar and log each set on your phone, even in a basement gym with no signal. No account required.

**[Open C' Lifts](https://clifts.ghostaistudio.dev/)** · [How your data stays safe](#how-your-data-stays-safe) · [Install](#install) · [Privacy and backups](#privacy-and-backups) · [Run locally](#run-locally) · [Roadmap](#roadmap)

<p align="center">
  <img src="landing/img/hero.webp" width="30%" alt="Today shows an Upper A workout with five lifts and starting weights.">
  <img src="landing/img/plates.webp" width="30%" alt="Load shows a 45 lb and a 25 lb plate on each side of the bar.">
  <img src="landing/img/set.webp" width="30%" alt="Bench press with the second set up next and the rest timer counting down.">
</p>

## How your data stays safe

C' Lifts works offline with **no account, no ads, no analytics, and no cookies**. By default, everything you log stays on your phone.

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

> **Two honest limits:** App Lock hides your screen from casual view — it does not encrypt stored files. Exported or synced backup files are also not encrypted, so keep them in a private folder.

See **[SECURITY-DATA.md](SECURITY-DATA.md)** for the plain-English legend, deletion details, and exact file-by-file code proof for every box above.

## Your first workout

1. **Plan the day.** Try the sample workout or build a plan around your equipment.
2. **Load the bar.** For a 185 lb bench press on a 45 lb bar, put a 45 and a 25 on each side. The calculator uses the plates you have, in lb or kg, and offers nearby weights if the target is out of reach.
3. **Log the set.** Swipe the row or tap **Log set**. The rest timer starts and shows what comes next. Check **Form** between sets or close the app and resume later.

## Install

Open [clifts.ghostaistudio.dev](https://clifts.ghostaistudio.dev/) while online and let it load once. You can use the web app in your browser or add it to your home screen.

- **iPhone or iPad** — In Safari, tap **Share** → **Add to Home Screen**.
- **Android** — Open the Chrome menu and choose **Install app** or **Add to Home screen**.

## Privacy and backups

Your log and progress photos live in this browser on this device. There are no analytics or trackers. The app lock hides the screen from casual view. It does not encrypt the stored files.

**Before clearing site data or switching phones**, go to **Settings → Export backup (ZIP)**. Keep that file somewhere safe and import it on the new device. You can also export sets as CSV.

If you enable web rest alerts, a relay receives your browser's anonymous push address, the countdown and the notification text, including the lift and next set. It deletes them after the alert fires. Sending feedback shares the message you choose to send.

For the full legend and code references behind the diagram above, read **[SECURITY-DATA.md](SECURITY-DATA.md)**.

## Run locally

Use Node.js 24 and npm, as in [web CI](.github/workflows/web-ci.yml).

```sh
git clone https://github.com/KBT887/clifts.git
cd clifts
npm ci
npm run dev
```

Open the local URL Vite prints. Run these checks from the project root. Browser tests use an installed copy of Google Chrome.

| Command | What it checks |
| --- | --- |
| `npm run lint` | Source code with Oxlint |
| `npm test` | Unit tests with Vitest |
| `npm run build` | TypeScript, the production web build and bundle budgets |
| `npm run test:e2e` | The built app in Playwright |
| `npm run test:landing` | The standalone landing page in Playwright |

### How it works

- **[Web app](src/)** — React, TypeScript and Vite. Dexie stores workouts in IndexedDB. The [native shells](docs/native-shell.md) use Capacitor.
- **[Quiet retention](docs/retention.md)** — An on-device score helps decide when to show a useful note, at most once a day. It uses neither location nor Wi-Fi history.
- **[Form cues](THIRD_PARTY_NOTICES.md#youtube-coaching-research)** — Original setup tips and easier variations draw on public coaching research. Plan previews cover strength, muscle growth and optional fat-loss goals. The app embeds no YouTube videos and makes no automatic requests to YouTube.
- **[Landing page](landing/)** — A separate static site with real app screenshots and self-hosted scroll animations.

## Roadmap

The offline log, plate calculator, progression rules, backups and form cues stay free.

- **iOS and Android store releases** are planned with lock-screen timers, Dynamic Island support, haptics, biometric lock, Apple Health and Health Connect sync, photos with metadata removed and optional voice logging.
- **Optional paid online mode** is planned for multi-device sync and coaching from Theo and Tess based on your training log. The design keeps progress photos on your device and runs the models on a server.

## Feedback

[Report a bug or request a lift](https://github.com/KBT887/clifts/issues) · [Join a discussion](https://github.com/KBT887/clifts/discussions) · [Report a security issue privately](SECURITY.md#reporting-a-problem)

External pull requests are currently closed. See [Contributing](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

Designed and built by Kelvin Bonner. Inspired by GymMane by InlitX.

## Licence

Copyright (C) 2026 Kelvin Bonner.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, version 3 of the License. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. Read the [full licence](LICENSE) or the [GNU AGPL v3](https://www.gnu.org/licenses/agpl-3.0.html).

See [third-party notices](THIRD_PARTY_NOTICES.md) for the typeface, illustrations, GSAP, coaching sources and excluded animated coach demos.
