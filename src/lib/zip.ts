// Minimal, zero-dependency ZIP32 writer and reader for local backup archives.
// Uses STORE (0) for already-compressed JPEGs and native deflate-raw (8) when available for JSON text.

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50
const MAX_ENTRIES = 20_000
// Must stay above backup.ts's JSON-file cap so a ZIP can always wrap any database a JSON export can hold.
const MAX_ENTRY_BYTES = 128 * 1024 * 1024
const MAX_TOTAL_BYTES = 300 * 1024 * 1024
/** Compressed archive size cap, shared by the exporter and the importer so a backup is never bigger than what restores. */
export const MAX_ZIP_FILE_BYTES = 250 * 1024 * 1024
/** backup.json + photos/manifest.json are the only non-photo entries; each photo adds 2 (image + thumb). */
export const MAX_PHOTOS = Math.floor((MAX_ENTRIES - 2) / 2)
const BAD_ZIP = "This file is not a valid C' Lifts ZIP backup."
const DAMAGED = 'This backup archive is damaged.'
const LIMIT_ERR = 'This backup archive exceeds the safety size limit.'
export const ZIP_ENTRY_LIMIT = MAX_ENTRY_BYTES

const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', { fatal: false })
const toBuf = (u: Uint8Array): ArrayBuffer =>
  u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? (u.buffer as ArrayBuffer) : u.slice().buffer

let crcTable: Uint32Array | null = null
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let c = i
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[i] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export const isZipHeader = (b: Uint8Array): boolean =>
  b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6)

const isSafeName = (n: string): boolean =>
  Boolean(n) && n.length <= 260 && !n.startsWith('/') && !n.includes('\\') && !n.includes('\0') && !n.split('/').some((s) => s === '..' || s === '.')

async function runStream(stream: CompressionStream | DecompressionStream, data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  const readAll = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        if ((total += value.byteLength) > maxBytes) throw new Error(LIMIT_ERR)
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
  })()
  await writer.write(new Uint8Array(data))
  await writer.close()
  await readAll
  const out = new Uint8Array(total)
  for (let off = 0, i = 0; i < chunks.length; i++) {
    out.set(chunks[i], off)
    off += chunks[i].byteLength
  }
  return out
}

export interface ZipInputEntry {
  name: string
  data: Uint8Array | Blob
  compress?: boolean
}

export interface ZipReadLimits {
  maxEntries?: number
  maxEntryBytes?: number
  maxTotalBytes?: number
}

export interface ZipArchive {
  names: readonly string[]
  getBytes: (name: string) => Promise<Uint8Array | null>
  getText: (name: string) => Promise<string | null>
  getBlob: (name: string, type: string) => Promise<Blob | null>
}

export function createZipWriter() {
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0
  let count = 0
  let totalRaw = 0

  return {
    async add(entry: ZipInputEntry): Promise<void> {
      if (!isSafeName(entry.name)) throw new Error(`Invalid archive entry name: ${entry.name}`)
      const nameBytes = enc.encode(entry.name)
      const raw = entry.data instanceof Blob ? new Uint8Array(await entry.data.arrayBuffer()) : entry.data
      // Enforce the reader's caps while writing, so the exporter can never build an archive it cannot read back.
      if (count >= MAX_ENTRIES) throw new Error('This backup archive exceeds the entry limit.')
      if (raw.byteLength > MAX_ENTRY_BYTES) throw new Error('Backup archive entry is too large.')
      if (totalRaw + raw.byteLength > MAX_TOTAL_BYTES) throw new Error(LIMIT_ERR)
      const crc = crc32(raw)
      let method = 0
      let payload = raw
      if (entry.compress && raw.byteLength > 64 && typeof CompressionStream !== 'undefined') {
        try {
          const d = await runStream(new CompressionStream('deflate-raw'), raw, Math.max(raw.byteLength + 1024, 4096))
          if (d.byteLength < raw.byteLength) {
            method = 8
            payload = d
          }
        } catch {
          // Fall back to STORE.
        }
      }

      const lh = new Uint8Array(30 + nameBytes.length)
      const lv = new DataView(lh.buffer)
      lv.setUint32(0, SIG_LOCAL, true)
      lv.setUint16(4, 20, true)
      lv.setUint16(6, 0x0800, true)
      lv.setUint16(8, method, true)
      lv.setUint32(14, crc, true)
      lv.setUint32(18, payload.byteLength, true)
      lv.setUint32(22, raw.byteLength, true)
      lv.setUint16(26, nameBytes.length, true)
      lh.set(nameBytes, 30)

      const ch = new Uint8Array(46 + nameBytes.length)
      const cv = new DataView(ch.buffer)
      cv.setUint32(0, SIG_CENTRAL, true)
      cv.setUint16(4, 20, true)
      ch.set(lh.subarray(4, 28), 6)
      cv.setUint32(42, offset, true)
      ch.set(nameBytes, 46)

      parts.push(lh.buffer, toBuf(payload))
      central.push(ch)
      offset += lh.byteLength + payload.byteLength
      totalRaw += raw.byteLength
      count += 1
    },
    finish(): Blob {
      let cdSize = 0
      for (const c of central) {
        cdSize += c.byteLength
        parts.push(c.buffer as ArrayBuffer)
      }
      const eocd = new Uint8Array(22)
      const ev = new DataView(eocd.buffer)
      ev.setUint32(0, SIG_EOCD, true)
      ev.setUint16(8, count, true)
      ev.setUint16(10, count, true)
      ev.setUint32(12, cdSize, true)
      ev.setUint32(16, offset, true)
      parts.push(eocd.buffer)
      return new Blob(parts, { type: 'application/zip' })
    },
  }
}

