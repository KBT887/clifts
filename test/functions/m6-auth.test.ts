import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AuthError, bytesToBase64Url, resetJwksCache, verifyBearerJwt } from '../../functions/lib/auth'
import { generateTestRsaKey, jwksResponse, signRs256Jwt, type TestRsaKey } from './jwtHelper'

const ISSUER = 'https://clerk.clifts.example'
const NOW_MS = Date.parse('2026-12-13T18:00:00Z')
const NOW_SEC = Math.floor(NOW_MS / 1000)

let key1: TestRsaKey
let key2: TestRsaKey

beforeAll(async () => {
  key1 = await generateTestRsaKey('kid-1')
  key2 = await generateTestRsaKey('kid-2')
})

afterEach(() => {
  resetJwksCache()
})

describe('Web Crypto RS256 JWKS JWT verification', () => {
  it('verifies a valid RS256 JWT and caches JWKS across calls', async () => {
    const fetchFn = vi.fn(async () => jwksResponse([key1]))
    const token = await signRs256Jwt(key1, {
      iss: ISSUER,
      sub: 'user_abc123',
      exp: NOW_SEC + 300,
      nbf: NOW_SEC - 5,
      iat: NOW_SEC - 5,
      aud: 'clifts-app',
      azp: 'https://clifts.ghostaistudio.dev',
    })

    const cfg = {
      issuer: ISSUER,
      audience: 'clifts-app',
      authorizedParties: ['https://clifts.ghostaistudio.dev'],
      now: () => NOW_MS,
      fetchFn: fetchFn as unknown as typeof fetch,
    }
    const id1 = await verifyBearerJwt(token, cfg)
    const id2 = await verifyBearerJwt(token, cfg)
    expect(id1).toEqual({
      issuer: ISSUER,
      subject: 'user_abc123',
      azp: 'https://clifts.ghostaistudio.dev',
      expiresAt: (NOW_SEC + 300) * 1000,
    })
    expect(id2.subject).toBe('user_abc123')
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('refreshes JWKS once on key rotation (unknown kid) after the minimum refresh gap', async () => {
    let activeKeys: TestRsaKey[] = [key1]
    const fetchFn = vi.fn(async () => jwksResponse(activeKeys))
    let clock = NOW_MS

    const token1 = await signRs256Jwt(key1, { iss: ISSUER, sub: 'user_1', exp: NOW_SEC + 600 })
    await verifyBearerJwt(token1, { issuer: ISSUER, now: () => clock, fetchFn: fetchFn as unknown as typeof fetch })
    expect(fetchFn).toHaveBeenCalledTimes(1)

    // Clerk rotates to key2 45 seconds later.
    activeKeys = [key2]
    clock += 45_000
    const token2 = await signRs256Jwt(key2, { iss: ISSUER, sub: 'user_2', exp: NOW_SEC + 600 })
    const verified = await verifyBearerJwt(token2, { issuer: ISSUER, now: () => clock, fetchFn: fetchFn as unknown as typeof fetch })
    expect(verified.subject).toBe('user_2')
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('rejects alg=none, alg=HS256, tampered payload, wrong signature, expired, wrong iss/aud/azp', async () => {
    const fetchFn = vi.fn(async () => jwksResponse([key1]))
    const cfg = {
      issuer: ISSUER,
      audience: 'clifts-app',
      authorizedParties: ['https://clifts.ghostaistudio.dev'],
      now: () => NOW_MS,
      fetchFn: fetchFn as unknown as typeof fetch,
    }

    const base = {
      iss: ISSUER,
      sub: 'user_1',
      exp: NOW_SEC + 300,
      aud: 'clifts-app',
      azp: 'https://clifts.ghostaistudio.dev',
    }

    // alg: none attack
    const algNone = `${bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'none', typ: 'JWT' })))}.${bytesToBase64Url(new TextEncoder().encode(JSON.stringify(base)))}.`
    await expect(verifyBearerJwt(algNone, cfg)).rejects.toThrow(AuthError)

    // alg: HS256 confusion attack
    const algHs = await signRs256Jwt(key1, base, { alg: 'HS256' })
    await expect(verifyBearerJwt(algHs, cfg)).rejects.toThrow(/Unsupported JWT algorithm/)

    // Tampered payload with original signature
    const valid = await signRs256Jwt(key1, base)
    const parts = valid.split('.')
    const forgedPayload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ ...base, sub: 'user_admin' })))
    await expect(verifyBearerJwt(`${parts[0]}.${forgedPayload}.${parts[2]}`, cfg)).rejects.toThrow(/Invalid token signature/)

    // Signed by unknown key2 when JWKS only has key1
    const wrongKey = await signRs256Jwt(key2, base, { kid: key1.kid })
    await expect(verifyBearerJwt(wrongKey, cfg)).rejects.toThrow(/Invalid token signature/)

    // Expired past 30s skew
    const expired = await signRs256Jwt(key1, { ...base, exp: NOW_SEC - 31 })
    await expect(verifyBearerJwt(expired, cfg)).rejects.toThrow(/expired/)

    // Not yet active (nbf)
    const early = await signRs256Jwt(key1, { ...base, nbf: NOW_SEC + 60 })
    await expect(verifyBearerJwt(early, cfg)).rejects.toThrow(/not active/)

    // Wrong issuer
    const wrongIss = await signRs256Jwt(key1, { ...base, iss: 'https://evil.example' })
    await expect(verifyBearerJwt(wrongIss, cfg)).rejects.toThrow(/issuer/)

    // Wrong audience
    const wrongAud = await signRs256Jwt(key1, { ...base, aud: 'other-app' })
    await expect(verifyBearerJwt(wrongAud, cfg)).rejects.toThrow(/audience/)

    // Disallowed azp
    const wrongAzp = await signRs256Jwt(key1, { ...base, azp: 'https://evil.example' })
    await expect(verifyBearerJwt(wrongAzp, cfg)).rejects.toThrow(/authorized party/)
  })

  it('returns 503 AuthError when JWKS cannot be fetched', async () => {
    const fetchFn = vi.fn(async () => new Response('down', { status: 500 }))
    const token = await signRs256Jwt(key1, { iss: ISSUER, sub: 'user_1', exp: NOW_SEC + 300 })
    await expect(
      verifyBearerJwt(token, { issuer: ISSUER, now: () => NOW_MS, fetchFn: fetchFn as unknown as typeof fetch }),
    ).rejects.toMatchObject({ status: 503 })
  })
})
