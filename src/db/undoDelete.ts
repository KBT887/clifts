import { cleanProgressionRules, ruleForLift, withLiftRule, type ProgressionRule } from '../lib/progressionRules'
import { db, type Exercise, type LiftNote, type LoggedSet, type Routine, type Session } from './schema'
import { deleteLoggedSet, deleteSession } from './history'
import { deleteCustomLift } from './lifts'
import { deleteRoutine } from './routines'
import { readUndoEpoch } from './undoEpoch'

/** What a delete removed, kept so "Undo" can put it back. */
export interface Undoable {
  /** Restores the delete in one transaction. False when there is nothing to restore: already undone, or a newer delete replaced this one. */
  undo: () => Promise<boolean>
}

// Only the latest delete can be undone; a newer one makes older tokens stale.
let latest: object | null = null

/** Retires the pending undo, if any. Called after a backup restore or a full wipe, so a deleted row cannot come back afterwards. */
export function invalidatePendingUndo(): void {
  latest = null
}

// Called only after the delete has committed, so a failed delete never retires an older undo.
// `epoch` is the database generation the delete observed: a restore or wipe in any tab mints a new one,
// which makes this token stale so it can never re-insert rows into the replaced database.
function make(restore: () => Promise<void>, epoch: string | undefined): Undoable {
  const token = {}
  latest = token
  let restoring = false
  return {
    undo: async () => {
      if (latest !== token || restoring) return false
      restoring = true
      try {
        if ((await readUndoEpoch()) !== epoch) {
          if (latest === token) latest = null
          return false
        }
        await restore()
        if (latest === token) latest = null
        return true
      } finally {
        restoring = false
      }
    },
  }
}

function makeSessionUndo(sets: LoggedSet[], session: Session | undefined, epoch: string | undefined): Undoable {
  return make(async () => {
    await db.transaction('rw', db.sessions, db.loggedSets, async () => {
      // A session that still exists (a set delete that left others) is left as it is.
      if (session && !(await db.sessions.get(session.id))) await db.sessions.put(session)
      await db.loggedSets.bulkPut(sets)
    })
  }, epoch)
}

function makeCustomLiftUndo(lift: Exercise, note: LiftNote | undefined, rule: ProgressionRule, epoch: string | undefined): Undoable {
  return make(async () => {
    await db.transaction('rw', db.exercises, db.liftNotes, db.settings, async () => {
      await db.exercises.put(lift)
      if (note) await db.liftNotes.put(note)
      if (rule !== 'double') {
        const rules = cleanProgressionRules((await db.settings.get('progressionRules'))?.value)
        await db.settings.put({ key: 'progressionRules', value: withLiftRule(rules, lift.id, rule) })
      }
    })
  }, epoch)
}

function makeRoutineUndo(routine: Routine, epoch: string | undefined): Undoable {
  return make(async () => {
    await db.transaction('rw', db.routines, async () => {
      // One routine per day: strip any scheduleDays another routine claimed while this one was deleted.
      if (routine.scheduleDays.length > 0) {
        const claimed = new Set(routine.scheduleDays)
        const others = await db.routines.toArray()
        const displaced: Routine[] = []
        for (const other of others) {
          if (other.id === routine.id || other.isTemplate) continue
          const nextDays = other.scheduleDays.filter((d) => !claimed.has(d))
          if (nextDays.length !== other.scheduleDays.length) {
            displaced.push({ ...other, scheduleDays: nextDays })
          }
        }
        if (displaced.length > 0) await db.routines.bulkPut(displaced)
      }
      await db.routines.put(routine)
    })
  }, epoch)
}

/** Deletes one set (and its session if that was the last set), keeping what is needed to restore both. */
export async function deleteLoggedSetUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', db.sessions, db.loggedSets, db.settings, async () => {
    const epoch = await readUndoEpoch()
    const set = await db.loggedSets.get(id)
    if (!set) return null
    const session = await db.sessions.get(set.sessionId)
    await deleteLoggedSet(id)
    return { sets: [set], session, epoch }
  })
  return kept && makeSessionUndo(kept.sets, kept.session, kept.epoch)
}

/** Deletes a whole workout with all its sets, keeping them to restore. */
export async function deleteSessionUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', db.sessions, db.loggedSets, db.settings, async () => {
    const epoch = await readUndoEpoch()
    const session = await db.sessions.get(id)
    if (!session) return null
    const sets = await db.loggedSets.where('sessionId').equals(id).toArray()
    await deleteSession(id)
    return { sets, session, epoch }
  })
  return kept && makeSessionUndo(kept.sets, kept.session, kept.epoch)
}

/** Deletes a custom lift (and its note/progression rule, if present) via `deleteCustomLift`, keeping them to restore atomically. */
export async function deleteCustomLiftUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', [db.exercises, db.liftNotes, db.routines, db.loggedSets, db.settings], async () => {
    const epoch = await readUndoEpoch()
    const lift = await db.exercises.get(id)
    if (!lift) return null
    const note = await db.liftNotes.get(id)
    const rules = cleanProgressionRules((await db.settings.get('progressionRules'))?.value)
    const rule = ruleForLift(rules, id)
    await deleteCustomLift(id)
    return { lift, note, rule, epoch }
  })
  return kept && makeCustomLiftUndo(kept.lift, kept.note, kept.rule, kept.epoch)
}

/** Deletes a user routine, keeping a snapshot (including its scheduleDays) to restore atomically on undo. */
export async function deleteRoutineUndoable(id: string): Promise<Undoable | null> {
  const kept = await db.transaction('rw', db.routines, db.settings, async () => {
    const epoch = await readUndoEpoch()
    const routine = await db.routines.get(id)
    if (!routine || routine.isTemplate) return null
    await deleteRoutine(id)
    return { routine, epoch }
  })
  return kept && makeRoutineUndo(kept.routine, kept.epoch)
}
