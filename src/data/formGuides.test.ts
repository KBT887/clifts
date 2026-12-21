import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildFormGuideData, FORM_GUIDE_COPY } from '../../scripts/form-guide-copy.mjs'
import { currentDemoUrls, demoDisclosureText, demoFor, formGuideJsonUrl, formGuideUrlsManifestUrl, hasFormGuide } from './demos'
import { clearFormGuideCache, formGuideCoachLine, getCachedFormGuide, isValidFormGuide, loadFormGuide } from './formGuides'

const BENCH_SLOTS = {
  stage: '11111111',
  rep: '22222222',
  orbit: '33333333',
  chest: '44444444',
  wrists_ok: '55555555',
  wrists_err: '66666666',
  elbows_ok: '77777777',
  elbows_err: '88888888',
  hips_ok: '99999999',
  hips_err: 'aaaaaaaa',
  heels_ok: 'bbbbbbbb',
  heels_err: 'cccccccc',
}

afterEach(() => {
  vi.unstubAllGlobals()
  clearFormGuideCache()
})

describe('formGuides & runtime-cached 3D metadata', () => {
  it('returns undefined safely when __FORM_GUIDES__ is absent', async () => {
    expect(hasFormGuide('barbell_bench_press')).toBe(false)
    expect(formGuideJsonUrl('barbell_bench_press')).toBeUndefined()
    expect(await loadFormGuide('barbell_bench_press')).toBeUndefined()
  })

  it('prefers the 3D anatomy stage clip while preserving Theo/Tess disclosure copy', () => {
    vi.stubGlobal('__LIFT_DEMOS__', {
      barbell_bench_press: 'mdeadbeef',
      barbell_back_squat: 'fcafebabe',
    })
    vi.stubGlobal('__FORM_GUIDES__', { barbell_bench_press: '11111111.aaaa2222' })
    vi.stubGlobal('__FORM_GUIDE_URLS_FILE__', '/form-guides/urls.99998888.json')

    expect(demoDisclosureText('theo')).toBe('Animated demo. Theo is not a real person.')
    expect(demoDisclosureText('tess')).toBe('Animated demo. Tess is not a real person.')
    expect(demoDisclosureText('anatomy')).toBe('3D anatomy demo. General technique guide.')

    expect(demoFor('barbell_bench_press')).toEqual({
      liftId: 'barbell_bench_press',
      coach: 'anatomy',
      video: '/demos/fg_barbell_bench_press_stage.11111111.mp4',
      poster: '/demos/fg_barbell_bench_press_stage.11111111.webp',
    })
    expect(formGuideJsonUrl('barbell_bench_press')).toBe('/form-guides/barbell_bench_press.aaaa2222.json')
    expect(formGuideUrlsManifestUrl()).toBe('/form-guides/urls.99998888.json')
    expect(demoFor('barbell_back_squat')).toEqual({
      liftId: 'barbell_back_squat',
      coach: 'tess',
      video: '/demos/barbell_back_squat.cafebabe.mp4',
      poster: '/demos/barbell_back_squat.cafebabe.webp',
    })

    const urls = currentDemoUrls()
    expect(urls.has('/demos/fg_barbell_bench_press_stage.11111111.mp4')).toBe(true)
    expect(urls.has('/demos/fg_barbell_bench_press_stage.11111111.webp')).toBe(true)
  })

  it('loads and caches runtime FormGuide JSON via loadFormGuide', async () => {
    const built = buildFormGuideData('barbell_bench_press', BENCH_SLOTS)!
    vi.stubGlobal('__FORM_GUIDES__', { barbell_bench_press: '11111111.deadbeef' })
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(built), { status: 200 }))

    expect(getCachedFormGuide('barbell_bench_press')).toBeUndefined()
    const g1 = await loadFormGuide('barbell_bench_press', fetchMock as unknown as typeof fetch)
    expect(g1).toEqual(built)
    expect(fetchMock).toHaveBeenCalledWith('/form-guides/barbell_bench_press.deadbeef.json')
    expect(getCachedFormGuide('barbell_bench_press')).toEqual(built)

    // Repeat call hits memory cache without another fetch.
    const g2 = await loadFormGuide('barbell_bench_press', fetchMock as unknown as typeof fetch)
    expect(g2).toEqual(built)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps all 75 Form Guide copy entries compact (<= 7 char labels), calm (no !), and valid', () => {
    const liftIds = Object.keys(FORM_GUIDE_COPY)
    expect(liftIds.length).toBe(75)
    for (const id of liftIds) {
      const entry = FORM_GUIDE_COPY[id]
      expect(entry.overviewCue).not.toContain('!')
      expect(entry.overviewNote).not.toContain('!')
      expect(entry.checkpoints.length).toBe(5)
      for (const cp of entry.checkpoints) {
        expect(cp.label.length).toBeLessThanOrEqual(7)
        expect(cp.do).not.toContain('!')
        expect(cp.feel).not.toContain('!')
        if (cp.watchFor) expect(cp.watchFor).not.toContain('!')
        if (cp.mistake) expect(cp.mistake).not.toContain('!')
        if (cp.why) expect(cp.why).not.toContain('!')
      }
      const ov = formGuideCoachLine(null, false, 'female', 'explain', entry.overviewCue, entry.overviewNote)
      expect(ov.detail).toBe(entry.overviewNote)
    }
  })

  it('adapts formGuideCoachLine cleanly to Theo/Tess, all 3 styles, and correct/mistake states without exclamation marks', () => {
    const guide = buildFormGuideData('barbell_bench_press', BENCH_SLOTS)!
    const wrists = guide.checkpoints.find((c: { id: string }) => c.id === 'wrists')!
    for (const sex of ['male', 'female'] as const) {
      for (const style of ['explain', 'encouraging', 'straight'] as const) {
        for (const isMistake of [false, true]) {
          const line = formGuideCoachLine(wrists, isMistake, sex, style, guide.overviewCue)
          expect(line.headline.length).toBeGreaterThan(5)
          expect(line.detail.length).toBeGreaterThan(5)
          expect(line.headline).not.toContain('!')
          expect(line.detail).not.toContain('!')
        }
      }
    }
  })
})

