import { describe, expect, it } from 'vitest'
import { COMMUNITY_URL, GITHUB_URL, hasLink } from './links'

describe('links', () => {
  it('hides empty or non-https links', () => {
    expect(hasLink('')).toBe(false)
    expect(hasLink('http://github.com/x')).toBe(false)
    expect(hasLink('javascript:alert(1)')).toBe(false)
    expect(hasLink('https://github.com/x')).toBe(true)
  })
  it('points the GitHub and community links at the C\' Lifts repo', () => {
    expect(GITHUB_URL).toBe('https://github.com/KBT887/clifts')
    expect(COMMUNITY_URL).toBe(`${GITHUB_URL}/discussions`)
  })
})
