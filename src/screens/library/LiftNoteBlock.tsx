import { useId, useState } from 'react'
import { Button } from '../../components/Button'
import { useLive } from '../../db'
import { cleanNote, getLiftNote, MAX_NOTE, saveLiftNote } from '../../db/liftNotes'

const COUNT_FROM = MAX_NOTE - 40 // the character count only shows near the limit

/** The person's own note on a lift: a text area until one is saved, then plain text with an Edit control. */
export function LiftNoteBlock({ exerciseId }: { exerciseId: string }) {
  const id = useId()
  const loaded = useLive(() => getLiftNote(exerciseId).then((note) => ({ note })), [exerciseId])
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!loaded) return null
  const saved = loaded.note
  const showForm = editing || saved === undefined

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await saveLiftNote(exerciseId, draft)
      setEditing(false)
      setDraft('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the note.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border border-line bg-canvas p-3.5">
      {showForm ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label id={`${id}-h`} htmlFor={`${id}-note`} className="block t-title">
            Your note
          </label>
          <textarea
            id={`${id}-note`}
            rows={4}
            maxLength={MAX_NOTE}
            value={draft}
            autoFocus={editing}
            placeholder="e.g. seat height 4"
            onChange={(e) => setDraft(e.target.value)}
            aria-describedby={`${id}-count`}
            className="mt-2 w-full resize-none rounded-xl border-[1.5px] border-line-strong bg-surface p-3 t-body text-ink placeholder:text-muted"
          />
          <p id={`${id}-count`} className="mt-1 min-h-[17px] t-small text-muted">
            {draft.length >= COUNT_FROM && `${draft.length} / ${MAX_NOTE}`}
          </p>
          {error && (
            <p role="alert" className="mt-2 t-strong text-ink">
              {error}
            </p>
          )}
          <div className={`mt-2 grid gap-2 ${editing ? 'grid-cols-2' : ''}`}>
            {editing && (
              <Button variant="quiet" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
            <Button type="submit" variant="secondary" disabled={saving || cleanNote(draft) === (saved ?? '')}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <h3 id={`${id}-h`} className="t-title">
              Your note
            </h3>
            <Button
              variant="small"
              aria-label="Edit your note"
              onClick={() => {
                setDraft(saved ?? '')
                setEditing(true)
              }}
            >
              Edit
            </Button>
          </div>
          <p data-testid="lift-note-text" className="mt-1.5 whitespace-pre-wrap break-words t-body">
            {saved}
          </p>
        </>
      )}
    </div>
  )
}
