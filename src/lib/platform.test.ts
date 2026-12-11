import { describe, expect, it } from 'vitest'

import { detectPlatform } from './platform'

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipadOs: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0',
  facebook: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]',
  tiktok: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.0 BytedanceWebview/d8a21c6',
  firefoxAndroid: 'Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
}

describe('detectPlatform', () => {
  it('finds iPhone Safari', () => expect(detectPlatform(UA.iphoneSafari, 5)).toBe('ios-safari'))
  it('finds iPadOS behind its desktop UA by touch', () => expect(detectPlatform(UA.ipadOs, 5)).toBe('ios-safari'))
  it('leaves a real Mac alone', () => expect(detectPlatform(UA.ipadOs, 0)).toBe('other'))
  it.each(['instagram', 'facebook', 'tiktok'] as const)('flags the %s in-app browser', (k) => expect(detectPlatform(UA[k], 5)).toBe('ios-inapp'))
  it('treats Firefox Android as other', () => expect(detectPlatform(UA.firefoxAndroid, 5)).toBe('other'))
})
