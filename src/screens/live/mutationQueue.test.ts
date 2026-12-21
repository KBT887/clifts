import { describe, expect, it, vi } from 'vitest'
import { createMutationQueue } from './mutationQueue'

const tick = () => new Promise((r) => setTimeout(r, 0))

function deferred() {
  let resolve!: () => void
  let reject!: (e: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createMutationQueue', () => {
  it('never drops a write queued while another is in flight (blur commit, then Log tap)', async () => {
    const order: string[] = []
    const blurCommit = deferred()
    const q = createMutationQueue({ onError: () => {} })
    void q.run(async () => {
      order.push('commit:start')
      await blurCommit.promise
      order.push('commit:end')
    })
    const logged = q.run(async () => {
      order.push('log')
    })
    await tick()
    // The log waits for the commit instead of being dropped or racing it.
    expect(order).toEqual(['commit:start'])
    expect(q.pending).toBe(2)
    blurCommit.resolve()
    await logged
    expect(order).toEqual(['commit:start', 'commit:end', 'log'])
    expect(q.pending).toBe(0)
  })

  it('runs quick stepper taps one by one, in tap order', async () => {
    const q = createMutationQueue({ onError: () => {} })
    let reps = 8
    const seen: number[] = []
    const taps = [1, 1, 1].map(() =>
      q.run(async () => {
        const read = reps
        await tick()
        reps = read + 1
        seen.push(reps)
      }),
    )
    await Promise.all(taps)
    expect(seen).toEqual([9, 10, 11])
  })

  it('reports a failed write and carries on with the next one', async () => {
    const onError = vi.fn()
    const q = createMutationQueue({ onError })
    const ran: string[] = []
    const a = q.run(async () => {
      throw new Error('Disk full')
    })
    const b = q.run(async () => {
      ran.push('b')
    })
    await expect(a).resolves.toBe(false)
    await expect(b).resolves.toBe(true)
    expect(onError).toHaveBeenCalledTimes(1)
    expect((onError.mock.calls[0][0] as Error).message).toBe('Disk full')
    expect(ran).toEqual(['b'])
  })

  it('keeps going even if the error reporter itself throws', async () => {
    const q = createMutationQueue({
      onError: () => {
        throw new Error('reporter broke')
      },
    })
    void q.run(async () => {
      throw new Error('first')
    })
    const ran = vi.fn()
    await q.run(async () => ran())
    expect(ran).toHaveBeenCalledOnce()
  })

  it('flags busy once while writes are queued and clears it when the queue drains', async () => {
    const onBusyChange = vi.fn()
    const q = createMutationQueue({ onError: () => {}, onBusyChange })
    const gate = deferred()
    void q.run(() => gate.promise)
    const last = q.run(async () => {})
    expect(onBusyChange.mock.calls).toEqual([[true]])
    gate.resolve()
    await last
    expect(onBusyChange.mock.calls).toEqual([[true], [false]])
  })

  it('clears a shown error only when a write queued after it succeeds, never one that failed after queueing', async () => {
    let error: string | null = null
    const q = createMutationQueue({
      onError: (e) => (error = (e as Error).message),
      onClearError: () => (error = null),
    })
    const gate = deferred()
    const failing = q.run(async () => {
      await gate.promise
      throw new Error('Disk full')
    })
    // Queued before the failure: its success must not wipe the error the lifter has not seen yet.
    const queuedBehind = q.run(async () => {})
    gate.resolve()
    await failing
    await queuedBehind
    expect(error).toBe('Disk full')
    // A new action after the error was shown clears it once it works.
    await q.run(async () => {})
    expect(error).toBeNull()
  })

  it('after a final write (Finish) starts, later writes are refused until it settles', async () => {
    const q = createMutationQueue({ onError: () => {} })
    const gate = deferred()
    const ran: string[] = []
    const finish = q.runFinal(async () => {
      await gate.promise
      ran.push('finish')
    })
    const stepper = q.run(async () => void ran.push('stepper'))
    const second = q.runFinal(async () => void ran.push('finish again'))
    gate.resolve()
    await expect(finish).resolves.toBe(true)
    await expect(stepper).resolves.toBe(false)
    await expect(second).resolves.toBe(false)
    expect(ran).toEqual(['finish'])
    // A failed finish leaves the workout open and usable again.
    await q.runFinal(async () => {
      throw new Error('quota')
    })
    await expect(q.run(async () => {})).resolves.toBe(true)
  })
})
