// Pure formatters & handle regex for M6a Online UI (lazy online-* chunk only).

export const USERNAME_SYNTAX_RE = /^[A-Za-z][A-Za-z0-9_]{2,19}$/

const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

/** Formats an allowlisted YYYY-MM-DD date string without clock time or timezone shift. */
export function formatDayOnly(dayIso: string): string {
  const m = dayIso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return dayIso
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0)
  return Number.isNaN(d.getTime()) ? dayIso : dayFmt.format(d)
}

/** Formats a working weight in kg or lb cleanly (only rendered when owner enabled showWeightsPublic). */
export function formatSharedWeight(weightKg: number, unit: 'lb' | 'kg'): string {
  if (unit === 'kg') return `${Math.round(weightKg * 2) / 2} kg`
  return `${Math.round(weightKg * 2.20462)} lb`
}
