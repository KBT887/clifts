// DRAFT legal text, pending owner review. Founder fills PROVINCE and confirms PRIVACY_EMAIL before launch (spec section 9).
// Changing any text the user agrees to means bumping LEGAL_VERSION so the clickwrap asks again.

export const LEGAL_VERSION = '2026-12-draft-1'
export const LEGAL_IS_DRAFT = true
export const PROVINCE = '[PROVINCE]'
export const PRIVACY_EMAIL = 'privacy@ghostaistudio.dev'

/** Spec section 8, item 3. Exact wording. */
export const CLICKWRAP_SENTENCE = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** Spec section 8, item 4, in plain language. Shown in the clickwrap. */
export const MEDICAL_SUMMARY = [
  "C' Lifts does the maths on your sets and weights. That is information, not medical or physiotherapy advice.",
  'Talk to a doctor before you start a new training program, especially if you have an injury, a heart condition or any other health concern.',
  'Stop immediately if you feel sharp pain, dizziness or anything that feels like an injury.',
]

export type LegalSlug = 'terms' | 'privacy' | 'medical'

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
        body: ['Everything you log stays on your device. You are responsible for keeping backups. Clearing your browser data or deleting the app can erase your log.'],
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
        body: ["C' Lifts has no accounts, no analytics, no ads and no cookies. Your training log never leaves your device unless you export it yourself."],
      },
      {
        heading: 'What is stored, and where',
        body: [
          'Your settings, gym profiles, routines and logged sets are stored in your browser on this device (IndexedDB). Nothing is sent to a server.',
          "The app files are cached on your device so C' Lifts works offline.",
        ],
      },
      {
        heading: 'Exports and deletion',
        body: [
          'You can export a full backup (JSON) or your sets (CSV) at any time from Settings. Where those files go is up to you.',
          "Settings > Delete all data erases everything C' Lifts stored on this device. It cannot be undone.",
        ],
      },
      {
        heading: 'Feedback',
        body: ['If a feedback form is added later, it will be anonymous: no email, no name, no account. This policy will say exactly what it sends.'],
      },
      {
        heading: 'Contact',
        body: [`Privacy questions go to our Privacy Officer at ${PRIVACY_EMAIL}. We follow Canada's Personal Information Protection and Electronic Documents Act (PIPEDA).`],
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
        body: ['Consult a physician before you start or change a training program, especially if you are pregnant, injured, recovering from surgery, or have a heart, blood pressure or joint condition.'],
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
