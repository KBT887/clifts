# Contributing to C' Lifts by KB

Thanks for looking. This is a solo project for now.

## Pull requests

External pull requests are closed during solo v1, until a Contributor License Agreement (CLA) is in place in v2. Please do not spend time on one.

## Issues are welcome

- Bug reports: what you did, what you expected, what happened, your device and browser.
- Feature ideas.
- Lift requests: the lift's name and the equipment it uses.

Questions and longer ideas go in [Discussions](https://github.com/KBT887/clifts/discussions). Security problems: see `SECURITY.md`. Everyone here follows the `CODE_OF_CONDUCT.md`.

## Run it

```
npm install
npm test            # unit tests (Vitest)
npm run test:e2e    # browser tests (Playwright)
npm run build       # type check, build, bundle-size check
```

## Rules for the code

- Clean room. Do not copy code, database schemas, exercise texts or SVGs from other apps, especially GymMane (GPL-3.0). Ideas are free; their expression is not. Research-informed exercise coaching must be original paraphrase with a documented source and limitations; do not paste transcript text or copy creator branding.
- No analytics, trackers, cookies or third-party requests, ever. The only network calls are the feedback message a user chooses to send and the opt-in rest-alert relay.

The code is licensed under the GNU Affero General Public License v3.0 (see `LICENSE`).
