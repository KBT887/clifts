import { lazy, Suspense, useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { useLive } from '../../db'
import { shortDate } from '../../db/bodyLog'
import { listPhotos, longPhotoDate, reconcilePhotoMeta, type PhotoMeta } from '../../db/photos'
import { formatMb, isNativeApp, readStorageHealth, type StorageHealth } from '../../lib/storageHealth'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'

// The sheets and the canvas code load only when a photo is added or opened.
const AddPhotoSheet = lazy(() => import('./PhotoSheets').then((m) => ({ default: m.AddPhotoSheet })))
const PhotoViewer = lazy(() => import('./PhotoSheets').then((m) => ({ default: m.PhotoViewer })))
const CompareSheet = lazy(() => import('./PhotoSheets').then((m) => ({ default: m.CompareSheet })))
const NativeCameraButtons = __NATIVE_SHELL__
  ? lazy(() => import('./NativeCameraButtons').then((m) => ({ default: m.NativeCameraButtons })))
  : null

const LABEL_BASE =
  'press inline-flex cursor-pointer items-center justify-center has-[:focus-visible]:outline-[2.5px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink has-[:focus-visible]:outline-solid'
const LABEL_PRIMARY = 'mt-4 h-14 w-full px-5 rounded-full btn-primary t-button'
const LABEL_SMALL = 'min-h-12 px-4 rounded-full glass-pill t-strong'

/** One object URL per thumbnail, made once per photo and revoked when the photo goes or the grid unmounts. */
function useThumbUrls(photos: readonly PhotoMeta[] | undefined): ReadonlyMap<string, string> {
  const cache = useRef(new Map<string, string>())
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(() => new Map())
  useEffect(() => {
    const c = cache.current
    const ids = new Set(photos?.map((p) => p.id))
    for (const [id, url] of c) {
      if (!ids.has(id)) {
        URL.revokeObjectURL(url)
        c.delete(id)
      }
    }
    for (const p of photos ?? []) if (!c.has(p.id)) c.set(p.id, URL.createObjectURL(p.thumb))
    setUrls(new Map(c))
  }, [photos])
  useEffect(() => {
    const c = cache.current
    return () => {
      for (const url of c.values()) URL.revokeObjectURL(url)
      c.clear()
    }
  }, [])
  return urls
}

/** Body tab, Measurements view: dated photos kept on this phone, opened large, saved out, compared two at a time. */
export function Photos({ requireLegal }: { requireLegal: RequireLegal }) {
  const ids = useId()
  const photos = useLive(() => listPhotos().catch(() => [] as PhotoMeta[]), [])
  const urls = useThumbUrls(photos)
  const [storageHealth, setStorageHealth] = useState<StorageHealth | null>(null)
  useEffect(() => {
    void reconcilePhotoMeta().catch(() => {})
    void readStorageHealth().then(setStorageHealth).catch(() => {})
  }, [])
  // Sheets stay mounted after closing so they can animate out; `n` remounts the add sheet for each new file.
  const [adding, setAdding] = useState<{ file: File; n: number } | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [viewing, setViewing] = useState<PhotoMeta | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  if (!photos) return null

  const openPhotoFile = (file: File) => {
    setAdding((a) => ({ file, n: (a?.n ?? 0) + 1 }))
    setAddOpen(true)
  }
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // so the same file can be picked again
    if (!file) return
    openPhotoFile(file)
  }
  const onTile = (p: PhotoMeta) => {
    if (!picking) {
      setViewing(p)
      setViewOpen(true)
      return
    }
    // A third pick replaces the earlier of the two.
    setPicked((list) => (list.includes(p.id) ? list.filter((id) => id !== p.id) : [...list, p.id].slice(-2)))
  }
  const stopPicking = () => {
    setPicking(false)
    setPicked([])
  }
  const pair = photos.filter((p) => picked.includes(p.id)).reverse() // older on the left
  const addLabel =
    NativeCameraButtons && isNativeApp() ? (
      <Suspense fallback={null}>
        <NativeCameraButtons compact={photos.length > 0} onCaptured={openPhotoFile} />
      </Suspense>
    ) : (
      <label className={`${LABEL_BASE} ${photos.length ? LABEL_SMALL : LABEL_PRIMARY}`}>
        <input type="file" accept="image/*" className="sr-only" onChange={onFile} data-testid="photo-file" />
        Add photo
      </label>
    )

  return (
    <section className="mt-8" aria-labelledby={`${ids}-title`}>
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id={`${ids}-title`} className="t-title">
          Photos
        </h2>
        {photos.length > 0 && (
          <span className="flex flex-wrap gap-2">
            {photos.length >= 2 &&
              (picking ? (
                <Button variant="small" onClick={stopPicking}>
                  Cancel
                </Button>
              ) : (
                <Button variant="small" onClick={() => setPicking(true)}>
                  Compare
                </Button>
              ))}
            {!picking && addLabel}
          </span>
        )}
      </div>

      {storageHealth?.level === 'critical' && storageHealth.free !== null && (
        <p role="status" className="mt-2 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 t-small text-muted">
          This phone is low on space for C&apos; Lifts ({formatMb(storageHealth.free)} left). Photos take the most room. Export a backup in Settings to keep everything safe.
        </p>
      )}

      {photos.length === 0 ? (
        <>
          <p className="mt-1 t-body text-muted">Add a photo to keep a dated picture log next to your measurements.</p>
          {addLabel}
        </>
      ) : (
        <>
          {picking && (
            <p role="status" className="mt-1 t-small text-muted">
              {picked.length < 2 ? `Pick two photos to compare. ${picked.length} of 2 picked.` : '2 of 2 picked.'}
            </p>
          )}
          <ul className="mt-3 grid grid-cols-3 gap-x-2 gap-y-3">
            {photos.map((p) => {
              const order = picked.indexOf(p.id)
              const url = urls.get(p.id)
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-label={`Photo from ${longPhotoDate(p.date)}`}
                    aria-pressed={picking ? order >= 0 : undefined}
                    onClick={() => onTile(p)}
                    className="press hover-dim block w-full rounded-xl text-left"
                  >
                    <span
                      className={`relative block aspect-[3/4] overflow-hidden rounded-xl bg-surface ${order >= 0 ? 'outline-[2.5px] outline-offset-2 outline-ink outline-solid' : ''}`}
                    >
                      {url && <img src={url} alt="" draggable={false} className="size-full object-cover" />}
                      {order >= 0 && (
                        <span aria-hidden="true" className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-ink t-small font-bold text-on-ink">
                          {order + 1}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block t-small text-muted">{shortDate(p.date)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {picking && (
            <Button className="mt-4" disabled={pair.length < 2} onClick={() => setCompareOpen(true)}>
              Show side by side
            </Button>
          )}
        </>
      )}

      <p className="mt-3 t-small text-muted">Photos stay on this phone and are included in full ZIP backups from Settings. Use Save to phone to export one photo.</p>

      <Suspense fallback={null}>
        {adding && <AddPhotoSheet key={adding.n} file={adding.file} open={addOpen} onClose={() => setAddOpen(false)} requireLegal={requireLegal} />}
        {viewing && <PhotoViewer key={viewing.id} photo={viewing} open={viewOpen} onClose={() => setViewOpen(false)} />}
        {compareOpen && pair.length === 2 && <CompareSheet photos={[pair[0], pair[1]]} onClose={() => setCompareOpen(false)} />}
      </Suspense>
    </section>
  )
}
