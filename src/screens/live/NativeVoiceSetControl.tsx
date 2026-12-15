// Opt-in tap-to-speak voice set logging control + mandatory 1-tap confirmation chip for the active set row.
// Lazy-loaded strictly behind __NATIVE_SHELL__ === true (0 B in Web PWA builds).
// NEVER mutates Dexie automatically — always presents parsed weight × reps for explicit 1-tap confirmation.

import { useEffect, useRef, useState } from 'react'
import type { DraftSet, Exercise, SetType } from '../../db/schema'
import { hapticSelection } from '../../lib/haptics'
import {
  getVoiceDriver,
  isVoiceLoggingEnabled,
  VOICE_PREF_CHANGE_EVENT,
  type VoiceListeningState,
} from '../../lib/native/voice'
import { isTimedLift } from '../../lib/timed'
import type { Unit } from '../../lib/units'
import { parseVoiceSet, type VoiceSetParseResult } from '../../lib/voiceSetParser'

export interface VoiceSetConfirmPayload {
  weight: number
  reps: number
  setType?: SetType
}

export interface NativeVoiceSetControlProps {
  set: DraftSet
  exercise: Exercise
  unit: Unit
  busy: boolean
  onConfirm: (payload: VoiceSetConfirmPayload) => void
}

interface ScopedVoiceUi {
  setId: string
  liveTranscript: string
  proposal: VoiceSetParseResult | null
  notice: string | null
}

const EMPTY_UI = (setId: string): ScopedVoiceUi => ({ setId, liveTranscript: '', proposal: null, notice: null })

