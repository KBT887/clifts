// Native Capacitor Camera + Library buttons for Body progress photos.
// Lazy-loaded strictly behind __NATIVE_SHELL__ === true (0 B in Web PWA builds).
// Every captured photo passes straight into AddPhotoSheet -> preparePhoto() (EXIF stripped, max 1600 px JPEG).

import { useState } from 'react'
import { Button } from '../../components/Button'
import { captureNativeProgressPhoto, type NativePhotoSource } from '../../lib/native/camera'

export function NativeCameraButtons({
  compact,
  onCaptured,
}: {
  compact: boolean
  onCaptured: (file: File) => void
}) {
  const [busy, setBusy] = useState<NativePhotoSource | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleCapture = (source: NativePhotoSource) => {
    if (busy) return
    setBusy(source)
    setError(null)
    void captureNativeProgressPhoto(source)
      .then((res) => {
        if (res.status === 'ok') {
          onCaptured(res.file)
        } else if (res.status === 'error') {
          setError(res.message)
        }
      })
      .finally(() => setBusy(null))
  }

  if (compact) {
    return (
      <span className="flex flex-col items-end gap-1">
        <span className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="small"
            disabled={busy !== null}
            onClick={() => handleCapture('camera')}
            data-testid="native-take-photo"
          >
            {busy === 'camera' ? 'Opening...' : 'Take photo'}
          </Button>
          <Button
            variant="small"
            disabled={busy !== null}
            onClick={() => handleCapture('gallery')}
            data-testid="native-choose-photo"
          >
            {busy === 'gallery' ? 'Opening...' : 'Library'}
          </Button>
        </span>
        {error && (
          <span role="alert" className="text-right t-small text-ink" data-testid="native-camera-error">
            {error}
          </span>
        )}
      </span>
    )
  }

  return (
    <div className="mt-4 flex flex-col gap-2" data-testid="native-camera-empty-actions">
      <Button
        disabled={busy !== null}
        onClick={() => handleCapture('camera')}
        data-testid="native-take-photo"
      >
        {busy === 'camera' ? 'Opening camera...' : 'Take photo'}
      </Button>
      <Button
        variant="secondary"
        disabled={busy !== null}
        onClick={() => handleCapture('gallery')}
        data-testid="native-choose-photo"
      >
        {busy === 'gallery' ? 'Opening library...' : 'Choose from library'}
      </Button>
      {error && (
        <p role="alert" className="mt-1 rounded-xl border border-line-strong bg-surface px-3 py-2 t-small text-ink" data-testid="native-camera-error">
          {error}
        </p>
      )}
    </div>
  )
}
