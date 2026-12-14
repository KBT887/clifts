interface ChromeLanguageModelSession {
  prompt: (input: string, opts?: { signal?: AbortSignal }) => Promise<string>
  promptStreaming?: (input: string, opts?: { signal?: AbortSignal }) => AsyncIterable<string>
  destroy?: () => void
}

interface ChromeLanguageModelConstructor {
  availability: (opts?: { expectedOutputs?: Array<{ type: string; languages?: string[] }> }) => Promise<string>
  create: (opts?: {
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
    expectedOutputs?: Array<{ type: string; languages?: string[] }>
    signal?: AbortSignal
    monitor?: (m: { addEventListener: (ev: 'downloadprogress', cb: (e: { loaded?: number }) => void) => void }) => void
  }) => Promise<ChromeLanguageModelSession>
}

function getApi(): ChromeLanguageModelConstructor | null {
  const api = (globalThis as unknown as { LanguageModel?: ChromeLanguageModelConstructor }).LanguageModel
  return api && typeof api.create === 'function' ? api : null
}

/**
 * Run a single grounded coaching prompt on Chrome 148+ Built-in AI (on-device Gemini Nano, $0, 0 MB app download).
 */
export async function runChromePrompt(opts: {
  systemPrompt: string
  userPrompt: string
  signal?: AbortSignal
  onToken?: (accumulated: string) => void
  onDownloadProgress?: (progress: number) => void
}): Promise<string> {
  const api = getApi()
  if (!api) throw new Error('Chrome Built-in AI is not available in this browser.')

  const session = await api.create({
    initialPrompts: [{ role: 'system', content: opts.systemPrompt }],
    expectedOutputs: [{ type: 'text', languages: ['en'] }],
    signal: opts.signal,
    monitor: opts.onDownloadProgress
      ? (m) => {
          m.addEventListener('downloadprogress', (e) => {
            if (typeof e.loaded === 'number') opts.onDownloadProgress?.(Math.min(1, Math.max(0, e.loaded)))
          })
        }
      : undefined,
  })

  try {
    if (session.promptStreaming) {
      let full = ''
      for await (const chunk of session.promptStreaming(opts.userPrompt, { signal: opts.signal })) {
        // Chrome's promptStreaming yields incremental deltas in Chrome 138+; handle cumulative safely too.
        full = chunk.startsWith(full) && full.length > 0 ? chunk : full + chunk
        opts.onToken?.(full)
      }
      return full
    }
    const text = await session.prompt(opts.userPrompt, { signal: opts.signal })
    opts.onToken?.(text)
    return text
  } finally {
    try {
      session.destroy?.()
    } catch {
      // Ignore cleanup errors.
    }
  }
}
