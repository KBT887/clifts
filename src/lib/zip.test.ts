import { describe, expect, it } from 'vitest'
import { buildZip, crc32, isZipHeader, MAX_PHOTOS, openZip } from './zip'

const enc = new TextEncoder()

describe('zip archive', () => {
  it('computes standard IEEE CRC-32', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926)
  })

  it('round-trips compressed JSON, stored binary JPEGs, and UTF-8 names', async () => {
    const json = JSON.stringify({ app: 'clifts', rows: Array.from({ length: 80 }, (_, i) => ({ id: i, lift: 'Bench — 185 lb' })) })
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9])
    const zip = await buildZip([
      { name: 'backup.json', data: enc.encode(json), compress: true },
      { name: 'photos/2026-12-13_café.jpg', data: new Blob([fakeJpeg], { type: 'image/jpeg' }) },
    ])
    expect(zip.type).toBe('application/zip')
    expect(isZipHeader(new Uint8Array(await zip.slice(0, 4).arrayBuffer()))).toBe(true)
    // Deflate should visibly shrink repetitive JSON when CompressionStream is present.
    if (typeof CompressionStream !== 'undefined') {
      expect(zip.size).toBeLessThan(json.length)
    }

    const archive = await openZip(zip)
    expect(archive.names).toEqual(['backup.json', 'photos/2026-12-13_café.jpg'])
    expect(await archive.getText('backup.json')).toBe(json)
    const imgBlob = await archive.getBlob('photos/2026-12-13_café.jpg', 'image/jpeg')
    expect(imgBlob?.type).toBe('image/jpeg')
    expect(new Uint8Array(await imgBlob!.arrayBuffer())).toEqual(fakeJpeg)
    expect(await archive.getText('missing.json')).toBeNull()
  })

  it('detects CRC corruption inside an entry', async () => {
    const zip = await buildZip([{ name: 'backup.json', data: enc.encode('{"ok":true}'), compress: false }])
    const bytes = new Uint8Array(await zip.arrayBuffer())
    // Flip a byte inside the stored payload right after the 30 + 11 byte local header.
    bytes[43] ^= 0xff
    const archive = await openZip(new Blob([bytes]))
    await expect(archive.getText('backup.json')).rejects.toThrow(/integrity/)
  })

  it('rejects path traversal names on build and read', async () => {
    await expect(buildZip([{ name: '../evil.json', data: enc.encode('x') }])).rejects.toThrow(/Invalid archive entry/)
    const valid = await buildZip([{ name: 'aa/file.txt', data: enc.encode('hi') }])
    const bytes = new Uint8Array(await valid.arrayBuffer())
    // Patch the central directory filename "aa" -> ".." to simulate a malicious ZIP.
    const idx = new TextDecoder('latin1').decode(bytes).lastIndexOf('aa/file.txt')
    bytes[idx] = 0x2e
    bytes[idx + 1] = 0x2e
    await expect(openZip(new Blob([bytes]))).rejects.toThrow(/unsafe file path/i)
  })

  it('enforces entry and total uncompressed size caps (ZIP-bomb guard)', async () => {
    const payload = enc.encode('A'.repeat(20_000))
    const zip = await buildZip([{ name: 'backup.json', data: payload, compress: true }])
    await expect(openZip(zip, { maxEntryBytes: 1024 })).rejects.toThrow(/too large/)
    await expect(openZip(zip, { maxTotalBytes: 1024 })).rejects.toThrow(/safety size limit/)
  })

  it('reads a 1,000+ photo backup (2,002 entries, past the old 2,000 cap)', async () => {
    expect(MAX_PHOTOS).toBeGreaterThanOrEqual(1000)
    const entries: { name: string; data: Uint8Array; compress: boolean }[] = [
      { name: 'backup.json', data: enc.encode('{"app":"clifts"}'), compress: true },
      { name: 'manifest.json', data: enc.encode('{}'), compress: false },
    ]
    for (let i = 0; i < 1000; i++) {
      const stem = String(i).padStart(4, '0')
      entries.push({ name: `photos/${stem}.jpg`, data: enc.encode(`jpeg-${i}`), compress: false })
      entries.push({ name: `photos/thumbs/${stem}.jpg`, data: enc.encode(`thumb-${i}`), compress: false })
    }
    const zip = await buildZip(entries)
    const archive = await openZip(zip)
    expect(archive.names).toHaveLength(2002)
    expect(await archive.getText('backup.json')).toBe('{"app":"clifts"}')
    expect(await archive.getText('photos/0999.jpg')).toBe('jpeg-999')
    expect(await archive.getText('photos/thumbs/0999.jpg')).toBe('thumb-999')
  })

  it('rejects non-ZIP input cleanly', async () => {
    await expect(openZip(new Blob(['{"app":"clifts"}']))).rejects.toThrow(/not a valid/)
  })
})
