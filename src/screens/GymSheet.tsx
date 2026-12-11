import { useId, useState, type FormEvent } from 'react'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'
import { EQUIPMENT } from '../data/equipment'
import {
  DEFAULT_SETTINGS,
  createGymProfile,
  getActiveGymProfile,
  getSettings,
  listGymProfiles,
  setActiveGymProfile,
  useLive,
  type GymProfile,
} from '../db'
import { GymEditor } from './gym/GymEditor'

type GymLoad =
  | { ok: true; profiles: GymProfile[]; activeId: string | undefined }
  | { ok: false; error: string }

/** Gym profiles: switch the active gym, add a gym, and edit a gym's equipment checklist and weights. */
export function GymSheet({ open, onClose, requireLegal }: { open: boolean; onClose: () => void; requireLegal: RequireLegal }) {
  const newNameId = useId()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [addBusy, setAddBusy] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)

  const gyms = useLive<GymLoad>(async () => {
    try {
      const [profiles, active] = await Promise.all([listGymProfiles(), getActiveGymProfile()])
      return { ok: true, profiles, activeId: active?.id }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Could not load gyms.' }
    }
  }, [])

  const settings = useLive(async () => {
    try {
      return await getSettings()
    } catch {
      return DEFAULT_SETTINGS
    }
  }, [])

  const handleClose = () => {
    setEditingId(null)
    setAdding(false)
    setNewName('')
    setAddError(null)
    setSwitchError(null)
    onClose()
  }

  const profiles = gyms?.ok ? gyms.profiles : []
  const activeId = gyms?.ok ? gyms.activeId : undefined
  const activeProfile = profiles.find((p) => p.id === activeId)
  const editingProfile = editingId ? profiles.find((p) => p.id === editingId) : undefined
  const unit = settings?.unitSystem ?? DEFAULT_SETTINGS.unitSystem

  const handleSelect = (id: string) => {
    setSwitchError(null)
    void setActiveGymProfile(id)
      .then(() => {
        handleClose()
      })
      .catch((e: unknown) => {
        setSwitchError(e instanceof Error ? e.message : 'Could not switch gym.')
      })
  }

  const handleCreate = (e: FormEvent) => {
    e.preventDefault()
    setAddError(null)
    if (!newName.trim()) {
      setAddError('Give the gym a name of 1 to 30 characters.')
      return
    }
    requireLegal(() => {
      setAddBusy(true)
      void createGymProfile(newName, activeId)
        .then((created) => {
          setAdding(false)
          setNewName('')
          setEditingId(created.id)
        })
        .catch((err: unknown) => {
          setAddError(err instanceof Error ? err.message : 'Could not create gym.')
        })
        .finally(() => setAddBusy(false))
    })
  }

  return (
    <>
      <Sheet open={open} onClose={handleClose} title="Gyms">
        <div className="pt-2">
          {gyms === undefined ? (
            <p className="t-body text-muted">Loading gyms...</p>
          ) : !gyms.ok ? (
            <p role="alert" className="t-body text-muted">
              {gyms.error}
            </p>
          ) : (
            <>
              {profiles.length === 0 ? (
                <p className="t-body text-muted">No gyms saved yet.</p>
              ) : (
                <ul className="flex flex-col gap-2" aria-label="Gym profiles">
                  {profiles.map((profile) => {
                    const isActive = profile.id === activeId
                    const count = profile.equipmentIds.length
                    return (
                      <li key={profile.id} className="flex items-stretch gap-2">
                        <button
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleSelect(profile.id)}
                          className={`press flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left ${
                            isActive
                              ? 'bg-ink text-on-ink'
                              : 'hover-surface border border-line bg-canvas text-ink'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block truncate t-strong">{profile.name}</span>
                            <span className={`block t-small ${isActive ? 'text-on-ink opacity-75' : 'text-muted'}`}>
                              {count} of {EQUIPMENT.length} items
                            </span>
                          </span>
                          {isActive && (
                            <svg
                              width="20"
                              height="20"
                              viewBox="0 0 20 20"
                              aria-hidden="true"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="shrink-0"
                            >
                              <path d="M4.5 10.5L8.2 14.2L15.5 6.5" />
                            </svg>
                          )}
                        </button>
                        <Button
                          variant="small"
                          aria-label={`Edit ${profile.name}`}
                          className="shrink-0 self-stretch"
                          onClick={() => setEditingId(profile.id)}
                        >
                          Edit
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}

              {switchError && (
                <p role="alert" className="mt-3 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                  {switchError}
                </p>
              )}

              <div className="mt-4 border-t border-line pt-4">
                {!adding ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setAddError(null)
                      setAdding(true)
                    }}
                  >
                    New gym
                  </Button>
                ) : (
                  <form onSubmit={handleCreate} className="rounded-xl border-[1.5px] border-line-strong bg-canvas p-4">
                    <label htmlFor={newNameId} className="block t-strong">
                      Gym name
                    </label>
                    {activeProfile && (
                      <p className="mt-0.5 t-small text-muted">
                        Copies equipment and weights from {activeProfile.name}.
                      </p>
                    )}
                    <input
                      id={newNameId}
                      type="text"
                      maxLength={30}
                      value={newName}
                      onChange={(e) => {
                        setNewName(e.target.value)
                        if (addError) setAddError(null)
                      }}
                      placeholder="e.g. Garage gym"
                      autoComplete="off"
                      className="mt-3 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body"
                    />
                    {addError && (
                      <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                        {addError}
                      </p>
                    )}
                    <div className="mt-3 flex flex-col gap-2">
                      <Button type="submit" disabled={addBusy}>
                        Create gym
                      </Button>
                      <Button
                        variant="quiet"
                        onClick={() => {
                          setAdding(false)
                          setNewName('')
                          setAddError(null)
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </Sheet>

      <GymEditor
        key={editingId ?? 'none'}
        profile={editingProfile}
        unit={unit}
        open={open && editingId !== null}
        onClose={() => setEditingId(null)}
        requireLegal={requireLegal}
      />
    </>
  )
}
