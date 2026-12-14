import { afterEach, describe, expect, it, vi } from 'vitest'
import { hapticImpact, hapticNotification, hapticSelection, setHapticsDriver, type HapticsDriver } from './haptics'
import { vibrateRestDone } from './restTimer'

describe('haptics bridge', () => {
  afterEach(() => {
    setHapticsDriver(null)
    vi.restoreAllMocks()
  })

  it('routes selection, impact, and notification to an injected native driver', () => {
    const calls: string[] = []
    const driver: HapticsDriver = {
      selection: () => {
        calls.push('selection')
      },
      impact: (style) => {
        calls.push(`impact:${style}`)
      },
      notification: (type) => {
        calls.push(`notification:${type}`)
      },
    }
    setHapticsDriver(driver)

    hapticSelection()
    hapticImpact('light')
    hapticImpact('medium')
    hapticImpact('heavy')
    hapticNotification('success')
    hapticNotification('warning')
    hapticNotification('error')
    vibrateRestDone()

    expect(calls).toEqual([
      'selection',
      'impact:light',
      'impact:medium',
      'impact:heavy',
      'notification:success',
      'notification:warning',
      'notification:error',
      'notification:success',
    ])
  })

  it('falls back cleanly to navigator.vibrate on web browsers', () => {
    const vibrate = vi.fn()
    const origNav = globalThis.navigator
    Object.defineProperty(globalThis, 'navigator', {
      value: { vibrate },
      configurable: true,
    })
    try {
      hapticSelection()
      hapticImpact('medium')
      vibrateRestDone()
      expect(vibrate).toHaveBeenNthCalledWith(1, 10)
      expect(vibrate).toHaveBeenNthCalledWith(2, 16)
      expect(vibrate).toHaveBeenNthCalledWith(3, [200, 100, 200])
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true })
    }
  })

  it('swallows synchronous throws and async rejections so gestures never crash', async () => {
    setHapticsDriver({
      selection: () => {
        throw new Error('hardware unavailable')
      },
      impact: () => Promise.reject(new Error('taptic rejected')),
      notification: () => Promise.reject(new Error('notify rejected')),
    })

    expect(() => hapticSelection()).not.toThrow()
    expect(() => hapticImpact('heavy')).not.toThrow()
    expect(() => hapticNotification('error')).not.toThrow()
    await Promise.resolve()
  })
})
