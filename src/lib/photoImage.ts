// Re-draws a picked photo on a canvas before it is stored. Re-encoding drops the file's embedded data
// (EXIF, including location). Browser only: loaded on demand by the photo sheets.

export const MAX_SIDE = 1600
export const THUMB_SIDE = 320
export const JPEG_QUALITY = 0.82

/** Size that fits inside `max` on its longest side, keeping the aspect ratio. Never enlarges. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new Error('This image has no size.')
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

type Source = ImageBitmap | HTMLImageElement

async function decode(file: Blob): Promise<{ source: Source; width: number; height: number; done: () => void }> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() }
  } catch {
    // Older engines without the option: an <img> applies the EXIF orientation by default.
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    try {
      await img.decode()
    } catch {
      URL.revokeObjectURL(url)
      throw new Error('This file could not be read as a photo. Try another one.')
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) }
  }
}

function draw(source: Source, size: { width: number; height: number }): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('This phone could not prepare the photo. Try again.'))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, size.width, size.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This phone could not prepare the photo. Try again.'))), 'image/jpeg', JPEG_QUALITY),
  )
}

/** The stored image (longest side at most 1600 px) and its thumbnail, both fresh JPEGs. */
export async function preparePhoto(file: Blob): Promise<{ image: Blob; thumb: Blob; width: number; height: number }> {
  const { source, width, height, done } = await decode(file)
  try {
    const size = fitWithin(width, height, MAX_SIDE)
    const image = await draw(source, size)
    const thumb = await draw(source, fitWithin(width, height, THUMB_SIDE))
    return { image, thumb, ...size }
  } finally {
    done()
  }
}
