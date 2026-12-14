// Timestamp-driven rest timer audio chime, haptic buzz, and Screen Wake Lock helpers.

import { hapticNotification } from './haptics'

let audioCtx: AudioContext | null = null

/** Unlock / create Web Audio context inside a user tap gesture so later timer expiry never hits autoplay blocks. */
export function primeRestAudio(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    if (!audioCtx) audioCtx = new Ctor()
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {})
  } catch {
    // Ignore restricted environments.
  }
}

/** Synthesizes a dry, crisp two-tone chime (880 Hz -> 1175 Hz) with zero external audio files. */
export function playRestChime(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    if (!audioCtx) audioCtx = new Ctor()
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {})
    const now = audioCtx.currentTime
    const notes = [
      { freq: 880, start: now, dur: 0.11 },
      { freq: 1174.66, start: now + 0.12, dur: 0.16 },
    ]
    for (const n of notes) {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(n.freq, n.start)
      gain.gain.setValueAtTime(0.0001, n.start)
      gain.gain.exponentialRampToValueAtTime(0.16, n.start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, n.start + n.dur)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.start(n.start)
      osc.stop(n.start + n.dur + 0.02)
    }
  } catch {
    // Never throw from Web Audio failures.
  }
}

/** Tactile rest-done feedback (real iOS Taptic Engine / Android native haptics, with web vibrate fallback). */
export function vibrateRestDone(): void {
  hapticNotification('success')
}

export interface WakeLockHandle {
  release: () => void
}

/** Requests Screen Wake Lock inside a tap gesture; degrades silently where unsupported. */
export async function acquireWakeLock(): Promise<WakeLockHandle | null> {
  try {
    const sentinel = await navigator.wakeLock?.request('screen')
    if (!sentinel) return null
    return {
      release: () => {
        void sentinel.release().catch(() => {})
      },
    }
  } catch {
    return null
  }
}

/** Formats remaining milliseconds as m:ss using ceiling seconds so 0:01 never flashes prematurely to 0:00. */
export function formatRestRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
