// Progress photos, kept on this device only and never in the backup file (see PRIMARY_KEYS in schema.ts).
// Loaded only by the Body chunk: keep it out of the entry bundle.
import { isPastDate } from './bodyLog'
import { db, type PhotoMetaRow, type ProgressPhoto } from './schema'

export type { ProgressPhoto }
/** A photo without its full-size image: what the grid holds in state. */
export type PhotoMeta = PhotoMetaRow

export interface NewPhoto {
  date: string
  image: Blob
  thumb: Blob
  width: number
  height: number
}

/**
 * Every photo without its full-size image, newest first (by date, then by when it was added).
 * Reads exclusively from the v5 `progressPhotoMeta` projection so full-size image Blobs are never opened for the grid.
 */
export async function listPhotos(): Promise<PhotoMeta[]> {
  return db.progressPhotoMeta.orderBy('[date+createdAt]').reverse().toArray()
}

export const getPhotoImage = async (id: string): Promise<Blob | undefined> => (await db.progressPhotos.get(id))?.image

/** A plain sentence for a failed write. The write is one transaction, so nothing already stored is touched. */
export function photoStorageMessage(e: unknown): string {
  const err = e as { name?: string; inner?: { name?: string } } | null
  if (err?.name === 'QuotaExceededError' || err?.inner?.name === 'QuotaExceededError') {
    return 'This phone has no room left for the photo. Your other photos and entries are safe.'
  }
  return 'The photo could not be saved here. Private browsing can block it. Your other photos and entries are safe.'
}

/**
 * Stores a re-drawn photo in both `progressPhotos` (full row for rollback safety) and `progressPhotoMeta` (grid projection).
 * Rejects with a plain message on a bad date or a storage error.
 */
export async function addPhoto(input: NewPhoto): Promise<ProgressPhoto> {
  if (!isPastDate(input.date)) throw new Error('Pick today or an earlier day.')
  const row: ProgressPhoto = {
    id: crypto.randomUUID(),
    date: input.date,
    createdAt: new Date().toISOString(),
    image: input.image,
    thumb: input.thumb,
    width: input.width,
    height: input.height,
    bytes: input.image.size,
  }
  const { image: _image, ...meta } = row
  try {
    await db.transaction('rw', db.progressPhotos, db.progressPhotoMeta, async () => {
      await db.progressPhotos.add(row)
      await db.progressPhotoMeta.add(meta)
    })
  } catch (e) {
    throw new Error(photoStorageMessage(e))
  }
  if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
    void import('../lib/native/vault').then((m) => m.scheduleVaultMirror('photo-added')).catch(() => {})
  }
  return row
}

/** Atomically removes a photo from both the full-image table and its metadata projection. */
export async function deletePhoto(id: string): Promise<void> {
  await db.transaction('rw', db.progressPhotos, db.progressPhotoMeta, async () => {
    await Promise.all([db.progressPhotos.delete(id), db.progressPhotoMeta.delete(id)])
  })
  if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
    void import('../lib/native/vault').then((m) => m.scheduleVaultMirror('photo-deleted')).catch(() => {})
  }
}

/**
 * Self-heals `progressPhotoMeta` against `progressPhotos` using primary keys only (cheap at <= 200 photos).
 * Repairs rows added or deleted if a user temporarily rolled back to a v4 build.
 */
export async function reconcilePhotoMeta(): Promise<{ added: number; removed: number }> {
  return db.transaction('rw', db.progressPhotos, db.progressPhotoMeta, async () => {
    const [imageKeys, metaKeys] = await Promise.all([
      db.progressPhotos.toCollection().primaryKeys() as Promise<string[]>,
      db.progressPhotoMeta.toCollection().primaryKeys() as Promise<string[]>,
    ])
    const imageSet = new Set(imageKeys)
    const metaSet = new Set(metaKeys)
    let added = 0
    let removed = 0
    for (const id of imageKeys) {
      if (metaSet.has(id)) continue
      const r = await db.progressPhotos.get(id)
      if (!r) continue
      const { image: _image, ...meta } = r
      await db.progressPhotoMeta.put(meta)
      added += 1
    }
    const orphans = metaKeys.filter((id) => !imageSet.has(id))
    if (orphans.length > 0) {
      await db.progressPhotoMeta.bulkDelete(orphans)
      removed = orphans.length
    }
    return { added, removed }
  })
}

/** Locale-formatted long date (e.g. "December 5, 2026" or "5 December 2026"), for names and alt text. */
export function longPhotoDate(date: string, locale?: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d))
}