export async function buildZip(entries: Iterable<ZipInputEntry>): Promise<Blob> {
  const w = createZipWriter()
  for (const e of entries) await w.add(e)
  return w.finish()
}

export async function openZip(blob: Blob, { maxEntries = MAX_ENTRIES, maxEntryBytes = MAX_ENTRY_BYTES, maxTotalBytes = MAX_TOTAL_BYTES }: ZipReadLimits = {}): Promise<ZipArchive> {

  const buf = new Uint8Array(await blob.arrayBuffer())
  if (buf.byteLength < 22 || !isZipHeader(buf)) throw new Error(BAD_ZIP)
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)

  let eocdPos = -1
  for (let i = buf.byteLength - 22, min = Math.max(0, buf.byteLength - 65557); i >= min; i--) {
    if (v.getUint32(i, true) === SIG_EOCD && i + 22 + v.getUint16(i + 20, true) === buf.byteLength) {
      eocdPos = i
      break
    }
  }
  if (eocdPos < 0) throw new Error(BAD_ZIP)

  const totalEntries = v.getUint16(eocdPos + 10, true)
  const cdSize = v.getUint32(eocdPos + 12, true)
  const cdOffset = v.getUint32(eocdPos + 16, true)
  if (totalEntries > maxEntries || cdOffset + cdSize > eocdPos) throw new Error(DAMAGED)

  const map = new Map<string, { method: number; crc: number; comp: number; uncomp: number; off: number }>()
  for (let i = 0, pos = cdOffset, declared = 0; i < totalEntries; i++) {
    if (pos + 46 > cdOffset + cdSize || v.getUint32(pos, true) !== SIG_CENTRAL) throw new Error(DAMAGED)
    const method = v.getUint16(pos + 10, true)
    if (v.getUint16(pos + 8, true) & 1 || (method !== 0 && method !== 8)) throw new Error(DAMAGED)
    const uncomp = v.getUint32(pos + 24, true)
    const nLen = v.getUint16(pos + 28, true)
    const next = pos + 46 + nLen + v.getUint16(pos + 30, true) + v.getUint16(pos + 32, true)
    if (next > cdOffset + cdSize) throw new Error(DAMAGED)

    const name = dec.decode(buf.subarray(pos + 46, pos + 46 + nLen))
    if (!isSafeName(name)) throw new Error('Unsafe file path in backup archive.')
    if (uncomp > maxEntryBytes) throw new Error('Backup archive entry is too large.')
    if ((declared += uncomp) > maxTotalBytes) throw new Error(LIMIT_ERR)

    map.set(name, { method, crc: v.getUint32(pos + 16, true), comp: v.getUint32(pos + 20, true), uncomp, off: v.getUint32(pos + 42, true) })
    pos = next
  }

  let extracted = 0
  const getBytes = async (name: string): Promise<Uint8Array | null> => {
    const e = map.get(name)
    if (!e) return null
    if (e.off + 30 > buf.byteLength || v.getUint32(e.off, true) !== SIG_LOCAL) throw new Error(DAMAGED)
    const start = e.off + 30 + v.getUint16(e.off + 26, true) + v.getUint16(e.off + 28, true)
    if (start + e.comp > buf.byteLength) throw new Error(DAMAGED)

    const slice = buf.subarray(start, start + e.comp)
    const budget = Math.min(maxEntryBytes, Math.max(0, maxTotalBytes - extracted))
    let raw: Uint8Array
    if (e.method === 0) {
      if (slice.byteLength > budget) throw new Error(LIMIT_ERR)
      raw = slice.slice()
    } else {
      if (typeof DecompressionStream === 'undefined') throw new Error(DAMAGED)
      try {
        raw = await runStream(new DecompressionStream('deflate-raw'), slice, budget)
      } catch (err) {
        if (err instanceof Error && err.message === LIMIT_ERR) throw err
        throw new Error(DAMAGED)
      }
    }
    if (raw.byteLength !== e.uncomp || crc32(raw) !== e.crc) throw new Error('This backup archive failed integrity verification.')
    extracted += raw.byteLength
    return raw
  }

  return {
    names: [...map.keys()],
    getBytes,
    getText: async (name) => {
      const b = await getBytes(name)
      return b ? dec.decode(b) : null
    },
    getBlob: async (name, type) => {
      const b = await getBytes(name)
      return b ? new Blob([toBuf(b)], { type }) : null
    },
  }
}
