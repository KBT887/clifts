import { describe, expect, it, vi } from 'vitest'
import {
  base64UrlDecode,
  base64UrlEncode,
  buildVapidAuthHeader,
  encryptWebPushPayload,
  isAllowedPushEndpoint,
  sendWebPush,
  type PushSubscriptionData,
} from '../../workers/rest-push/src/webpush'
import worker, {
  RestTimerAlarmDO,
  type DurableObjectStateLike,
  type Env,
} from '../../workers/rest-push/src/index'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function concatBytes(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0
  for (const part of parts) total += part.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

async function hmacSha256(keyBytes: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, data)
  return new Uint8Array(sig)
}

async function generateVapidKeyPair() {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey))
  const privJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)
  if (!privJwk.d) throw new Error('Expected private JWK d coordinate')
  return {
    keyPair,
    publicKeyB64: base64UrlEncode(pubRaw),
    privateKeyB64: privJwk.d,
  }
}

async function generateSubscriberKeys() {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey))
  const authSecret = crypto.getRandomValues(new Uint8Array(16))
  return {
    keyPair,
    uaPublic,
    authSecret,
    p256dhB64: base64UrlEncode(uaPublic),
    authB64: base64UrlEncode(authSecret),
  }
}

/** Independent RFC 8188 + RFC 8291 (`aes128gcm`) decryptor using the subscriber's private ECDH key. */
async function decryptAes128GcmPayload(
  encrypted: Uint8Array,
  subscriberPrivateKey: CryptoKey,
  uaPublic: Uint8Array<ArrayBuffer>,
  authSecret: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  expect(encrypted.byteLength).toBeGreaterThan(86)
  const salt = encrypted.slice(0, 16)
  const rs = new DataView(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength).getUint32(16, false)
  expect(rs).toBe(4096)
  const idlen = encrypted[20]
  expect(idlen).toBe(65)

  const asPublic = encrypted.slice(21, 21 + idlen)
  expect(asPublic[0]).toBe(0x04)
  const ciphertext = encrypted.slice(21 + idlen)

  const asPublicKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asPublicKey }, subscriberPrivateKey, 256),
  )

  const prkKey = await hmacSha256(authSecret, ecdhSecret)
  const keyInfo = concatBytes(textEncoder.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([0x01]))
  const ikm = await hmacSha256(prkKey, keyInfo)

  const prk = await hmacSha256(salt, ikm)
  const cek = (await hmacSha256(prk, textEncoder.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16)
  const nonce = (await hmacSha256(prk, textEncoder.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12)

  const cekKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt'])
  const decryptedRecord = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cekKey, ciphertext),
  )

  // Strip trailing zero padding (none expected) and verify final-record 0x02 delimiter.
  let end = decryptedRecord.byteLength - 1
  while (end >= 0 && decryptedRecord[end] === 0x00) end -= 1
  expect(decryptedRecord[end]).toBe(0x02)
  return decryptedRecord.slice(0, end)
}

function createMockDurableObjectState() {
  const store = new Map<string, unknown>()
  let alarmTime: number | null = null
  let deleteAllCalls = 0
  let deleteAlarmCalls = 0

  const state: DurableObjectStateLike = {
    storage: {
      async get<T = unknown>(key: string): Promise<T | undefined> {
        return store.get(key) as T | undefined
      },
      async put<T>(key: string, value: T): Promise<void> {
        store.set(key, structuredClone(value))
      },
      async delete(key: string): Promise<boolean> {
        return store.delete(key)
      },
      async deleteAll(): Promise<void> {
        deleteAllCalls += 1
        store.clear()
      },
      async getAlarm(): Promise<number | null> {
        return alarmTime
      },
      async setAlarm(scheduledTime: number | Date): Promise<void> {
        alarmTime = scheduledTime instanceof Date ? scheduledTime.getTime() : scheduledTime
      },
      async deleteAlarm(): Promise<void> {
        deleteAlarmCalls += 1
        alarmTime = null
      },
    },
  }

  return {
    state,
    store,
    get alarmTime() {
      return alarmTime
    },
    get deleteAllCalls() {
      return deleteAllCalls
    },
    get deleteAlarmCalls() {
      return deleteAlarmCalls
    },
  }
}

