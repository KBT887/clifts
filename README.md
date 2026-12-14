# C' Lifts by KB

A free, offline strength-training log built for iPhone, Android phones, iPads, and tablets (installable today as a web app at [clifts.ghostaistudio.dev](https://clifts.ghostaistudio.dev)). No account, no analytics, no ads. Your data stays on your device.

Inspired by GymMane by InlitX.

## Coming soon

- **iOS App Store & Google Play Store:** Native apps for iPhone, iPad, and Android with Lock Screen and Dynamic Island rest timers, Taptic haptics, Face ID / biometric lock, Apple Health and Health Connect workout sync, EXIF-stripped camera progress photos, and opt-in voice set logging.
- **Optional Online Mode (launching alongside the app stores):** Paid tier adding multi-device cloud sync across your phone and tablet plus **AI coaching with Theo and Tess** grounded in your own workout log — powered by a server-side API so phones never need large model downloads, with zero progress photos sent off-device.
- **Free offline mode stays free:** Core logging, plate math, progression rules, local backups, and form cues remain free, accountless, and 100% offline.

## Develop

```
npm install
npm run dev
npm test
npm run test:e2e
npm run build
```

Stack: React, TypeScript, Vite, Dexie (IndexedDB), as an installable PWA. See `CONTRIBUTING.md` before opening anything.

## Coaching research

The built-in Form cues sheet includes original, inclusive setup details and regressions informed by public fitness instruction. The plan preview also covers strength, hypertrophy, optional fat-loss context and individual adaptation.

The app does not embed YouTube or contact YouTube automatically. Creator videos remain their owners' work; the app uses original paraphrases, not copied transcript text.

## Quiet retention

The app scores, on the device, how likely you are to come back, then leaves at most one calm note a day
and only when it has something true to say. No accounts, no analytics, no location or Wi-Fi. The rules,
the score, the on-device learning and what was deliberately left out of the Duolingo approach are in
[the quiet retention notes](docs/retention.md).

## Licence

Copyright (C) 2026 Kelvin Bonner.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, version 3 of the License. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See `LICENSE` for the full text, or <https://www.gnu.org/licenses/agpl-3.0.html>.

Third-party material (typeface, body illustrations) and excluded project media (animated coach form demos) are listed in `THIRD_PARTY_NOTICES.md`.
