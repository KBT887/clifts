// v1 legal text: Ontario governing law and privacy@ghostaistudio.dev confirmed by Kelvin (11 Dec 2026).
// Changing any text the user agrees to means bumping LEGAL_VERSION so the clickwrap asks again.

import { LEGAL_VERSION, type LegalSlug } from './legalVersion'

export { LEGAL_VERSION, type LegalSlug }
export const LEGAL_IS_DRAFT = false
export const PROVINCE = 'Ontario'
export const PRIVACY_EMAIL = 'privacy@ghostaistudio.dev'

/** Spec section 8, item 3. Exact wording. */
export const CLICKWRAP_SENTENCE = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** Spec section 8, item 4, in plain language. Shown in the clickwrap. */
export const MEDICAL_SUMMARY = [
  "C' Lifts does the maths on your sets and weights. That is information, not medical or physiotherapy advice.",
  'Talk to a doctor before you start a new training program, especially if you have an injury, a heart condition or any other health concern.',
  'Stop immediately if you feel sharp pain, dizziness or anything that feels like an injury.',
]

export interface LegalDoc {
  title: string
  sections: { heading: string; body: string[] }[]
}

export const LEGAL_DOCS: Record<LegalSlug, LegalDoc> = {
  terms: {
    title: 'Terms of Use',
    sections: [
      {
        heading: "Who can use C' Lifts",
        body: ['You must be 18 or older. By starting a workout or importing data you accept these terms, the Privacy Policy and the Medical Disclaimer.'],
      },
      {
        heading: "What C' Lifts is",
        body: [
          "C' Lifts by KB is a free, open-source strength training log that runs in your browser. It suggests weights and reps from simple, published rules.",
          'Those suggestions are calculations for information only. You decide what you lift, and you train at your own risk. Read the Medical Disclaimer.',
        ],
      },
      {
        heading: 'Your data',
        body: [
          'By default, everything you log stays on your device. You are responsible for keeping backups. Clearing your browser data or deleting the app can erase your local log.',
          'Optional accounts and cloud sync (Online Mode) are strictly opt-in. Offline logging stays free forever. Founding Member spots (#1 to #10,000, assigned in order by our server counter and never reissued after deletion) include lifetime cloud sync and access to the Crew Feed and consistency rankings.',
        ],
      },
      {
        heading: 'Feedback you send',
        body: ["If you send feedback, you choose what to write. Do not include health or personal details. C' Lifts may use what you send to improve the app, and is under no duty to reply."],
      },
      {
        heading: 'No warranty',
        body: [
          "C' Lifts is provided as is, without warranty of any kind. To the extent the law allows, the authors are not liable for any injury, loss of data or other damage that comes from using it.",
          'The source code is licensed under the GNU Affero General Public License, version 3.',
        ],
      },
      {
        heading: 'Governing law',
        body: [`These terms are governed by the laws of ${PROVINCE}, Canada, and the federal laws of Canada that apply there.`],
      },
      {
        heading: 'Changes',
        body: ["If these terms change, C' Lifts will ask you to accept the new version before your next workout."],
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      {
        heading: 'The short version',
        body: [
          "Without an account, C' Lifts has no analytics, no ads, no trackers and no cookies. Your training log stays on your device.",
          'Nothing leaves your device unless you choose to send feedback or explicitly opt into an optional account and cloud sync.',
        ],
      },
      {
        heading: 'What is stored, and where',
        body: [
          'Your settings, gym profiles, routines, logged sets, body weight, height, measurements and progress photos are stored in your browser on this device (IndexedDB). Nothing in it is sent to a server.',
          'Progress photos are kept only on this device and are not part of the backup file.',
          'Your first name is optional. If you add one, it stays on this device and is used only to greet you.',
          "The app keeps a short local record of the notes it showed you and what you did next, so it can stay quiet when you ignore them. It is never sent anywhere, and no location, Wi-Fi or device identifier is read.", 
          "The app files are cached on your device so C' Lifts works offline.",
        ],
      },
      {
        heading: 'Backups and exports',
        body: ['You can export a full backup (JSON) or your sets (CSV) at any time from Settings. The file is saved on your device, and where it goes after that is up to you.'],
      },
      {
        heading: 'Feedback you choose to send',
        body: [
          'When you tap send, C\' Lifts sends three things: the category you picked, your message, and the app version. It goes to the developer\'s private Discord or GitHub channel through a small relay (a Cloudflare Pages Function). Nothing else is attached: no name, no email, no account, no workout data.',
          "To stop spam, the relay turns your IP address into a salted one-way hash and keeps that hash for about 10 minutes. The hash cannot be turned back into your address and is never stored with your message.",
          'Do not put personal or health details in a feedback message. You can delete your data on this device at any time, but a message you have already sent cannot be recalled from the developer\'s channel; ask the Privacy Officer to remove it.',
        ],
      },
      {
        heading: 'Optional account, @usernames, cloud sync and Crew Feed (draft for M6a)',
        body: [
          'Accounts and cloud sync are completely optional and off by default. Turning on cloud sync requires a separate opt-in checkbox. New accounts default to Private.',
          'Sign-in is handled by Clerk (US-hosted identity processing; subject to foreign lawful access requests). Clerk scripts are loaded only when you choose to sign in or keep an active account.',
          'When cloud sync is turned on, your @username, display name, membership number, follow relationships, workout routines, workout completion summaries (day only, never clock time, notes, or gym names), and private workout log snapshots are stored in Cloudflare D1 so you can sync across devices.',
          'Private accounts appear in search only on an exact full @username match and show zero routine or workout data until you approve a follow request. Public accounts can be found and viewed only by signed-in C\' Lifts members (never indexed by search engines). Switching from Public to Private revokes followers who followed while you were Public.',
          'Lift weights are hidden by default. If you turn on "Show lift weights", working weights appear on shared workout summaries; turning it off immediately erases those shared weight summaries. Body measurements and progress photos always remain on this device only.',
          'You can block or report any account from their profile or the Feed > People menu. Blocking conceals both accounts from each other and severs follows in both directions.',
        ],
      },
      {
        heading: 'Deleting your data',
        body: [
          "Settings > Delete all data erases everything C' Lifts stored on this device. It cannot be undone, so export a backup first if you want one.",
          'If you created an optional account, Settings > Account & sync > Delete account & cloud data permanently deletes your cloud workouts, routines, follows, and Clerk account. One-way anonymized hashes are kept in an erasure ledger and 90-day handle cooldown so deleted member numbers are never reissued and deleted handles cannot be immediately impersonated.',
        ],
      },
      {
        heading: 'Children',
        body: ["C' Lifts is for people 18 and older. It is not meant for children, and we do not knowingly collect anything from them."],
      },
      {
        heading: 'Email and CASL',
        body: ["C' Lifts does not collect your email address and has no mailing list, so it sends no commercial electronic messages under Canada's Anti-Spam Legislation (CASL)."],
      },
      {
        heading: 'Contact and changes',
        body: [
          `Privacy questions, access requests and complaints go to our Privacy Officer at ${PRIVACY_EMAIL}. We follow Canada's Personal Information Protection and Electronic Documents Act (PIPEDA).`,
          "If this policy changes, C' Lifts will ask you to accept the new version before your next workout.",
        ],
      },
    ],
  },
  medical: {
    title: 'Medical Disclaimer',
    sections: [
      {
        heading: 'Not medical advice',
        body: [
          "C' Lifts provides automated mathematical calculations, such as suggested weights, reps and weekly set counts, for informational use only.",
          'It is not medical, physiotherapy or other professional health advice, and it does not know your health, injuries or limits.',
        ],
      },
      {
        heading: 'Check with a professional',
        body: [
          'Consult a physician before you start or change a training program, especially if you are pregnant, injured, recovering from surgery, or have a heart, blood pressure or joint condition.',
          "Suggested weights, reps, sets and rest times, and the plate and muscle-map views, are general guides. They do not replace a coach, doctor or physiotherapist who knows you.",
        ],
      },
      {
        heading: 'Stop when something is wrong',
        body: ['Stop immediately if you feel sharp pain, dizziness, chest pain, shortness of breath or any sign of injury, and get medical help if it does not pass.'],
      },
      {
        heading: 'Assumption of risk',
        body: ["Strength training carries a risk of injury. By using C' Lifts you accept that risk and agree that you are responsible for how you train."],
      },
    ],
  },
}
