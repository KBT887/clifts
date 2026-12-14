// Native Capacitor Camera bridge for Body progress photos.
// Imported strictly inside native builds (__NATIVE_SHELL__ === true) and unit tests;
// tree-shaken to 0 bytes in Web PWA builds.
// Every captured photo returns a File fed into AddPhotoSheet -> preparePhoto() (EXIF stripped, max 1600 px JPEG).

export type NativePhotoSource = 'camera' | 'gallery'

export type NativePhotoCaptureResult =
  | { status: 'ok'; file: File }
  | { status: 'cancelled' }
  | { status: 'error'; message: string }

export interface NativeCameraMediaLike {
  webPath?: string
  thumbnail?: string
}

export interface NativeCameraDriver {
  takePhoto: () => Promise<NativeCameraMediaLike>
  chooseFromGallery: () => Promise<NativeCameraMediaLike | null>
  fetchBlob?: (webPath: string) => Promise<Blob>
}

let activeDriver: NativeCameraDriver | null = null

export function setCameraDriver(driver: NativeCameraDriver | null): void {
  activeDriver = driver
}

export function getCameraDriver(): NativeCameraDriver | null {
  return activeDriver
}

function base64ToBlob(b64: string, mime = 'image/jpeg'): Blob {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64
  const bin = atob(clean)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return new Blob([out], { type: mime })
}

function classifyCameraError(err: unknown, source: NativePhotoSource): NativePhotoCaptureResult {
  const obj = err as { code?: string; message?: string } | null
  const code = String(obj?.code ?? '')
  const msg = String(obj?.message ?? err ?? '').toLowerCase()

  if (
    code === 'OS-PLUG-CAMR-0006' ||
    msg.includes('cancel') ||
    msg.includes('user denied photos app') ||
    msg.includes('no image picked')
  ) {
    return { status: 'cancelled' }
  }
  if (
    code === 'OS-PLUG-CAMR-0003' ||
    code === 'OS-PLUG-CAMR-0004' ||
    msg.includes('permission') ||
    msg.includes('denied')
  ) {
    return {
      status: 'error',
      message:
        source === 'camera'
          ? 'Camera access is turned off. Enable it in Settings or choose a photo from your library.'
          : 'Photo library access is turned off. Enable it in Settings to pick a photo.',
    }
  }
  if (
    code === 'OS-PLUG-CAMR-0011' ||
    msg.includes('simulator') ||
    msg.includes('not available') ||
    msg.includes('no camera')
  ) {
    return {
      status: 'error',
      message: 'Camera is unavailable on this device. Use Choose photo instead.',
    }
  }
  return {
    status: 'error',
    message: 'Could not capture that photo. Try again.',
  }
}

async function mediaToFile(media: NativeCameraMediaLike | null, fetchBlob: (url: string) => Promise<Blob>): Promise<File | null> {
  if (!media) return null
  if (media.webPath) {
    const blob = await fetchBlob(media.webPath)
    if (blob.size > 0) {
      return new File([blob], 'clifts-progress-photo.jpg', { type: blob.type || 'image/jpeg' })
    }
  }
  if (media.thumbnail) {
    const blob = base64ToBlob(media.thumbnail, 'image/jpeg')
    if (blob.size > 0) {
      return new File([blob], 'clifts-progress-photo.jpg', { type: 'image/jpeg' })
    }
  }
  return null
}

/** Captures a progress photo via native camera or library picker without saving raw unstripped files to the gallery. */
export async function captureNativeProgressPhoto(source: NativePhotoSource): Promise<NativePhotoCaptureResult> {
  const driver = activeDriver ?? (await createCapacitorCameraDriver())
  const fetchBlob =
    driver.fetchBlob ??
    (async (url: string) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error('Could not read captured photo.')
      return res.blob()
    })

  try {
    const media = source === 'camera' ? await driver.takePhoto() : await driver.chooseFromGallery()
    const file = await mediaToFile(media, fetchBlob)
    if (!file) return { status: 'cancelled' }
    return { status: 'ok', file }
  } catch (err) {
    return classifyCameraError(err, source)
  }
}

/** Builds the live Capacitor 9 Camera driver (MIT `@capacitor/camera`). */
export async function createCapacitorCameraDriver(): Promise<NativeCameraDriver> {
  const { Camera, EncodingType, MediaTypeSelection } = await import('@capacitor/camera')
  return {
    async takePhoto() {
      const res = await Camera.takePhoto({
        quality: 92,
        correctOrientation: true,
        encodingType: EncodingType.JPEG,
        saveToGallery: false,
        includeMetadata: false,
        editable: 'no',
        presentationStyle: 'fullscreen',
      })
      return { webPath: res.webPath, thumbnail: res.thumbnail }
    },
    async chooseFromGallery() {
      const res = await Camera.chooseFromGallery({
        mediaType: MediaTypeSelection.Photo,
        allowMultipleSelection: false,
        quality: 92,
        correctOrientation: true,
        includeMetadata: false,
        editable: 'no',
        presentationStyle: 'fullscreen',
      })
      const first = res.results?.[0]
      return first ? { webPath: first.webPath, thumbnail: first.thumbnail } : null
    },
  }
}
