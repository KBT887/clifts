import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { getSettings, saveRoutine, updateSettings, type CoachChoice, type Exercise, type Routine } from '../db'
import { detectDeviceAiCapabilities } from '../lib/aiCoach/capabilities'
import { loadCoachData, type RawCoachData } from '../lib/aiCoach/context'
import { resolveActiveBackend, runCoachTurn } from '../lib/aiCoach/engine'
import {
  AI_COACH_DISCLOSURE,
  WEBLLM_MODELS,
  getWebLlmModelSpec,
  readAiCoachPrefs,
  writeAiCoachPrefs,
  type AiCoachPrefs,
  type CoachBackendId,
  type CoachMessage,
  type CoachProposal,
  type DeviceAiCapabilities,
  type ModelDownloadProgress,
  type WebLlmModelId,
} from '../lib/aiCoach/types'
import {
  checkCachedWebLlmModels,
  deleteAllCachedWebLlmModels,
  ensureWebLlmEngine,
  interruptWebLlmGeneration,
} from '../lib/aiCoach/webllmClient'
import { COACH_NAMES, coachAssetFor, type CoachStyle } from '../lib/coach'
import { createTrainingBlock, localMondayIso } from '../lib/trainingBlock'
import { Button } from './Button'
import { CoachAvatar } from './CoachAvatar'
import type { RequireLegal } from './Legal'
import { Sheet } from './Sheet'

export interface AskCoachSheetProps {
  open: boolean
  onClose: () => void
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  requireLegal: RequireLegal
  /** Optional focused lift when launched from LiftDetailsSheet. */
  focusedLiftId?: string | null
  onStartAdhocWorkout?: (routine: Routine) => void
  onOpenLiftDetails?: (lift: Exercise) => void
  onSettingsChanged?: () => void
}

function openerLine(data: RawCoachData): string {
  const { packet } = data
  const who = packet.firstName ? `${packet.firstName}, ` : ''
  const cap = (s: string) => (who ? `${who}${s}` : `${s[0].toUpperCase()}${s.slice(1)}`)
  if (packet.focusedLift) {
    const f = packet.focusedLift
    const target = f.targetWeight !== null ? `current target ${f.targetWeight} ${packet.unit} for ${f.repRange}` : `rep range ${f.repRange}`
    return cap(`looking at ${f.name} (${target}). Ask about form cues, a stall, or a swap for ${packet.gymName}.`)
  }
  if (packet.todayRoutineName) {
    return `${who}${packet.todayRoutineName} is up today (${packet.todayLiftCount} lifts, ~${packet.todayEstimatedMinutes} min). Ask about your week, a stalled lift, or a quick swap.`
  }
  if (packet.isRestDay) {
    return cap(`today is a rest day (${packet.sessionsThisWeek} of ${packet.sessionsTarget} sessions done this week). Ask about your week or upcoming lifts.`)
  }
  return cap(`ask about your lifts, weekly sets, a stalled weight, or a pain-free swap for ${packet.gymName}. Everything stays on this device.`)
}

function quickPromptsFor(data: RawCoachData | null): string[] {
  const packet = data?.packet
  if (!packet) {
    return ['Review my week', 'Why did my lift stall?', 'Swap around a sore shoulder', 'Short on time today']
  }
  if (packet.focusedLift) {
    const n = packet.focusedLift.name
    return [`Why did ${n} stall?`, `Swap ${n}`, `Form cues for ${n}`, 'What weight should I load next?']
  }
  const stallPrompt = packet.stalledLifts[0] ? `Why did ${packet.stalledLifts[0].name} stall?` : 'Why did my lift stall?'
  return ['Review my week', stallPrompt, 'Swap around a sore shoulder', 'Short on time today']
}

function backendBadgeText(backend: CoachBackendId, modelLabel: string): string {
  if (backend === 'local-grounded') return 'Log analysis · Offline'
  return modelLabel
}

