import { describe, expect, it } from 'vitest'

import { detectPlatform } from './platform'
import { UA_TABLE } from './ua-fixtures'

const ipadDesktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'

// Independent oracle for "positively Safari on iOS/iPadOS": parse comments and product tokens instead of one regex.
function oracleIsSafari(ua: string, touch: number): boolean {
  const comments = [...ua.matchAll(/\(([^()]*)\)/g)].map((m) => m[1])
  const rest = ua.replace(/\([^()]*\)/g, ' ')
  if (/[()]/.test(rest)) return false
  const products = rest.trim().split(/\s+/)
  if (!products.every((p) => /^[A-Za-z]+\/[\w.]+$/.test(p))) return false
  const names = products.map((p) => p.split('/')[0]).join(' ')
  if (comments.length !== 2 || comments[1] !== 'KHTML, like Gecko') return false
  if (/^(iPhone|iPad|iPod touch|iPod); CPU (iPhone )?OS [\d_]+ like Mac OS X$/.test(comments[0])) return names === 'Mozilla AppleWebKit Version Mobile Safari'
  return touch > 1 && /^Macintosh; Intel Mac OS X [\d_]+$/.test(comments[0]) && names === 'Mozilla AppleWebKit Version Safari'
}

// mulberry32: small seeded PRNG so a failure replays exactly.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const TOKENS = [
  'Mozilla/5.0', '(iPhone; CPU iPhone OS 18_1 like Mac OS X)', '(iPad; CPU OS 17_0 like Mac OS X)', '(Macintosh; Intel Mac OS X 10_15_7)',
  'AppleWebKit/605.1.15', '(KHTML, like Gecko)', 'Version/18.1', 'Mobile/15E148', 'Safari/604.1', 'Safari/605.1.15', 'CriOS/153.0',
  'FxiOS/155.0', 'EdgiOS/153.0', 'OPT/6.7.2', 'Brave', 'Ddg/26.6', 'GSA/334.0', '[FBAN/FBIOS;FBAV/577.1]', 'Instagram 393.1.0', '(Linux; Android 14; K)',
  'Chrome/152.0.0.0', 'wv', 'Gecko/20100101', 'Firefox/155.0', 'iPhone', 'Safari', 'Version/', '()', '(', ')', '/', ';', '  ', '\t', 'é', '🙂', 'null',
]

describe('detectPlatform: §11.3 table', () => {
  it.each(UA_TABLE)('$name -> $expect', ({ ua, touch, expect: kind }) => expect(detectPlatform(ua, touch)).toBe(kind))

  it('covers every instruction kind and about 37+ families', () => {
    expect(UA_TABLE.length).toBeGreaterThanOrEqual(37)
    expect(new Set(UA_TABLE.map((r) => r.expect)).size).toBe(11)
  })

  it('the oracle agrees with the table on which rows are Safari', () => {
    for (const r of UA_TABLE) expect(oracleIsSafari(r.ua, r.touch), r.name).toBe(r.expect === 'ios-safari')
  })
})

describe('detectPlatform: iPadOS vs Mac', () => {
  it('iPadOS desktop UA with touch is iOS Safari', () => expect(detectPlatform(ipadDesktopUa, 5)).toBe('ios-safari'))
  it('the same UA on a real Mac is desktop Safari', () => expect(detectPlatform(ipadDesktopUa, 0)).toBe('desktop-safari'))
  it('one touch point (a Mac with a touch device attached) stays a Mac', () => expect(detectPlatform(ipadDesktopUa, 1)).toBe('desktop-safari'))
  it('Chrome on a Mac with touch is not Safari', () =>
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36', 5)).toBe('ios-other'))
  it('Safari 16 on a Mac gets the fallback (no Add to Dock)', () =>
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15', 0)).toBe('unknown'))
})

describe('detectPlatform: 10,000 seeded random user agents never get Safari steps unless positively Safari', () => {
  it('holds for random tokens, mutated real UAs, empty and very long strings', () => {
    const r = rng(20261211)
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]
    const randomChars = (n: number) => Array.from({ length: n }, () => String.fromCharCode(32 + Math.floor(r() * 95))).join('')
    const mutate = (ua: string) => {
      const parts = ua.split(' ')
      const ops = 1 + Math.floor(r() * 3)
      for (let i = 0; i < ops; i++) {
        const at = Math.floor(r() * (parts.length + 1))
        const op = Math.floor(r() * 6)
        if (op === 0) parts.splice(at, 0, pick(TOKENS))
        else if (op === 1 && parts.length > 1) parts.splice(at % parts.length, 1)
        else if (op === 2) parts.splice(at, 0, randomChars(1 + Math.floor(r() * 12)))
        else if (op === 3) parts.push(pick(TOKENS))
        else if (op === 4) parts.unshift(pick(TOKENS))
        else {
          const j = at % parts.length
          const s = parts[j]
          const k = Math.floor(r() * Math.max(1, s.length))
          parts[j] = s.slice(0, k) + randomChars(1) + s.slice(k + 1)
        }
      }
      return parts.join(' ')
    }

    let safariHits = 0
    for (let i = 0; i < 10_000; i++) {
      const kind = r()
      let ua: string
      if (kind < 0.3) ua = Array.from({ length: 1 + Math.floor(r() * 12) }, () => pick(TOKENS)).join(pick([' ', ' ', '', '  ']))
      else if (kind < 0.85) ua = mutate(pick(UA_TABLE).ua)
      else if (kind < 0.9) ua = pick(UA_TABLE).ua // unmutated: keeps the Safari branch exercised
      else if (kind < 0.93) ua = pick(['', ' ', '\n', 'undefined', 'null'])
      else if (kind < 0.97) ua = pick(UA_TABLE).ua.repeat(1 + Math.floor(r() * 200))
      else ua = randomChars(1000 + Math.floor(r() * 20_000))
      const touch = pick([0, 0, 1, 5, 10])
      const p = detectPlatform(ua, touch)
      if (p === 'ios-safari') {
        safariHits++
        expect(oracleIsSafari(ua, touch), `Safari steps for: ${JSON.stringify(ua)} touch=${touch}`).toBe(true)
      }
    }
    expect(safariHits).toBeGreaterThan(0)
  })

  it('any extra token on a real Safari UA drops Safari steps', () => {
    for (const r of UA_TABLE.filter((row) => row.expect === 'ios-safari')) {
      for (const extra of [' CriOS/1', ' Brave', ' [FBAN/FBIOS]', ' Ddg/1', ' OPT/1', ' X']) expect(detectPlatform(r.ua + extra, r.touch)).not.toBe('ios-safari')
    }
  })
})
