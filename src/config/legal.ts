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
          "Everything you log stays on your device. If you turn on Rest timer alerts, or in the native app health sync or voice set logging, the Privacy Policy explains exactly what is sent and where.",
          'You are responsible for keeping backups. Clearing your browser data or deleting the app can erase your log.',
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
          "C' Lifts has no accounts, no ads, no cookies and no personal tracking. Your training log stays on your device.",
          "To plan server capacity, C' Lifts sends one anonymous daily count to Cloudflare (no user or device ID, no IP address stored, no workout data). You can turn it off in Settings.",
          'Apart from the optional features described below, the only other thing that leaves your device is a feedback message, and only when you choose to send one.',
          ...(typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__
            ? [
                "In the iOS and Android app, two optional features you turn on can also reach your phone's own services: voice set logging may send your spoken words to Apple or Google speech recognition when on-device recognition is not available, and a workout you sync may be copied to your Apple or Google account if your phone's health app syncs there. C' Lifts itself does not save or store your audio.",
              ]
            : [
                "If you opt in to Rest timer alerts, your browser's anonymous push address, the countdown and the alert's text (the lift name and your next set) are sent to our Cloudflare relay solely to deliver the timer alert, and deleted immediately after it fires (no account, no workout history stored).",
              ]),
        ],
      },
      {
        heading: 'What is stored, and where',
        body: [
          'Your settings, gym profiles, routines, logged sets, body weight, height, measurements and progress photos are stored in your browser on this device (IndexedDB). Nothing in it is sent to a server by C\' Lifts.',
          'Progress photos stay on this device unless you choose to include them in a full ZIP backup or synced folder you save yourself.',
          "If you turn on App Lock, biometric checks run on-device through your operating system. C' Lifts stores only a local passkey ID or salted passcode hash on this device and never reads or transmits biometric data.",
          'App Lock hides the app when you hand over your phone. It does not encrypt the log already stored on the device, so anyone with full access to this device or its backups can still read that log.',
          'Your first name is optional. If you add one, it stays on this device and is used only to greet you.',
          "The app keeps a short local record of the notes it showed you and what you did next, so it can stay quiet when you ignore them. It is never sent anywhere, and no location, Wi-Fi or device identifier is read.", 
          "The app files are cached on your device so C' Lifts works offline.",
        ],
      },
      {
        heading: 'Backups and exports',
        body: ['You can export a full backup (ZIP with compressed progress photos, or JSON) or your sets (CSV) at any time from Settings, or opt into saving backups to a local, iCloud Drive, or Google Drive folder you pick. Where the file goes after that is up to you.'],
      },
      ...(typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__
        ? [
            {
              heading: 'Apple Health, Health Connect, camera, and voice (native app)',
              body: [
                "Apple Health (iOS) and Health Connect (Android) sync are off by default. If you turn sync on in Settings, C' Lifts writes only completed strength workouts (start time, end time, duration, routine title, set count, and your workout notes if you added any) to the health store on this device. C' Lifts never reads health data, never invents calories or heart rate, and never sends health data to any server. A workout you already saved stays in your health app until you delete it there, even if you delete your C' Lifts data.",
                "When you take or pick a progress photo with the native camera, C' Lifts re-encodes the image locally on this device to remove EXIF metadata (including GPS location) before saving it in your device log and local durability vault. Photos are not saved to your system gallery unless you tap Save to phone.",
                "Voice set logging is off by default and listens only after you tap the microphone on an active set. C' Lifts asks your phone to use on-device speech recognition when it is available; when it is not, your spoken words are sent to Apple or Google speech recognition to be turned into text. C' Lifts does not save or store the audio itself, parses weight and reps locally, and always asks for your tap to confirm before logging.",
              ],
            },
          ]
        : []),
      {
        heading: 'Anonymous user count',
        body: [
          "To know how many people use C' Lifts and plan server capacity, the app (and the landing page) sends at most one anonymous count per UTC day to a Cloudflare Pages Function.",
          'What is sent: whether this is a first open on this browser/app, whether it is the first open this UTC day, week, or month, and the platform type (installed web app, browser, iOS, or Android).',
          'What is never sent or stored: no account, no user or device identifier, no cookies, no workout, body, or photo data, and no IP address is stored in the database. For spam prevention, an ephemeral random hash exists only briefly in server memory.',
          'Only aggregate integer totals are stored in Cloudflare D1 (global/US infrastructure, currently East North America). To stop the app from sending this count, turn off Anonymous user count under Settings > Your data.',
        ],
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
        heading: 'Deleting your data',
        body: [
          "Settings > Delete all data erases everything C' Lifts stored on this device. It cannot be undone, so export a backup first if you want one.",
          'Because the developer holds no copy of your log, there is nothing else to delete. Workouts you already saved to Apple Health or Health Connect stay in your health app until you delete them there.',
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