describe('isAllowedPushEndpoint', () => {
  it('allows Apple, FCM, Mozilla, and Windows HTTPS push endpoints', () => {
    const allowed = [
      'https://web.push.apple.com/QABC123xyz',
      'https://api.push.apple.com/3/device/abc123',
      'https://fcm.googleapis.com/fcm/send/dG9rZW4',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAAA',
      'https://wns2-bl2p.notify.windows.com/w/?token=AwYAAAA',
    ]
    for (const endpoint of allowed) {
      expect(isAllowedPushEndpoint(endpoint), endpoint).toBe(true)
    }
  })

  it('rejects non-HTTPS, local, SSRF, credential, port, and lookalike endpoints', () => {
    const blocked = [
      'http://fcm.googleapis.com/fcm/send/token',
      'http://web.push.apple.com/abc',
      'https://127.0.0.1/push',
      'https://localhost/push',
      'https://[::1]/push',
      'https://evil.com/push',
      'https://web.push.apple.com.evil.com/push',
      'https://fcm.googleapis.com.evil.com/push',
      'https://notify.windows.com/push',
      'https://push.apple.com/push',
      'https://user:pass@fcm.googleapis.com/fcm/send/token',
      'https://fcm.googleapis.com:8443/fcm/send/token',
      'not-a-url',
      '',
    ]
    for (const endpoint of blocked) {
      expect(isAllowedPushEndpoint(endpoint), endpoint).toBe(false)
    }
  })
})

describe('buildVapidAuthHeader', () => {
  it('builds an RFC 8292 VAPID header whose ES256 JWT verifies with Web Crypto', async () => {
    const { keyPair, publicKeyB64, privateKeyB64 } = await generateVapidKeyPair()
    const nowSec = 1_760_000_000
    const subject = 'mailto:push@clifts.ghostaistudio.dev'
    const endpoint = 'https://fcm.googleapis.com/fcm/send/test-sub-123'

    const header = await buildVapidAuthHeader({
      endpoint,
      subject,
      publicKeyB64,
      privateKeyB64,
      nowSec,
    })

    const match = /^vapid t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(header)
    expect(match).not.toBeNull()
    const [, hB64, pB64, sB64, kB64] = match!

    expect(kB64).toBe(publicKeyB64)

    const jwtHeader = JSON.parse(textDecoder.decode(base64UrlDecode(hB64))) as Record<string, unknown>
    const jwtPayload = JSON.parse(textDecoder.decode(base64UrlDecode(pB64))) as Record<string, unknown>
    expect(jwtHeader).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(jwtPayload).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: nowSec + 12 * 3600,
      sub: subject,
    })

    const sigBytes = base64UrlDecode(sB64)
    expect(sigBytes.byteLength).toBe(64)

    const verified = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      keyPair.publicKey,
      sigBytes,
      textEncoder.encode(`${hB64}.${pB64}`),
    )
    expect(verified).toBe(true)

    // Tampered payload must fail verification.
    const tampered = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      keyPair.publicKey,
      sigBytes,
      textEncoder.encode(`${hB64}.${pB64}x`),
    )
    expect(tampered).toBe(false)
  })
})

describe('encryptWebPushPayload', () => {
  it('encrypts per RFC 8291/8188 aes128gcm and round-trip decrypts byte-for-byte', async () => {
    const subscriber = await generateSubscriberKeys()
    const originalObj = { title: 'Rest done', body: 'Set 2 · Bench press 185 lb' }
    const originalBytes = textEncoder.encode(JSON.stringify(originalObj))

    const encrypted = await encryptWebPushPayload({
      payloadBytes: originalBytes,
      p256dhB64: subscriber.p256dhB64,
      authB64: subscriber.authB64,
    })

    // Exact RFC 8188 wire length: 86-byte header + plaintext + 1 delimiter + 16-byte GCM tag.
    expect(encrypted.byteLength).toBe(86 + originalBytes.byteLength + 1 + 16)

    const decrypted = await decryptAes128GcmPayload(
      encrypted,
      subscriber.keyPair.privateKey,
      subscriber.uaPublic,
      subscriber.authSecret,
    )

    expect(Array.from(decrypted)).toEqual(Array.from(originalBytes))
    expect(JSON.parse(textDecoder.decode(decrypted))).toEqual(originalObj)
  })

  it('produces fresh salt and ephemeral key on every encryption call', async () => {
    const subscriber = await generateSubscriberKeys()
    const payloadBytes = textEncoder.encode('{"title":"Rest done"}')

    const first = await encryptWebPushPayload({
      payloadBytes,
      p256dhB64: subscriber.p256dhB64,
      authB64: subscriber.authB64,
    })
    const second = await encryptWebPushPayload({
      payloadBytes,
      p256dhB64: subscriber.p256dhB64,
      authB64: subscriber.authB64,
    })

    expect(base64UrlEncode(first.slice(0, 16))).not.toBe(base64UrlEncode(second.slice(0, 16)))
    expect(base64UrlEncode(first.slice(21, 86))).not.toBe(base64UrlEncode(second.slice(21, 86)))
  })
})

