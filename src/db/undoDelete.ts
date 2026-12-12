import { cleanProgressionRules, ruleForLift, withLiftRule, type ProgressionRule } from '../lib/progressionRules'
import { db, type Exercise, type LiftNote, type LoggedSet, type Session } from './schema'
import { deleteLoggedSet, deleteSession } from './history'
import { deleteCustomLift } from './lifts'

/** What a delete removed, kept so "Undo" can put it back. */
export interface Undoable {
  /** Restores the delete in one transaction. False when there is nothing to restore: already undone, or a newer delete replaced this one. */
  undo: () => Promise<boolean>
}

// Only the latest delete can be undone; a newer one makes older tokens stale.
let latest: object | null = null

// Called only after the delete has committed, so a failed delete never retires an older undo.
function make(restore: () => Promise<void>): Undoable {
  const token = {}
  latest = token
  let restoring = false
  return {
    undo: async () => {
      if (latest !== token || restoring) return false
      restoring = true
      try {
        await restore()
        if (latest === token) latest = null
        return true
      } finally {
        restoring = false
      }
    },
  }
}

function makeSessionUndo(sets: LoggedSet[], session: Session | undefined): Undoable {
  return make(async () => {
    await db.transaction('rw', db.sessions, db.loggedSets, async () => {
      // A session that still exists (a set delete that left others) is left as it is.
      if (session && !(await db.sessions.get(session.id))) await db.sessions.put(session)
      await db.loggedSets.bulkPut(sets)
    })
  })
}

function makeCustomLiftUndo(lift: Exercise, note: LiftNote | undefined, rule: ProgressionRule): Undoable {
  return make(async () => {
    await db.transaction('rw', db.exercises, db.liftNotes, db.settings, async () => {
      await db.exercises.put(lift)
      if (note) await db.liftNotes.put(note)
      if (rule !== 'double') {
        const rules = cleanProgressionRules((await db.settings.get('progressionRules'))?.value)
        await db.settings.put({ key: 'progressionRules', value: withLiftRule(rules, lift.id, rule) })
      }
    })
  })
}

/** Deletes one set (and its session if that was the last set), keeping what is needed to restore both. */
export async function deleteLoggedSetUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', db.sessions, db.loggedSets, async () => {
    const set = await db.loggedSets.get(id)
    if (!set) return null
    const session = await db.sessions.get(set.sessionId)
    await deleteLoggedSet(id)
    return { sets: [set], session }
  })
  return kept && makeSessionUndo(kept.sets, kept.session)
}

/** Deletes a whole workout with all its sets, keeping them to restore. */
export async function deleteSessionUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', db.sessions, db.loggedSets, async () => {
    const session = await db.sessions.get(id)
    if (!session) return null
    const sets = await db.loggedSets.where('sessionId').equals(id).toArray()
    await deleteSession(id)
    return { sets, session }
  })
  return kept && makeSessionUndo(kept.sets, kept.session)
}

/** Deletes a custom lift (and its note/progression rule, if present) via `deleteCustomLift`, keeping them to restore atomically. */
export async function deleteCustomLiftUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', [db.exercises, db.liftNotes, db.routines, db.loggedSets, db.settings], async () => {
    const lift = await db.exercises.get(id)
    if (!lift) return null
    const note = await db.liftNotes.get(id)
    const rules = cleanProgressionRules((await db.settings.get('progressionRules'))?.value)
    const rule = ruleForLift(rules, id)
    await deleteCustomLift(id)
    return { lift, note, rule }
  })
  return kept && makeCustomLiftUndo(kept.lift, kept.note, kept.rule)
}
