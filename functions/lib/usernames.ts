// Username validation, reserved-handle policy, and leetspeak-aware profanity filtering
// for shared M6a handles, display names, routine titles, and custom lift labels.

export const USERNAME_MIN_LEN = 3
export const USERNAME_MAX_LEN = 20
export const USERNAME_CHANGE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000
export const USERNAME_RESERVATION_TTL_MS = 90 * 24 * 60 * 60 * 1000

const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{2,19}$/

// Reject ASCII control characters and Unicode bidi overrides.
function isUnsafeCharCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  )
}

function hasUnsafeChars(raw: string): boolean {
  for (let i = 0; i < raw.length; i++) {
    if (isUnsafeCharCode(raw.charCodeAt(i))) return true
  }
  return false
}

function stripUnsafeChars(raw: string): string {
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    if (!isUnsafeCharCode(raw.charCodeAt(i))) out += raw[i]
  }
  return out
}

const RESERVED_HANDLES = new Set([
  'admin',
  'administrator',
  'support',
  'help',
  'clifts',
  'cliftsbykb',
  'kb',
  'ghost',
  'ghostaistudio',
  'theo',
  'tess',
  'coach',
  'official',
  'mod',
  'moderator',
  'staff',
  'team',
  'system',
  'security',
  'privacy',
  'abuse',
  'legal',
  'terms',
  'medical',
  'api',
  'www',
  'app',
  'settings',
  'account',
  'profile',
  'profiles',
  'me',
  'you',
  'null',
  'undefined',
  'founding',
  'member',
  'search',
  'people',
  'friends',
  'follows',
  'feed',
  'crew',
  'log',
  'body',
  'progress',
  'workout',
  'gym',
  'plan',
  'build',
  'lifts',
  'routine',
  'routines',
  'demos',
])

const RESERVED_PREFIXES = ['clifts_', 'admin_', 'mod_', 'staff_', 'official_', 'support_']

// Compact baseline blocklist checked against leetspeak-normalized + collapsed tokens.
const BLOCKED_ROOTS = [
  'fuck',
  'shit',
  'bitch',
  'cunt',
  'dick',
  'cock',
  'pussy',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'kike',
  'chink',
  'spic',
  'tranny',
  'nazi',
  'hitler',
  'rape',
  'rapist',
  'pedo',
  'pedophile',
  'killurself',
  'kys',
]

function foldForModeration(raw: string): string {
  const leet = raw
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/9/g, 'g')
  // Strip non-letters and collapse 3+ repeated characters (e.g. fuuuuck -> fuck).
  const letters = leet.replace(/[^a-z]/g, '')
  return letters.replace(/(.)\1{1,}/g, '$1')
}

export function containsBlockedLanguage(raw: string): boolean {
  const folded = foldForModeration(raw)
  if (!folded) return false
  // Also check raw uncollapsed letters so double-letter words like "nigga" match cleanly.
  const lettersOnly = raw
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z]/g, '')
  return BLOCKED_ROOTS.some((root) => {
    const collapsedRoot = root.replace(/(.)\1{1,}/g, '$1')
    return folded.includes(collapsedRoot) || lettersOnly.includes(root)
  })
}

export function isReservedUsername(lower: string): boolean {
  if (RESERVED_HANDLES.has(lower)) return true
  return RESERVED_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

export interface ParsedUsername {
  username: string
  lower: string
}

/** Validates and normalizes an input handle (optional leading @). Returns null if invalid syntax. */
export function parseUsernameSyntax(raw: unknown): ParsedUsername | null {
  if (typeof raw !== 'string') return null
  if (hasUnsafeChars(raw)) return null
  const stripped = raw.trim().replace(/^@+/, '')
  if (!USERNAME_RE.test(stripped)) return null
  return { username: stripped, lower: stripped.toLowerCase() }
}

/** Normalizes a search prefix (optional leading @, 3..20 ASCII handle chars). */
export function parseSearchPrefix(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (hasUnsafeChars(raw)) return null
  const stripped = raw.trim().replace(/^@+/, '').toLowerCase()
  if (stripped.length < USERNAME_MIN_LEN || stripped.length > USERNAME_MAX_LEN) return null
  if (!/^[a-z][a-z0-9_]*$/.test(stripped)) return null
  return stripped
}

/** Validates display name (1..30 chars, no control/bidi characters, passes moderation filter). */
export function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (hasUnsafeChars(raw)) return null
  const clean = raw.replace(/\s+/g, ' ').trim().slice(0, 30)
  if (!clean) return null
  if (containsBlockedLanguage(clean)) return null
  return clean
}

/** Sanitizes user-authored routine / workout / custom exercise labels before storing in shareable projections. */
export function sanitizeSharedLabel(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const stripped = stripUnsafeChars(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen)
  if (!stripped) return fallback
  if (containsBlockedLanguage(stripped)) return fallback
  return stripped
}
