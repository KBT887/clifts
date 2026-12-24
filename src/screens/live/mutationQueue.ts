/**
 * Runs live-screen writes one after another instead of dropping a tap that lands while an earlier write is
 * still in flight (e.g. an input blur commit followed by the Log set tap, or quick stepper taps).
 * A failed write reports its error and the queue carries on with the next one.
 */
export interface MutationQueue {
  /** Resolves true when the write succeeded, false when it threw (the error went to onError). Never rejects. */
  run: (fn: () => Promise<unknown>) => Promise<boolean>
  /** Queues a closing write (Finish): until it settles every later run() is refused (resolves false, never runs). */
  runFinal: (fn: () => Promise<unknown>) => Promise<boolean>
  /** Writes queued or running right now. */
  readonly pending: number
}

export interface MutationQueueHooks {
  onError: (error: unknown) => void
  /**
   * Called when a write succeeds and no write failed since it was queued: the error shown when the lifter
   * acted again is stale. An error from a write that failed after this one was queued stays up.
   */
  onClearError?: () => void
  /** Called with true when the first write is queued and false when the queue drains. */
  onBusyChange?: (busy: boolean) => void
}

export function createMutationQueue({ onError, onClearError, onBusyChange }: MutationQueueHooks): MutationQueue {
  let tail: Promise<unknown> = Promise.resolve()
  let pending = 0
  let failures = 0
  let final = false
  const enqueue = (fn: () => Promise<unknown>): Promise<boolean> => {
    pending += 1
    if (pending === 1) onBusyChange?.(true)
    const failuresAtQueue = failures
    const job = tail
      .then(fn)
      .then(
        () => {
          if (failures === failuresAtQueue) onClearError?.()
          return true
        },
        (e: unknown) => {
          failures += 1
          try {
            onError(e)
          } catch {
            // A broken error reporter must never stall the writes behind it.
          }
          return false
        },
      )
      .finally(() => {
        pending -= 1
        if (pending === 0) onBusyChange?.(false)
      })
    tail = job
    return job
  }
  return {
    get pending() {
      return pending
    },
    run: (fn) => (final ? Promise.resolve(false) : enqueue(fn)),
    runFinal(fn) {
      if (final) return Promise.resolve(false)
      final = true
      return enqueue(fn).finally(() => {
        final = false
      })
    },
  }
}
