# C' Lifts by KB

A free, offline strength-training log that runs in your browser. No account, no analytics, no ads. Your data stays on your device.

Inspired by GymMane by InlitX.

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

The built-in Form cues sheet includes original, inclusive setup details and regressions informed by public fitness instruction. The plan preview also covers strength, hypertrophy, optional fat-loss context and individual adaptation. Sources, timestamps, limitations and the implementation map are in [the YouTube fitness research report](docs/research/youtube-fitness.md).

The app does not embed YouTube or contact YouTube automatically. Creator videos remain their owners' work; the app uses original paraphrases, not copied transcript text.

## Quiet retention

The app scores, on the device, how likely you are to come back, then leaves at most one calm note a day
and only when it has something true to say. No accounts, no analytics, no location or Wi-Fi. The rules,
the score, the on-device learning and what was deliberately left out of the Duolingo approach are in
[the quiet retention notes](docs/retention.md).

## Licence

Copyright (C) 2026 Kelvin Bonner.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, version 3 of the License. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See `LICENSE` for the full text, or <https://www.gnu.org/licenses/agpl-3.0.html>.

Third-party material (typeface, body illustrations, demo clips) is listed in `THIRD_PARTY_NOTICES.md`. The MoveKit demo clips are not covered by the AGPL.