describe('Form Guide JSON validation', () => {
  const built = () => structuredClone(buildFormGuideData('barbell_bench_press', BENCH_SLOTS)!) as unknown as Record<string, unknown>

  it('accepts the build output', () => {
    expect(isValidFormGuide(built(), 'barbell_bench_press')).toBe(true)
  })

  it.each([
    ['wrong lift', (g: Record<string, unknown>) => { g.liftId = 'barbell_back_squat' }],
    ['no rep media', (g: Record<string, unknown>) => { delete g.rep }],
    ['empty rep video', (g: Record<string, unknown>) => { (g.rep as Record<string, unknown>).video = '' }],
    ['missing rep poster', (g: Record<string, unknown>) => { delete (g.rep as Record<string, unknown>).poster }],
    ['missing orbit video', (g: Record<string, unknown>) => { delete (g.orbit as Record<string, unknown>).video }],
    ['numeric orbit poster', (g: Record<string, unknown>) => { (g.orbit as Record<string, unknown>).poster = 7 }],
    ['no checkpoints', (g: Record<string, unknown>) => { g.checkpoints = [] }],
    ['checkpoint without image', (g: Record<string, unknown>) => { delete (g.checkpoints as Record<string, unknown>[])[0].correctImage }],
    ['checkpoint without id', (g: Record<string, unknown>) => { delete (g.checkpoints as Record<string, unknown>[])[1].id }],
    ['null checkpoint', (g: Record<string, unknown>) => { (g.checkpoints as unknown[])[2] = null }],
    ['numeric mistake copy', (g: Record<string, unknown>) => { (g.checkpoints as Record<string, unknown>[])[0].mistake = 7 }],
    ['missing overview note', (g: Record<string, unknown>) => { delete g.overviewNote }],
  ])('rejects JSON with %s', (_name, mutate) => {
    const g = built()
    mutate(g)
    expect(isValidFormGuide(g, 'barbell_bench_press')).toBe(false)
  })

  it('rejects non-objects', () => {
    for (const v of [null, undefined, 'guide', 3, []]) expect(isValidFormGuide(v, 'barbell_bench_press')).toBe(false)
  })

  it('loadFormGuide neither returns nor caches malformed JSON', async () => {
    vi.stubGlobal('__FORM_GUIDES__', { barbell_bench_press: '11111111.deadbeef' })
    const g = built()
    delete (g.orbit as Record<string, unknown>).video
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(g), { status: 200 }))
    expect(await loadFormGuide('barbell_bench_press', fetchMock as unknown as typeof fetch)).toBeUndefined()
    expect(getCachedFormGuide('barbell_bench_press')).toBeUndefined()
  })

  it('loadFormGuide resolves undefined offline and loads on a later retry', async () => {
    vi.stubGlobal('__FORM_GUIDES__', { barbell_bench_press: '11111111.deadbeef' })
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    expect(await loadFormGuide('barbell_bench_press', offline as unknown as typeof fetch)).toBeUndefined()
    const online = vi.fn(async () => new Response(JSON.stringify(built()), { status: 200 }))
    expect(await loadFormGuide('barbell_bench_press', online as unknown as typeof fetch)).toBeDefined()
  })
})
