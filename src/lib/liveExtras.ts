/** Elapsed session time as m:ss, or h:mm:ss from one hour. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const ss = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Spoken form: whole minutes only, so it stays true between ticks. */
export const elapsedLabel = (ms: number): string => {
  const mins = Math.floor(Math.max(0, ms) / 60_000)
  return `Elapsed ${mins} ${mins === 1 ? 'minute' : 'minutes'}`
}
