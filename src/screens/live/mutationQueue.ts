/**
 * Runs live-screen writes one after another instead of dropping a tap that lands while an earlier write is
 * still in flight (e.g. an input blur commit followed by the Log set tap, or quick stepper taps).
 * A failed write reports its error and the queue carries on with the next one.
 */
export interface MutationQueue {
  run: (fn: () => Promise<unknown>) => Promise<void>
  /** Writes queued or running right now. */
  readonly pending: number
}

export interface MutationQueueHooks {
  onError: (error: unknown) => void
  /** Called with true when the first write is queued and false when the queue drains. */
  onBusyChange?: (busy: boolean) => void
}

export function createMutationQueue({ onError, onBusyChange }: MutationQueueHooks): MutationQueue {
  let tail: Promise<void> = Promise.resolve()
  let pending = 0
  return {
    get pending() {
      return pending
    },
    run(fn) {
      pending += 1
      if (pending === 1) onBusyChange?.(true)
      const job = tail
        .then(fn)
        .then(
          () => undefined,
          (e: unknown) => {
            try {
              onError(e)
            } catch {
              // A broken error reporter must never stall the writes behind it.
            }
          },
        )
        .finally(() => {
          pending -= 1
          if (pending === 0) onBusyChange?.(false)
        })
      tail = job
      return job
    },
  }
}
