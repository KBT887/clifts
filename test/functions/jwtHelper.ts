// Real Web Crypto RS256 keypair, JWKS generator, and JWT signer for unit, API, and Playwright tests.

import { bytesToBase64Url } from '../../functions/lib/auth.ts'

export interface TestRsaKey {
  kid: string
  privateKey: CryptoKey
  publicJwk: JsonWebKey & { kid: string; use: 'sig'; alg: 'RS256' }
}

export async function generateTestRsaKey(kid = 'key-1'): Promise<TestRsaKey> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  const exported = await crypto.subtle.exportKey('jwk', pair.publicKey)
  return {
    kid,
    privateKey: pair.privateKey,
    publicJwk: {
      ...exported,
      kid,
      use: 'sig',
      alg: 'RS256',
    },
  }
}

function encodeJson(obj: Record<string, unknown>): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(obj)))
}

export async function signRs256Jwt(
  key: TestRsaKey,
  payload: Record<string, unknown>,
  headerOverrides: Record<string, unknown> = {},
): Promise<string> {
  const header = { alg: 'RS256', typ: 'JWT', kid: key.kid, ...headerOverrides }
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`
  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key.privateKey,
    new TextEncoder().encode(signingInput),
  )
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(sigBuf))}`
}

export function jwksResponse(keys: readonly TestRsaKey[]): Response {
  return new Response(JSON.stringify({ keys: keys.map((k) => k.publicJwk) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}
