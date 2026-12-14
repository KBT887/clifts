import { WEBLLM_MODELS, type ModelDownloadProgress, type WebLlmModelId } from './types'

type MLCEngineLike = {
  chat: {
    completions: {
      create: (req: {
        messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
        stream?: boolean
        temperature?: number
        max_tokens?: number
        extra_body?: Record<string, unknown>
      }) => Promise<
        | AsyncIterable<{ choices?: Array<{ delta?: { content?: string | null } }> }>
        | { choices?: Array<{ message?: { content?: string | null } }> }
      >
    }
  }
  interruptGenerate?: () => Promise<void> | void
  unload?: () => Promise<void>
}

let activeWorker: Worker | null = null
let activeEngine: MLCEngineLike | null = null
let loadedModelId: WebLlmModelId | null = null

export function getLoadedWebLlmModelId(): WebLlmModelId | null {
  return loadedModelId
}

/** Check Cache Storage directly so we never even load the WebLLM runtime just to see if weights exist offline. */
export async function checkCachedWebLlmModels(): Promise<WebLlmModelId[]> {
  if (typeof caches === 'undefined') return []
  try {
    const names = await caches.keys()
    const mlcCaches = names.filter((n) => n.startsWith('webllm/'))
    if (mlcCaches.length === 0) return []
    const urls: string[] = []
    for (const cName of mlcCaches) {
      const cache = await caches.open(cName)
      const keys = await cache.keys()
      for (const req of keys) urls.push(req.url)
    }
    return WEBLLM_MODELS.filter((m) => urls.some((u) => u.includes(m.id))).map((m) => m.id)
  } catch {
    return []
  }
}

/** Unload any running WebLLM worker and erase every locally cached model shard so disk space is reclaimed cleanly. */
export async function deleteAllCachedWebLlmModels(): Promise<void> {
  await unloadWebLlmEngine()
  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.startsWith('webllm/')).map((k) => caches.delete(k)))
    } catch {
      // Ignore cache clear failures.
    }
  }
  if (typeof indexedDB !== 'undefined') {
    for (const dbName of ['webllm/model', 'webllm/wasm', 'webllm/config']) {
      try {
        await new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(dbName)
          req.onsuccess = req.onerror = req.onblocked = () => resolve()
        })
      } catch {
        // Ignore missing DB.
      }
    }
  }
}

export async function unloadWebLlmEngine(): Promise<void> {
  try {
    await activeEngine?.unload?.()
  } catch {
    // Ignore unload errors.
  }
  try {
    activeWorker?.terminate()
  } catch {
    // Ignore worker termination errors.
  }
  activeEngine = null
  activeWorker = null
  loadedModelId = null
}

export async function interruptWebLlmGeneration(): Promise<void> {
  try {
    await activeEngine?.interruptGenerate?.()
  } catch {
    // Ignore interrupt errors.
  }
}

/**
 * Load (or download & cache offline) a small Apache-2.0 model inside an isolated Web Worker.
 * The heavy @mlc-ai/web-llm chunk is dynamically imported ONLY when the user opts in.
 */
export async function ensureWebLlmEngine(
  modelId: WebLlmModelId,
  onProgress?: (p: ModelDownloadProgress) => void,
): Promise<MLCEngineLike> {
  if (activeEngine && loadedModelId === modelId) return activeEngine

  await unloadWebLlmEngine()

  const webllm = await import('@mlc-ai/web-llm')
  const worker = new Worker(new URL('./webllmWorker.ts', import.meta.url), { type: 'module' })
  activeWorker = worker

  try {
    const engine = (await webllm.CreateWebWorkerMLCEngine(worker, modelId, {
      initProgressCallback: (report: { progress?: number; text?: string }) => {
        onProgress?.({
          progress: typeof report.progress === 'number' ? Math.max(0, Math.min(1, report.progress)) : 0,
          text: report.text || 'Loading local model...',
        })
      },
    })) as unknown as MLCEngineLike
    activeEngine = engine
    loadedModelId = modelId
    return engine
  } catch (err) {
    await unloadWebLlmEngine()
    throw err
  }
}

export async function runWebLlmPrompt(opts: {
  modelId: WebLlmModelId
  systemPrompt: string
  userPrompt: string
  onToken?: (accumulated: string) => void
  onProgress?: (p: ModelDownloadProgress) => void
}): Promise<string> {
  const engine = await ensureWebLlmEngine(opts.modelId, opts.onProgress)
  const isQwen3 = opts.modelId.startsWith('Qwen3-')
  // For Qwen3, append /no_think to skip multi-paragraph chain-of-thought and answer crisply in 1-2s.
  const prompt = isQwen3 ? `${opts.userPrompt}\n/no_think` : opts.userPrompt

  try {
    const stream = await engine.chat.completions.create({
      messages: [
        { role: 'system', content: opts.systemPrompt },
        { role: 'user', content: prompt },
      ],
      stream: true,
      temperature: 0.35,
      max_tokens: 180,
      ...(isQwen3 ? { extra_body: { enable_thinking: false } } : {}),
    })

    if (Symbol.asyncIterator in Object(stream)) {
      let full = ''
      for await (const chunk of stream as AsyncIterable<{ choices?: Array<{ delta?: { content?: string | null } }> }>) {
        const delta = chunk.choices?.[0]?.delta?.content ?? ''
        if (delta) {
          full += delta
          opts.onToken?.(full)
        }
      }
      return full
    }
    const single = (stream as { choices?: Array<{ message?: { content?: string | null } }> }).choices?.[0]?.message?.content ?? ''
    opts.onToken?.(single)
    return single
  } catch (err) {
    // Recover cleanly from WebGPU device loss / OOM so the app never freezes or crashes.
    const msg = err instanceof Error ? err.message : String(err)
    if (/device.*lost|out of memory|oom|webgpu/i.test(msg)) {
      await unloadWebLlmEngine()
    }
    throw err
  }
}
