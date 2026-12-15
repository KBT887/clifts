# C' Lifts — Store & Canadian Law Pre-Submission Checklist

**Prepared:** 14 Dec 2026 (against `v2.0.19` offline native + Web PWA build)  
**Scope:** Drafting & technical readiness checklist — **not legal or tax advice**. Flag a Canadian lawyer before shipping any paid subscription, user accounts, or public user-generated photo features (Milestone 6).

---

## 1. Both Stores

- [x] **Public Privacy Policy URL linked inside the app and in store listings:** `https://clifts.ghostaistudio.dev/#/privacy` (`src/config/legal.ts`, linked in Settings, Onboarding clickwrap, and Android `HealthConnectRationaleActivity`).
- [x] **Apple Privacy Manifest & Privacy Nutrition Labels prepared:** `ios/App/App/PrivacyInfo.xcprivacy` + `ios/App/LiveActivityWidget/PrivacyInfo.xcprivacy` bundled and verified in CI; App Store Connect questionnaire answers documented in [apple-app-store.md](apple-app-store.md).
- [x] **Google Play Data Safety form & Health Connect declaration prepared:** Answers and write-only `WRITE_EXERCISE` justification documented in [google-play.md](google-play.md).
- [x] **In-app account deletion:** **N/A for offline v2.0** (zero user accounts exist; *Settings -> Delete all data* immediately erases all local Dexie tables, progress photos, and native durability vault files). Mandatory in-app account + server deletion is gated on Milestone 6.
- [x] **Developer account ownership:** App will be published strictly under Kelvin Bonner's own Apple Developer and Google Play accounts (never third-party or shared accounts).

---

## 2. Subscriptions & Payments

- [x] **Paywall disclosures (Apple Guideline 3.1.2 / Google Play subscription policy):** **N/A for v2.0** — C' Lifts is 100% free with zero in-app purchases or subscriptions.
- [x] **Restore purchases:** **N/A for v2.0** (no paid entitlements).
- [x] **Ontario Consumer Protection Act, 2002 / 2023 internet-agreement rules:** **N/A for free v2.0** (no consumer sale / paid contract). Re-verify Ontario CPA 2023 proclamation status on e-Laws before adding any paid tier.
- [x] **GST/HST on store sales:** **N/A for free v2.0** (zero revenue; Apple/Google collect/remit on future store sales under 2021 digital-economy rules; confirm personal registration threshold with an accountant before monetizing).

---

## 3. Canadian Privacy (PIPEDA & Quebec Law 25)

- [x] **PIPEDA meaningful & express consent:**
  - Clickwrap acceptance (`LEGAL_VERSION = '2026-12-14'` on Web PWA; `'2026-12-14-native-1'` on Native) required before saving personal training data.
  - Sensitive features (Apple Health / Health Connect write-back, Face ID / passcode lock, voice set logging, feedback submission) are strictly **opt-in and off by default** with clear plain-language purpose statements.
  - Named privacy contact published in policy and Settings: `privacy@ghostaistudio.dev`.
  - Data minimization: zero analytics, zero telemetry, zero advertising IDs, EXIF/GPS stripped from progress photos locally.
- [ ] **Quebec Law 25 decision (owner check before Canada-wide store launch):**
  - Offline v2.0 stores all workout/body/photo data solely on the user's device; only optional user-submitted feedback crosses Cloudflare Pages Functions -> Discord webhook (US infrastructure).
  - Before promoting heavily in Quebec or launching Milestone 6 accounts/cloud sync: confirm named Privacy Officer details in Privacy Policy, provide a French-language policy if targeting Quebec consumers, and complete a Privacy Impact Assessment (PIA) for any cross-border cloud storage (Clerk / Cloudflare D1 / R2) with lawyer review.
- [x] **Data location & processors listed in Privacy Policy:** `src/config/legal.ts` discloses Cloudflare Pages hosting, the `/api/feedback` relay (salted daily IP hash in KV with 10-minute TTL, Discord delivery), and local-only storage for workouts, photos, and Health write-back, plus voice parsing that uses on-device speech recognition whenever available (cloud speech fallback noted in policy).

---

## 4. Commercial Electronic Messages (CASL)

- [x] **Commercial push / email consent:** **N/A for commercial messaging** — C' Lifts sends **zero** marketing emails, SMS, or remote push notifications. All local notifications (rest timer alerts and optional local training-rhythm nudges) are strictly local on-device reminders that are opt-in and toggleable in one tap in Settings.

---

## 5. Accessibility (WCAG 2.2 AA / AODA / Apple Accessibility Nutrition Labels)

- [x] **Dynamic Type & 200% text resize (WCAG 1.4.4 / 1.4.10):** Root `rem` scale in `src/index.css`, iOS `UIContentSizeCategory` bridge in `CapacitorView.swift`, `min-h-*` rows, zero horizontal overflow verified at `320 px` and `200%` text size.
- [x] **Keyboard, focus, and screen-reader semantics:** Native controls, `<dialog>` focus traps, Skip-to-content link, tab `document.title` updates, visible `:focus-visible` outlines, `@media (forced-colors: active)` borders, `prefers-reduced-motion` fallbacks, and accessible labels verified by Playwright E2E (`e2e/adaptive-a11y-i18n.e2e.ts`).
- [ ] **Physical-device VoiceOver & TalkBack pass:** Complete one manual walk on real iPhone (VoiceOver) and real Android phone (TalkBack) during TestFlight / Play closed beta before ticking the VoiceOver label in App Store Connect.
- [x] **AODA note:** Applies to Ontario organizations with 50+ employees; meeting WCAG 2.2 AA proactively exceeds the baseline.

---

## 6. Advertising & Store Claims (Competition Act)

- [x] **No unverified claims:** Store copy in [apple-app-store.md](apple-app-store.md) and [google-play.md](google-play.md) avoids `"best"`, `"#1"`, or unsubstantiated fitness-outcome promises and describes only verifiable app features.

---

## 7. Pre-Submission Owner Sign-Off Gates

- [ ] Review `LEGAL_VERSION` (`2026-12-14` Web / `2026-12-14-native-1` Native) and Privacy Policy wording.
- [ ] Approve Apple Developer Program spend (**US$99/yr**) and Google Play Console spend (**US$25 once**).
- [ ] Complete TestFlight 10-tester beta and Google Play 14-day / 12-tester closed test before pressing submit.
