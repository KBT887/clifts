// Add, view and compare sheets for progress photos. A lazy chunk of its own, with the canvas code.
import { useEffect, useId, useState, type FormEvent } from 'react'
import { requestPersistence } from '../../db/settings'
import { isPastDate, localDate } from '../../db/bodyLog'
import { addPhoto, deletePhoto, getPhotoImage, longPhotoDate, type PhotoMeta } from '../../db/photos'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { Sheet } from '../../components/Sheet'
import { preparePhoto } from '../../lib/photoImage'
import { canStore } from '../../lib/storageHealth'

const FIELD = 'mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-body text-ink aria-[invalid=true]:border-ink'
const ALERT = 'rounded-xl border-[1.5px] border-ink bg-surface-2 px-3.5 py-2.5 t-small text-ink'

function download(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The full-size image of one photo as an object URL (revoked on unmount) and as a File ready to share. */
function useFullImage(photo: PhotoMeta) {
  const [state, setState] = useState<{ url: string; file: File } | { error: string } | null>(null)
  useEffect(() => {
    let live = true
    let url: string | null = null
    getPhotoImage(photo.id).then(
      (blob) => {
        if (!live) return
        if (!blob) return setState({ error: 'This photo is no longer on this phone.' })
        url = URL.createObjectURL(blob)
        setState({ url, file: new File([blob], `clifts-photo-${photo.date}.jpg`, { type: 'image/jpeg' }) })
      },
      () => live && setState({ error: 'This photo could not be opened.' }),
    )
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [photo.id, photo.date])
  return state
}

/** Date and preview for a picked file. The photo is re-drawn (no EXIF, at most 1600 px) before it is stored. */
export function AddPhotoSheet({ file, open, onClose, requireLegal }: { file: File; open: boolean; onClose: () => void; requireLegal: RequireLegal }) {
  const ids = useId()
  const today = localDate()
  const [date, setDate] = useState(today)
  const [dateError, setDateError] = useState<string | null>(null)
  const [prepared, setPrepared] = useState<Awaited<ReturnType<typeof preparePhoto>> | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    let url: string | null = null
    preparePhoto(file).then(
      (p) => {
        if (!live) return
        url = URL.createObjectURL(p.thumb)
        setPrepared(p)
        setPreview(url)
      },
      (e: unknown) => live && setError(e instanceof Error ? e.message : 'This file could not be read as a photo. Try another one.'),
    )
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const dateOk = isPastDate(date)
    setDateError(dateOk ? null : 'Pick today or an earlier day.')
    if (!dateOk || !prepared) return
    requireLegal(() => {
      void (async () => {
        setBusy(true)
        setError(null)
        try {
          if (!(await canStore(prepared.image.size + prepared.thumb.size))) {
            setError('This phone has no room left for the photo. Your other photos and entries are safe.')
            return
          }
          await addPhoto({ date, ...prepared })
          void requestPersistence()
          onClose()
        } catch (e) {
          setError(e instanceof Error ? e.message : 'The photo could not be saved. Your other photos and entries are safe.')
        } finally {
          setBusy(false)
        }
      })()
    })
  }

  return (
    <Sheet open={open} onClose={onClose} title="Add photo">
      <form onSubmit={submit} noValidate className="mt-3 flex flex-col gap-4">
        <div className="mx-auto grid h-48 w-36 place-items-center overflow-hidden rounded-xl bg-surface">
          {preview ? (
            <img src={preview} alt="The photo to add" className="size-full object-cover" />
          ) : (
            !error && (
              <span role="status" className="px-2 text-center t-small text-muted">
                Preparing the photo
              </span>
            )
          )}
        </div>
        <div>
          <label htmlFor={`${ids}-date`} className="block t-strong">
            Date
          </label>
          <input
            id={`${ids}-date`}
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? `${ids}-date-error` : undefined}
            className={FIELD}
          />
          {dateError && (
            <p id={`${ids}-date-error`} className="mt-2 t-small text-ink">
              {dateError}
            </p>
          )}
        </div>
        {error && (
          <p role="alert" className={ALERT}>
            {error}
          </p>
        )}
        <Button type="submit" disabled={!prepared || busy}>
          Save photo
        </Button>
      </form>
    </Sheet>
  )
}

/** One photo large, with its date, Save to phone and Delete (asks once). */
export function PhotoViewer({ photo, open, onClose }: { photo: PhotoMeta; open: boolean; onClose: () => void }) {
  const full = useFullImage(photo)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const when = longPhotoDate(photo.date)
  const file = full && 'file' in full ? full.file : null

  // The file is ready before the tap: Safari only allows share() straight from a tap, with no slow await in between.
  const save = async () => {
    if (!file) return
    setError(null)
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] })
      else download(file)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return // the share sheet was closed: nothing saved
      download(file)
    }
    setStatus('Photo saved.')
  }
  const remove = async () => {
    setBusy(true)
    try {
      await deletePhoto(photo.id)
      onClose()
    } catch {
      setError('This photo could not be deleted. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={when}>
      <div className="relative mt-2 grid max-h-[60dvh] w-full place-items-center overflow-hidden rounded-xl bg-surface" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
        {full && 'url' in full && <img src={full.url} alt={`Progress photo from ${when}`} className="absolute inset-0 size-full object-contain" />}
        {full && 'error' in full && <p className="px-4 text-center t-small text-muted">{full.error}</p>}
      </div>
      {confirming ? (
        <div className="mt-4 flex min-h-12 flex-wrap items-center justify-between gap-2">
          <span className="t-strong">Delete this photo?</span>
          <span className="flex gap-2">
            <Button variant="small" disabled={busy} onClick={() => void remove()}>
              Delete
            </Button>
            <button type="button" onClick={() => setConfirming(false)} className="press hover-dim min-h-12 rounded-xl px-3 t-strong text-muted">
              Keep
            </button>
          </span>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={!file} onClick={() => void save()}>
            Save to phone
          </Button>
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className={`mt-3 ${ALERT}`}>
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="mt-2 t-small text-muted">
          {status}
        </p>
      )}
    </Sheet>
  )
}

function CompareFigure({ photo }: { photo: PhotoMeta }) {
  const full = useFullImage(photo)
  const when = longPhotoDate(photo.date)
  // Widths in proportion to each aspect ratio, so both images come out the same height.
  return (
    <figure className="min-w-0" style={{ flex: `${photo.width / photo.height} 1 0%` }}>
      <div className="w-full overflow-hidden rounded-xl bg-surface" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
        {full && 'url' in full && <img src={full.url} alt={`Progress photo from ${when}`} className="size-full object-cover" />}
      </div>
      <figcaption className="mt-1.5 t-small text-muted">{when}</figcaption>
    </figure>
  )
}

/** Two photos side by side at the same height, older on the left. */
export function CompareSheet({ photos, onClose }: { photos: readonly [PhotoMeta, PhotoMeta]; onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title="Compare">
      <div className="mt-3 flex items-start gap-2" data-testid="compare-pair">
        <CompareFigure photo={photos[0]} />
        <CompareFigure photo={photos[1]} />
      </div>
    </Sheet>
  )
}