describe('sendWebPush', () => {
  it('rejects disallowed push endpoints before invoking fetch', async () => {
    const vapid = await generateVapidKeyPair()
    const subscriber = await generateSubscriberKeys()
    const mockFetch = vi.fn<typeof fetch>()

    await expect(
      sendWebPush({
        subscription: {
          endpoint: 'https://127.0.0.1/ssrf',
          keys: { p256dh: subscriber.p256dhB64, auth: subscriber.authB64 },
        },
        payload: { title: 'Rest done', body: 'Go' },
        vapid: {
          subject: 'mailto:push@clifts.ghostaistudio.dev',
          publicKey: vapid.publicKeyB64,
          privateKey: vapid.privateKeyB64,
        },
        fetchImpl: mockFetch,
      }),
    ).rejects.toThrow(/Disallowed push endpoint/)

    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('sends POST with VAPID, aes128gcm, TTL, Urgency headers and decryptable body', async () => {
    const vapid = await generateVapidKeyPair()
    const subscriber = await generateSubscriberKeys()
    const endpoint = 'https://web.push.apple.com/QTestSubscription123'
    const mockFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }))

    const res = await sendWebPush({
      subscription: {
        endpoint,
        keys: { p256dh: subscriber.p256dhB64, auth: subscriber.authB64 },
      },
      payload: { title: 'Rest done', body: 'Set 2 · Bench press 185 lb' },
      vapid: {
        subject: 'mailto:push@clifts.ghostaistudio.dev',
        publicKey: vapid.publicKeyB64,
        privateKey: vapid.privateKeyB64,
      },
      fetchImpl: mockFetch,
    })

    expect(res.status).toBe(201)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [calledUrl, init] = mockFetch.mock.calls[0]
    expect(calledUrl).toBe(endpoint)
    expect(init?.method).toBe('POST')
    expect(init?.redirect).toBe('error')

    const headers = new Headers(init?.headers)
    expect(headers.get('Authorization')).toMatch(/^vapid t=[^,]+, k=/)
    expect(headers.get('Content-Encoding')).toBe('aes128gcm')
    expect(headers.get('Content-Type')).toBe('application/octet-stream')
    expect(headers.get('TTL')).toBe('120')
    expect(headers.get('Urgency')).toBe('high')

    const decrypted = await decryptAes128GcmPayload(
      init?.body as Uint8Array,
      subscriber.keyPair.privateKey,
      subscriber.uaPublic,
      subscriber.authSecret,
    )
    expect(JSON.parse(textDecoder.decode(decrypted))).toEqual({
      title: 'Rest done',
      body: 'Set 2 · Bench press 185 lb',
    })
  })
})