export function NativeVoiceSetControl({ set, exercise, unit, busy, onConfirm }: NativeVoiceSetControlProps) {
  const [enabled, setEnabled] = useState<boolean>(() => isVoiceLoggingEnabled())
  const [state, setState] = useState<VoiceListeningState>('idle')
  const [ui, setUi] = useState<ScopedVoiceUi>(() => EMPTY_UI(set.id))
  const ctxRef = useRef({ unit, set, exercise })

  useEffect(() => {
    ctxRef.current = { unit, set, exercise }
  }, [unit, set, exercise])

  const timed = isTimedLift(exercise)
  const activeUi = ui.setId === set.id ? ui : EMPTY_UI(set.id)
  const { liveTranscript, proposal, notice } = activeUi

  useEffect(() => {
    const sync = () => setEnabled(isVoiceLoggingEnabled())
    window.addEventListener(VOICE_PREF_CHANGE_EVENT, sync)
    return () => window.removeEventListener(VOICE_PREF_CHANGE_EVENT, sync)
  }, [])

  useEffect(() => {
    if (!enabled) return
    const driver = getVoiceDriver()
    if (!driver) return

    let active = true
    const removers: (() => void)[] = []

    const evaluateTranscript = (transcript: string, isFinal: boolean) => {
      if (!active) return
      const trimmed = transcript.trim()
      const cur = ctxRef.current
      if (!trimmed) {
        setUi((prev) => ({ ...(prev.setId === cur.set.id ? prev : EMPTY_UI(cur.set.id)), liveTranscript: '' }))
        return
      }

      const parsed = parseVoiceSet(trimmed, {
        unit: cur.unit,
        currentWeight: cur.set.weight,
        currentReps: cur.set.reps,
        timed: isTimedLift(cur.exercise),
        loadMode: cur.exercise.loadMode,
      })
      if (parsed) {
        setUi({ setId: cur.set.id, liveTranscript: trimmed, proposal: parsed, notice: null })
        if (isFinal) {
          hapticSelection()
          setState('idle')
        }
      } else if (isFinal) {
        const example = isTimedLift(cur.exercise) ? '45 seconds' : '185 for 8'
        setUi({
          setId: cur.set.id,
          liveTranscript: trimmed,
          proposal: null,
          notice: `Could not parse "${trimmed}". Say e.g. "${example}".`,
        })
        setState('idle')
      } else {
        setUi((prev) => ({ ...(prev.setId === cur.set.id ? prev : EMPTY_UI(cur.set.id)), liveTranscript: trimmed }))
      }
    }

    void Promise.all([
      driver.addTranscriptListener((ev) => evaluateTranscript(ev.transcript, ev.isFinal)),
      driver.addStateListener((next) => {
        if (active) setState(next)
      }),
      driver.addErrorListener((msg) => {
        if (!active) return
        setState('idle')
        setUi({ setId: ctxRef.current.set.id, liveTranscript: '', proposal: null, notice: msg })
      }),
    ])
      .then((fns) => {
        if (!active) {
          for (const fn of fns) fn()
          return
        }
        removers.push(...fns)
      })
      .catch(() => {})

    return () => {
      active = false
      for (const fn of removers) fn()
      void driver.stop().catch(() => {})
    }
  }, [enabled])

  if (!enabled) return null

  const toggleListen = () => {
    if (busy) return
    const driver = getVoiceDriver()
    if (!driver) {
      setUi({ setId: set.id, liveTranscript: '', proposal: null, notice: 'Voice recognition is not available on this device.' })
      return
    }
    if (state === 'listening') {
      void driver.stop().catch(() => {})
      setState('idle')
      return
    }
    setUi(EMPTY_UI(set.id))
    hapticSelection()
    void (async () => {
      try {
        const perm = await driver.checkPermission()
        if (perm !== 'granted') {
          const req = await driver.requestPermission()
          if (req !== 'granted') {
            setUi({ setId: set.id, liveTranscript: '', proposal: null, notice: 'Microphone or speech access is turned off in Settings.' })
            return
          }
        }
        const language = typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US'
        const res = await driver.start({ language, preferOnDevice: true })
        if (res.started) {
          setState('listening')
        } else {
          setUi({ setId: set.id, liveTranscript: '', proposal: null, notice: 'Speech recognition could not start. Try again.' })
        }
      } catch {
        setState('idle')
        setUi({ setId: set.id, liveTranscript: '', proposal: null, notice: 'Could not start voice listening. Try again.' })
      }
    })()
  }

  const confirmLog = () => {
    if (!proposal || busy) return
    const payload: VoiceSetConfirmPayload = {
      weight: proposal.weight,
      reps: proposal.reps,
      ...(proposal.setType ? { setType: proposal.setType } : {}),
    }
    setUi(EMPTY_UI(set.id))
    onConfirm(payload)
  }

  const cancelProposal = () => {
    setUi(EMPTY_UI(set.id))
    if (state === 'listening') {
      void getVoiceDriver()?.stop().catch(() => {})
      setState('idle')
    }
  }

  const listening = state === 'listening'
  const hasExtra = listening || Boolean(proposal) || Boolean(notice && !proposal)

  // Lives in the bottom CTA row (v32-live.css .lv-cta-row): the square ring button sits beside Log set, and the
  // transcript, confirmation chip and notices take the full-width row above it. `contents` keeps both as grid items.
  return (
    <div className="contents" data-testid="voice-set-control">
      <button
        type="button"
        disabled={busy}
        aria-pressed={listening}
        aria-label={listening ? 'Stop listening' : 'Speak set'}
        onClick={toggleListen}
        data-testid="voice-mic-button"
        className="press lv-key lv-voice"
      >
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" fill="none">
          <circle cx="13" cy="13" r="10" stroke="var(--emerald-dot)" strokeWidth="2.6" />
          <circle cx="13" cy="13" r={listening ? 5.5 : 4.5} fill={listening ? 'var(--emerald-dot)' : 'currentColor'} />
        </svg>
      </button>

      {hasExtra && (
      <div className="lv-voice-extra">
      {listening && (
        <p role="status" className="truncate t-small text-muted" data-testid="voice-live-transcript">
          {liveTranscript || (timed ? 'Listening. Say e.g. "45 seconds"' : 'Listening. Say e.g. "185 for 8"')}
        </p>
      )}

      {/* Mandatory 1-tap confirmation chip — NEVER mutates Dexie without explicit tap */}
      {proposal && (
        <div
          role="region"
          aria-label="Confirm spoken set"
          data-testid="voice-confirm-chip"
          className="satin-card mt-2 rounded-xl border border-line-strong bg-surface p-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="t-strong tabular-nums text-ink" data-testid="voice-confirm-summary">
              {proposal.summary}
            </span>
            {proposal.convertedFrom && (
              <span className="t-small text-muted">
                from {proposal.convertedFrom.weight} {proposal.convertedFrom.unit}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate t-small text-muted" data-testid="voice-confirm-heard">
            Heard &ldquo;{proposal.transcript}&rdquo;
          </p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={confirmLog}
              data-testid="voice-confirm-log"
              className="press btn-primary min-h-12 rounded-full px-4 t-strong disabled:opacity-40"
            >
              Log set
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={cancelProposal}
              data-testid="voice-confirm-cancel"
              className="press glass-pill min-h-12 rounded-full px-4 t-strong text-ink disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {notice && !proposal && (
        <div
          role="status"
          data-testid="voice-parse-error"
          className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 t-small text-muted"
        >
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setUi(EMPTY_UI(set.id))}
            className="press hover-dim min-h-11 shrink-0 px-1.5 font-semibold text-ink"
          >
            Dismiss
          </button>
        </div>
      )}
      </div>
      )}
    </div>
  )
}
