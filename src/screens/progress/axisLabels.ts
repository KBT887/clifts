const DAY_MS = 86_400_000
/** A span this short labels its ends with the day of the month; a longer one with the month and year. */
const SHORT_SPAN_DAYS = 92
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const longDate = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' })

/** Axis end labels for the first and last point: "Dec 2" to "Dec 30" for short spans, "Jan 2026" to "Dec 2026" for long ones. */
export function axisLabels(t0: number, t1: number): [string, string] {
  const fmt = t1 - t0 <= SHORT_SPAN_DAYS * DAY_MS ? shortDate : longDate
  return [fmt.format(t0), fmt.format(t1)]
}

