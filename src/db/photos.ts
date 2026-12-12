// Progress photos, kept on this device only and never in the backup file (see PRIMARY_KEYS in schema.ts).
// Loaded only by the Body chunk: keep it out of the entry bundle.
import { isPastDate } from './bodyLog'
import { db, type ProgressPhoto } from './schema'

export type { ProgressPhoto }
/** A photo without its full-size image: what the grid holds in state. */
export type PhotoMeta = Omit<ProgressPhoto, 'image'>

export interface NewPhoto {
  date: string
  image: Blob
  thumb: Blob
  width: number
  height: number
}

/** Every photo without its full-size image, newest first (by date, then by when it was added). */
export async function listPhotos(): Promise<PhotoMeta[]> {
  const rows = await db.progressPhotos.toArray()
  return rows
    .map(({ image: _image, ...meta }) => meta)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

export const getPhotoImage = async (id: string): Promise<Blob | undefined> => (await db.progressPhotos.get(id))?.image

/** A plain sentence for a failed write. The write is one put, so nothing already stored is touched. */
export function photoStorageMessage(e: unknown): string {
  const err = e as { name?: string; inner?: { name?: string } } | null
  if (err?.name === 'QuotaExceededError' || err?.inner?.name === 'QuotaExceededError') {
    return 'This phone has no room left for the photo. Your other photos and entries are safe.'
  }
  return 'The photo could not be saved here. Private browsing can block it. Your other photos and entries are safe.'
}

/** Stores a re-drawn photo. Rejects with a plain message on a bad date or a storage error. */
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
  try {
    await db.progressPhotos.add(row)
  } catch (e) {
    throw new Error(photoStorageMessage(e))
  }
  return row
}

export const deletePhoto = (id: string) => db.progressPhotos.delete(id)

const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** "5 December 2026", for names and alt text. */
export function longPhotoDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return longDate.format(new Date(y, m - 1, d))
}
