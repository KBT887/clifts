import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_SHARE_DATA, shareApp } from './shareApp'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('shareApp', () => {
  it('shares canonical C’ Lifts metadata without user data or tracking params', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })

    const outcome = await shareApp()
    expect(outcome).toBe('shared')
    expect(share).toHaveBeenCalledTimes(1)
    expect(share).toHaveBeenCalledWith(APP_SHARE_DATA)
    expect(APP_SHARE_DATA.url).toBe('https://clifts.ghostaistudio.dev/')
    expect(APP_SHARE_DATA.url).not.toMatch(/[?&]|utm_/i)
    expect(writeText).not.toHaveBeenCalled()
  })

  it('treats native share sheet cancel (AbortError) as a quiet cancel without copying', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'))
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })

    expect(await shareApp()).toBe('cancelled')
    expect(writeText).not.toHaveBeenCalled()
  })

  it('falls back to clipboard when Web Share is unavailable or throws non-AbortError', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    expect(await shareApp()).toBe('copied')
    expect(writeText).toHaveBeenCalledWith(APP_SHARE_DATA.url)

    writeText.mockClear()
    const share = vi.fn().mockRejectedValue(new TypeError('Not supported'))
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })
    expect(await shareApp()).toBe('copied')
    expect(writeText).toHaveBeenCalledWith(APP_SHARE_DATA.url)
  })

  it('returns unavailable safely when both Web Share and clipboard fail or are absent', async () => {
    vi.stubGlobal('navigator', {})
    expect(await shareApp()).toBe('unavailable')

    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } })
    expect(await shareApp()).toBe('unavailable')
  })
})
