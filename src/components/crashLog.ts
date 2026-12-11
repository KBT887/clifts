/** Error and environment only: no settings, no database contents, no network. Spec section 5, "Local Crash Reporting". */
export function buildCrashLog(error: unknown, componentStack: string | null | undefined, appVersion: string, userAgent: string, now = new Date()): string {
  const e = error instanceof Error ? error : new Error(String(error))
  return [
    `C' Lifts crash log`,
    `Time: ${now.toISOString()}`,
    `App version: ${appVersion}`,
    `Browser: ${userAgent}`,
    `Error: ${e.name}: ${e.message.slice(0, 300)}`,
    `Component stack:${(componentStack ?? '').slice(0, 2000)}`,
  ].join('\n')
}