export function AskCoachSheet({
  open,
  onClose,
  coachChoice,
  coachStyle,
  requireLegal,
  focusedLiftId = null,
  onStartAdhocWorkout,
  onOpenLiftDetails,
  onSettingsChanged,
}: AskCoachSheetProps) {
  const [today] = useState(() => new Date())
  const coachAsset = useMemo(() => coachAssetFor(coachChoice, 'ready', today), [coachChoice, today])
  const coachName = COACH_NAMES[coachAsset.sex]

  const [data, setData] = useState<RawCoachData | null>(null)
  const [caps, setCaps] = useState<DeviceAiCapabilities | null>(null)
  const [prefs, setPrefs] = useState<AiCoachPrefs>(() => readAiCoachPrefs())
  const [cachedModels, setCachedModels] = useState<WebLlmModelId[]>([])
  const [activeEngine, setActiveEngine] = useState<{ backend: CoachBackendId; modelLabel: string }>({
    backend: 'local-grounded',
    modelLabel: 'Log analysis · Offline',
  })

  const [setupOpen, setSetupOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<ModelDownloadProgress | null>(null)
  const [engineError, setEngineError] = useState<string | null>(null)

  const [messages, setMessages] = useState<CoachMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [appliedIds, setAppliedIds] = useState<Record<string, true>>({})
  const [applyError, setApplyError] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const listEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void Promise.all([
      loadCoachData({ focusedLiftId }),
      detectDeviceAiCapabilities(),
      checkCachedWebLlmModels(),
    ]).then(async ([freshData, freshCaps, cached]) => {
      if (cancelled) return
      const currentPrefs = readAiCoachPrefs()
      const resolved = await resolveActiveBackend(freshCaps, currentPrefs, cached)
      if (cancelled) return
      setData(freshData)
      setCaps(freshCaps)
      setCachedModels(cached)
      setPrefs(currentPrefs)
      setActiveEngine(resolved)
      setAppliedIds({})
      setApplyError(null)
      setEngineError(null)
      setMessages([
        {
          id: 'opener',
          role: 'coach',
          text: openerLine(freshData),
          coachSex: freshData.packet.coachSex,
          backend: resolved.backend,
          modelLabel: resolved.modelLabel,
          createdAt: new Date().toISOString(),
        },
      ])
    })
    return () => {
      cancelled = true
    }
  }, [open, focusedLiftId, coachChoice, coachStyle])

  useEffect(() => {
    if (!open) return
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, open])

  const updatePrefsAndResolve = useCallback(
    async (patch: Partial<AiCoachPrefs>, nextCached?: WebLlmModelId[]) => {
      const next = writeAiCoachPrefs(patch)
      setPrefs(next)
      if (caps) {
        const resolved = await resolveActiveBackend(caps, next, nextCached ?? cachedModels)
        setActiveEngine(resolved)
      }
    },
    [caps, cachedModels],
  )

  const handleDownloadModel = async (modelId: WebLlmModelId) => {
    if (downloading) return
    setEngineError(null)
    setDownloading(true)
    setDownloadProgress({ progress: 0.02, text: 'Preparing on-device model...' })
    try {
      await ensureWebLlmEngine(modelId, (p) => setDownloadProgress(p))
      const nextCached = Array.from(new Set([...cachedModels, modelId]))
      setCachedModels(nextCached)
      await updatePrefsAndResolve({ selectedWebLlmModel: modelId, localModelEnabled: true, preferredEngine: 'auto' }, nextCached)
      setDownloadProgress(null)
      setSetupOpen(false)
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : 'Could not download the local model.')
      setDownloadProgress(null)
    } finally {
      setDownloading(false)
    }
  }

  const handleDeleteModels = async () => {
    setEngineError(null)
    await deleteAllCachedWebLlmModels()
    setCachedModels([])
    await updatePrefsAndResolve({ localModelEnabled: false }, [])
  }

  const sendQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim()
    if (!q || busy || !data || !caps) return
    setApplyError(null)
    setEngineError(null)
    setDraft('')

    const userMsg: CoachMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: q,
      createdAt: new Date().toISOString(),
    }
    const pendingId = `c_${Date.now() + 1}`
    const pendingMsg: CoachMessage = {
      id: pendingId,
      role: 'coach',
      text: 'Checking your log...',
      coachSex: data.packet.coachSex,
      backend: activeEngine.backend,
      modelLabel: activeEngine.modelLabel,
      streaming: true,
      createdAt: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, userMsg, pendingMsg])
    setBusy(true)

    const ctrl = new AbortController()
    abortRef.current = ctrl

    try {
      const freshData = await loadCoachData({ focusedLiftId })
      setData(freshData)
      const result = await runCoachTurn({
        question: q,
        data: freshData,
        caps,
        prefs,
        cachedModels,
        signal: ctrl.signal,
        onStreamToken: (partial) => {
          if (!partial) return
          setMessages((prev) => prev.map((m) => (m.id === pendingId ? { ...m, text: partial } : m)))
        },
        onModelProgress: (p) => setDownloadProgress(p),
      })

      setDownloadProgress(null)
      if (result.fallbackNote) setEngineError(result.fallbackNote)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId
            ? {
                ...m,
                text: result.text,
                backend: result.backend,
                modelLabel: result.modelLabel,
                safetyTriggered: result.safetyTriggered,
                proposals: result.proposals,
                streaming: false,
              }
            : m,
        ),
      )
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
    void interruptWebLlmGeneration()
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void sendQuestion(draft)
  }

  const applyProposal = (proposal: CoachProposal) => {
    if (appliedIds[proposal.id]) return
    setApplyError(null)

    if (proposal.kind === 'open_lift_details') {
      const lift = data?.exercises.find((e) => e.id === proposal.exerciseId)
      if (lift && onOpenLiftDetails) {
        onClose()
        onOpenLiftDetails(lift)
      }
      return
    }

    if (proposal.kind === 'start_short_session') {
      if (onStartAdhocWorkout) {
        onClose()
        onStartAdhocWorkout(proposal.routine)
      }
      return
    }

    if (proposal.kind === 'swap_lift') {
      requireLegal(() => {
        void (async () => {
          try {
            const routine = data?.routines.find((r) => r.id === proposal.routineId)
            if (!routine) throw new Error('That routine is no longer on this device.')
            const nextSlots = routine.slots.map((s, idx) =>
              idx === proposal.slotIndex ? { ...s, exerciseId: proposal.toExerciseId } : s,
            )
            await saveRoutine({
              id: routine.id,
              name: routine.name,
              scheduleDays: routine.scheduleDays,
              slots: nextSlots,
            })
            setAppliedIds((prev) => ({ ...prev, [proposal.id]: true }))
            const fresh = await loadCoachData({ focusedLiftId })
            setData(fresh)
          } catch (err) {
            setApplyError(err instanceof Error ? err.message : 'Could not update the routine.')
          }
        })()
      })
      return
    }

    if (proposal.kind === 'enable_easy_week') {
      requireLegal(() => {
        void (async () => {
          try {
            const cur = await getSettings()
            const now = new Date()
            const base = cur.trainingBlock ?? createTrainingBlock(4, now)
            await updateSettings({
              trainingBlock: {
                ...base,
                easyWeekOverride: 'now',
                overrideWeekIso: localMondayIso(now),
              },
            })
            setAppliedIds((prev) => ({ ...prev, [proposal.id]: true }))
            onSettingsChanged?.()
            const fresh = await loadCoachData({ focusedLiftId })
            setData(fresh)
          } catch (err) {
            setApplyError(err instanceof Error ? err.message : 'Could not enable easy week.')
          }
        })()
      })
    }
  }

  const prompts = useMemo(() => quickPromptsFor(data), [data])
  const selectedSpec = getWebLlmModelSpec(prefs.selectedWebLlmModel)
  const isSelectedCached = cachedModels.includes(prefs.selectedWebLlmModel)
  const isAiModelActive = activeEngine.backend !== 'local-grounded'

  return (
    <Sheet open={open} onClose={onClose} title={`Ask ${coachName}`} wide>
      {/* Compact status bar + AI Engine setup toggle */}
      <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-line bg-canvas px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <CoachAvatar asset={coachAsset} size={36} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full ${isAiModelActive ? 'bg-[var(--emerald-dot)]' : 'bg-muted'}`}
              />
              <span data-testid="ai-coach-engine-badge" className="truncate t-small font-semibold text-ink">
                {backendBadgeText(activeEngine.backend, activeEngine.modelLabel)}
              </span>
            </div>
            <p className="truncate t-tab text-muted">100% on-device · Log stays private</p>
          </div>
        </div>
        <Button
          variant="small"
          className="shrink-0 whitespace-nowrap"
          aria-expanded={setupOpen}
          data-testid="ai-engine-toggle"
          onClick={() => setSetupOpen((v) => !v)}
        >
          {setupOpen ? 'Done' : 'AI engine'}
        </Button>
      </div>

      {/* Collapsible On-Device Model Setup Panel */}
      {setupOpen && caps && (
        <section
          data-testid="ai-engine-panel"
          aria-label="On-device AI engine settings"
          className="mt-3 rounded-2xl border border-line bg-canvas p-3.5"
        >
          <p className="t-small text-muted">
            Everything runs on this device at $0 cost. Your workout log never leaves your browser.
          </p>

          {/* Native / Chrome Built-in AI status */}
          {(caps.hasAppleFoundation || caps.hasChromePrompt) && (
            <div className="mt-3 rounded-xl border border-line bg-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="t-strong text-ink">
                    {caps.hasAppleFoundation ? 'Apple On-Device AI' : 'Chrome Built-in AI'}
                  </p>
                  <p className="t-small text-muted">
                    {caps.hasAppleFoundation
                      ? 'Built into iOS 26 (0 MB app download).'
                      : `Built into Chrome (${caps.chromeStatus}, 0 MB app download).`}
                  </p>
                </div>
                <Button
                  variant="small"
                  className="shrink-0 whitespace-nowrap"
                  onClick={() =>
                    void updatePrefsAndResolve({
                      preferredEngine: caps.hasAppleFoundation ? 'auto' : 'chrome-prompt',
                      localModelEnabled: false,
                    })
                  }
                >
                  Use
                </Button>
              </div>
            </div>
          )}

          {/* Option B: Opt-in Downloadable Open-Source Local Model (WebGPU) */}
          <div className="mt-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="t-strong text-ink">Private offline download (Apache 2.0)</h3>
              <span className="t-tab text-muted">One-time Wi-Fi pull</span>
            </div>

            {caps.hasWebGpu ? (
              <>
                <div role="radiogroup" aria-label="Offline AI model size" className="mt-2 flex flex-col gap-2">
                  {WEBLLM_MODELS.map((m) => {
                    const selected = prefs.selectedWebLlmModel === m.id
                    const cached = cachedModels.includes(m.id)
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={downloading}
                        data-testid={`ai-model-option-${m.shortLabel.toLowerCase().replace(/\s+/g, '-')}`}
                        onClick={() => void updatePrefsAndResolve({ selectedWebLlmModel: m.id })}
                        className={`press flex w-full items-start justify-between gap-3 rounded-xl border px-3 py-2.5 text-left ${
                          selected ? 'border-ink bg-surface-2' : 'border-line bg-surface'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="t-strong text-ink">{m.label}</span>
                            {m.recommended && (
                              <span className="rounded-full border border-line-strong px-2 py-0.5 t-tab text-ink">
                                Recommended
                              </span>
                            )}
                            {cached && (
                              <span
                                className="rounded-full border border-line-strong px-2 py-0.5 t-tab text-ink"
                                style={{ backgroundColor: 'color-mix(in srgb, var(--emerald-dot) 18%, transparent)' }}
                              >
                                Saved offline
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 t-small text-muted">{m.note}</p>
                        </div>
                        <span className="shrink-0 t-small font-semibold text-muted">~{m.approxDownloadMb} MB</span>
                      </button>
                    )
                  })}
                </div>

                {downloadProgress && (
                  <div className="mt-3 rounded-xl border border-line bg-surface p-3" aria-live="polite">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate t-small text-ink">{downloadProgress.text}</span>
                      <span className="shrink-0 t-small font-semibold text-ink">
                        {Math.round(downloadProgress.progress * 100)}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full bg-[var(--emerald-dot)]"
                        style={{ width: `${Math.max(4, Math.round(downloadProgress.progress * 100))}%`, transition: 'width 200ms ease' }}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={downloading}
                    data-testid="ai-download-btn"
                    onClick={() => void handleDownloadModel(prefs.selectedWebLlmModel)}
                  >
                    {downloading
                      ? 'Downloading...'
                      : isSelectedCached
                        ? `Use ${selectedSpec.shortLabel} offline`
                        : `Download ${selectedSpec.shortLabel} (${selectedSpec.approxDownloadMb} MB)`}
                  </Button>
                  {cachedModels.length > 0 && !downloading && (
                    <Button variant="quiet" data-testid="ai-delete-models-btn" onClick={() => void handleDeleteModels()}>
                      Delete downloaded model
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <p data-testid="ai-webgpu-note" className="mt-2 rounded-xl border border-line bg-surface p-3 t-small text-muted">
                {caps.webGpuBlockedReason ?? 'Local model download is unavailable in this browser. Instant log analysis works offline right now.'}
              </p>
            )}
          </div>

          {/* Toggle back to instant log analysis */}
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
            <span className="t-small text-muted">Zero-wait log math only</span>
            <Button
              variant="small"
              className="shrink-0 whitespace-nowrap"
              onClick={() =>
                void updatePrefsAndResolve({
                  preferredEngine: prefs.preferredEngine === 'local-grounded' ? 'auto' : 'local-grounded',
                })
              }
            >
              {prefs.preferredEngine === 'local-grounded' ? 'Auto' : 'Log only'}
            </Button>
          </div>
        </section>
      )}

      {engineError && (
        <p role="status" className="mt-2.5 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small text-muted">
          {engineError}
        </p>
      )}

      {applyError && (
        <p role="alert" className="mt-2.5 rounded-xl border-[1.5px] border-ink bg-surface-2 px-3 py-2 t-small text-ink">
          {applyError}
        </p>
      )}

      {/* Quick-prompt chips grounded in real log state */}
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Suggested questions">
        {prompts.map((p) => (
          <button
            key={p}
            type="button"
            disabled={busy}
            data-testid="ai-quick-prompt"
            onClick={() => void sendQuestion(p)}
            className="press hover-surface min-h-11 rounded-full border border-line bg-canvas px-3 py-1.5 t-small text-ink disabled:opacity-40"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Conversation thread */}
      <div className="mt-3 flex flex-col gap-3 overflow-y-auto" style={{ maxHeight: '44vh', minHeight: 180 }} aria-live="polite">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="rounded-2xl border border-line bg-surface-2 px-3.5 py-2.5 t-body text-ink" style={{ marginLeft: 'auto', maxWidth: '85%' }}>
              {m.text}
            </div>
          ) : (
            <article
              key={m.id}
              data-testid="ai-coach-reply"
              className="rounded-2xl border border-line bg-canvas p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CoachAvatar asset={coachAssetFor(m.coachSex ?? coachAsset.sex, 'ready', today)} size={28} />
                  <span className="t-small font-bold text-ink">{COACH_NAMES[m.coachSex ?? coachAsset.sex]}</span>
                </div>
                {m.modelLabel && <span className="t-tab text-muted">{m.modelLabel}</span>}
              </div>

              <p className="mt-2 t-body text-ink">{m.text}</p>

              {/* 1-tap validated action proposals (never silent DB writes) */}
              {m.proposals && m.proposals.length > 0 && (
                <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                  {m.proposals.map((prop) => {
                    const done = Boolean(appliedIds[prop.id])
                    const headline =
                      prop.kind === 'swap_lift'
                        ? `Swap ${prop.fromName} → ${prop.toName}`
                        : prop.kind === 'start_short_session'
                          ? `${prop.routineName} (~${prop.shortMinutes} min)`
                          : prop.kind === 'enable_easy_week'
                            ? 'Turn on Easy week'
                            : `${prop.exerciseName} form cues`
                    const actionLabel = done
                      ? 'Applied'
                      : prop.kind === 'swap_lift'
                        ? 'Apply swap'
                        : prop.kind === 'start_short_session'
                          ? 'Start short session'
                          : prop.kind === 'enable_easy_week'
                            ? 'Enable easy week'
                            : 'Open lift details'

                    return (
                      <div
                        key={prop.id}
                        data-testid={`ai-proposal-${prop.kind}`}
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="t-strong text-ink">{headline}</p>
                          <p className="t-small text-muted">{prop.reason}</p>
                        </div>
                        <Button
                          variant="small"
                          disabled={done}
                          data-testid={`ai-apply-${prop.kind}`}
                          onClick={() => applyProposal(prop)}
                        >
                          {actionLabel}
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </article>
          ),
        )}
        <div ref={listEndRef} />
      </div>

      {/* Question composer */}
      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <label htmlFor="ask-coach-input" className="sr-only">
          Ask {coachName} about your workouts
        </label>
        <input
          id="ask-coach-input"
          type="text"
          maxLength={240}
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Ask ${coachName} about a lift, stall, or swap...`}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3.5 t-body text-ink"
        />
        {busy ? (
          <Button type="button" variant="secondary" className="shrink-0" onClick={handleStop}>
            Stop
          </Button>
        ) : (
          <Button type="submit" variant="primary" className="shrink-0 px-5" style={{ width: 'auto' }} disabled={!draft.trim()}>
            Ask
          </Button>
        )}
      </form>

      <p data-testid="ai-coach-disclosure" className="mt-3 border-t border-line pt-2.5 t-small text-muted">
        {AI_COACH_DISCLOSURE}
      </p>
    </Sheet>
  )
}
