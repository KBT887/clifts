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
    expect(APP_SHARE_DATA.url).toBe('https://get.clifts.ghostaistudio.dev/')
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

  it('invokes navigator.share synchronously before any microtask so iOS Safari user activation holds', async () => {
    let calledSync = false
    const share = vi.fn(() => {
      calledSync = true
      return Promise.resolve()
    })
    vi.stubGlobal('navigator', { share })

    const p = shareApp()
    expect(calledSync).toBe(true)
    expect(await p).toBe('shared')
  })

  it('guards against double-tap while a phone share sheet is open and ignores InvalidStateError', async () => {
    let resolveShare!: () => void
    const share = vi.fn(() => new Promise<void>((r) => { resolveShare = r }))
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { share, clipboard: { writeText } })

    const first = shareApp()
    expect(await shareApp()).toBe('cancelled')
    expect(share).toHaveBeenCalledTimes(1)
    expect(writeText).not.toHaveBeenCalled()
    resolveShare()
    expect(await first).toBe('shared')

    const busy = vi.fn().mockRejectedValue(new DOMException('Busy', 'InvalidStateError'))
    vi.stubGlobal('navigator', { share: busy, clipboard: { writeText } })
    expect(await shareApp()).toBe('cancelled')
    expect(writeText).not.toHaveBeenCalled()
  })

  it('falls back synchronously to a URL-only native share when canShare rejects the full payload', async () => {
    const canShare = vi.fn().mockReturnValue(false)
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { canShare, share })

    expect(await shareApp()).toBe('shared')
    expect(share).toHaveBeenCalledWith({ url: APP_SHARE_DATA.url })
  })

  it('falls back to execCommand copy when Web Share and Clipboard API are unavailable', async () => {
    vi.stubGlobal('navigator', {})
    const execCommand = vi.fn().mockReturnValue(true)
    const select = vi.fn()
    const setSelectionRange = vi.fn()
    const remove = vi.fn()
    const setAttribute = vi.fn()
    const appendChild = vi.fn()
    vi.stubGlobal('document', {
      body: { appendChild },
      execCommand,
      createElement: () => ({ value: '', style: { cssText: '' }, setAttribute, select, setSelectionRange, remove }),
    })

    expect(await shareApp()).toBe('copied')
    expect(appendChild).toHaveBeenCalledTimes(1)
    expect(select).toHaveBeenCalledTimes(1)
    expect(setSelectionRange).toHaveBeenCalledWith(0, APP_SHARE_DATA.url.length)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('returns unavailable safely when both Web Share and clipboard fail or are absent', async () => {
    vi.stubGlobal('navigator', {})
    expect(await shareApp()).toBe('unavailable')

    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } })
    expect(await shareApp()).toBe('unavailable')
  })
})