describe('RestTimerAlarmDO lifecycle', () => {
  async function setupDO(fetchImpl: typeof fetch) {
    const vapid = await generateVapidKeyPair()
    const subscriber = await generateSubscriberKeys()
    const mockState = createMockDurableObjectState()
    const env: Env = {
      VAPID_PUBLIC_KEY: vapid.publicKeyB64,
      VAPID_PRIVATE_KEY: vapid.privateKeyB64,
      VAPID_SUBJECT: 'mailto:push@clifts.ghostaistudio.dev',
    }
    const doInstance = new RestTimerAlarmDO(mockState.state, env, fetchImpl)
    const subscription: PushSubscriptionData = {
      endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/sub-abc',
      keys: { p256dh: subscriber.p256dhB64, auth: subscriber.authB64 },
    }
    return { doInstance, mockState, vapid, subscriber, subscription }
  }

  it('schedules, reschedules atomically, deletes storage immediately on alarm, and delivers decrypted push', async () => {
    let storageSizeDuringFetch = -1
    let capturedBody: Uint8Array | null = null
    let capturedAuth: string | null = null
    let mockStateRef: ReturnType<typeof createMockDurableObjectState> | null = null

    const mockFetch = vi.fn<typeof fetch>(async (_input, init) => {
      storageSizeDuringFetch = mockStateRef?.store.size ?? -1
      capturedBody = init?.body as Uint8Array
      capturedAuth = new Headers(init?.headers).get('Authorization')
      return new Response(null, { status: 201 })
    })

    const { doInstance, mockState, subscriber, subscription } = await setupDO(mockFetch)
    mockStateRef = mockState

    const firstFireAt = Date.now() + 90_000
    const res1 = await doInstance.fetch(
      new Request('https://do.internal/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription,
          title: 'Rest done',
          body: 'Set 1 · Squat 225 lb',
          tag: 'clifts-rest',
          url: '/workout',
          fireAtMs: firstFireAt,
        }),
      }),
    )
    expect(res1.status).toBe(202)
    expect(mockState.alarmTime).toBe(firstFireAt)
    expect(mockState.store.has('pending')).toBe(true)

    // Reschedule atomically replaces both payload and alarm timestamp.
    const secondFireAt = Date.now() + 120_000
    const res2 = await doInstance.fetch(
      new Request('https://do.internal/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription,
          title: 'Rest done',
          body: 'Set 2 · Bench press 185 lb',
          tag: 'clifts-rest',
          url: '/workout',
          fireAtMs: secondFireAt,
        }),
      }),
    )
    expect(res2.status).toBe(202)
    expect(mockState.alarmTime).toBe(secondFireAt)

    // Fire alarm.
    await doInstance.alarm()

    expect(mockFetch).toHaveBeenCalledTimes(1)
    // Storage was deleted BEFORE the outbound push fetch was sent.
    expect(storageSizeDuringFetch).toBe(0)
    expect(mockState.store.size).toBe(0)
    expect(mockState.deleteAllCalls).toBe(1)
    expect(capturedAuth).toMatch(/^vapid t=[^,]+, k=/)

    const decrypted = await decryptAes128GcmPayload(
      capturedBody!,
      subscriber.keyPair.privateKey,
      subscriber.uaPublic,
      subscriber.authSecret,
    )
    expect(JSON.parse(textDecoder.decode(decrypted))).toEqual({
      title: 'Rest done',
      body: 'Set 2 · Bench press 185 lb',
      tag: 'clifts-rest',
      url: '/workout',
    })
  })

  it('cancels a scheduled alarm and clears storage so subsequent alarm() is a no-op', async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }))
    const { doInstance, mockState, subscription } = await setupDO(mockFetch)

    const scheduleRes = await doInstance.fetch(
      new Request('https://do.internal/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription,
          title: 'Rest done',
          body: 'Set 3 · Deadlift 315 lb',
          tag: 'clifts-rest',
          url: '/',
          fireAtMs: Date.now() + 60_000,
        }),
      }),
    )
    expect(scheduleRes.status).toBe(202)
    expect(mockState.alarmTime).not.toBeNull()

    const cancelRes = await doInstance.fetch(new Request('https://do.internal/cancel', { method: 'POST' }))
    expect(cancelRes.status).toBe(200)
    expect(mockState.alarmTime).toBeNull()
    expect(mockState.store.size).toBe(0)
    expect(mockState.deleteAlarmCalls).toBe(1)
    expect(mockState.deleteAllCalls).toBe(1)

    await doInstance.alarm()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('swallows 404 and 410 expired subscription responses cleanly without throwing', async () => {
    for (const status of [404, 410]) {
      const mockFetch = vi.fn<typeof fetch>(async () => new Response(null, { status }))
      const { doInstance, mockState, subscription } = await setupDO(mockFetch)

      await doInstance.fetch(
        new Request('https://do.internal/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription,
            title: 'Rest done',
            body: 'Next set',
            tag: 'clifts-rest',
            url: '/',
            fireAtMs: Date.now() + 30_000,
          }),
        }),
      )

      await expect(doInstance.alarm()).resolves.toBeUndefined()
      expect(mockFetch).toHaveBeenCalledTimes(1)
      expect(mockState.store.size).toBe(0)
    }
  })

  it('rejects disallowed push endpoints on /schedule without storing or arming an alarm', async () => {
    const mockFetch = vi.fn<typeof fetch>()
    const { doInstance, mockState, subscriber } = await setupDO(mockFetch)

    const res = await doInstance.fetch(
      new Request('https://do.internal/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: {
            endpoint: 'https://web.push.apple.com.evil.com/steal',
            keys: { p256dh: subscriber.p256dhB64, auth: subscriber.authB64 },
          },
          title: 'Rest done',
          body: 'Test',
          tag: 'clifts-rest',
          url: '/',
          fireAtMs: Date.now() + 30_000,
        }),
      }),
    )

    expect(res.status).toBe(400)
    expect(mockState.store.size).toBe(0)
    expect(mockState.alarmTime).toBeNull()
  })

  it('returns 404 on the default Worker HTTP entrypoint', async () => {
    const res = await worker.fetch()
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('Not found')
  })
})
