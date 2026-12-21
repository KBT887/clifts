// Data-layer public barrel for lazy screens and tests.
// Entry-graph files import thin read modules directly (db/settings, db/sessionReads, db/setReads, etc.)
// so write engines and catalogs never land in the cold entry bundle.

export { seedBuiltInLifts, createCustomLift, updateCustomLift, deleteCustomLift, type CustomLiftInput } from './lifts'
export { listLifts } from './liftReads'
export type {
  ActiveSession,
  DraftSet,
  Exercise,
  EquipmentKind,
  LoadMode,
  ProgressionCategory,
  TrackingMode,
  GymProfile,
  PhotoMetaRow,
  ProgressionState,
  Routine,
  RoutineSlot,
  PlanDay,
  Session,
  SessionSlot,
  SetType,
  LoggedSet,
} from './schema'
export { ensureGymProfiles, setActiveGymProfile, createGymProfile, updateGymProfile, deleteGymProfile } from './gym'
export { listGymProfiles, getActiveGymProfile, barAndPlates } from './gymReads'
export { saveRoutine, deleteRoutine, assignDay, replacePlan } from './routines'
export { listRoutines } from './routineReads'
export {
  getActiveSession,
  listProgressionStates,
  listExerciseHistory,
  lastSessionSets,
  listWorkoutTimes,
  type ExerciseHistoryEntry,
} from './sessionReads'
export { discardActiveSession } from './activeSession'
export {
  QUICK_WORKOUT_ROUTINE,
  startActiveSession,
  startEmptySession,
  saveActiveSession,
  updateDraftSet,
  setDraftSetEffort,
  logDraftSet,
  unlogDraftSet,
  addDraftSet,
  removeDraftSet,
  restoreDraftSet,
  isUntouchedSession,
  discardIfUntouched,
  addSessionSlot,
  removeSessionSlot,
  moveSessionSlot,
  toggleSessionOffDay,
  updateRestTimer,
  setActiveSlot,
  replaceSessionSlot,
  resolveSessionReset,
  finishActiveSession,
  type FinishSessionResult,
  type RemoveDraftSetResult,
} from './sessions'
export { useLive } from './useLive'
export {
  DEFAULT_SETTINGS,
  getSettings,
  updateSettings,
  requestPersistence,
  type BlockLength,
  type BodyFigure,
  type CoachChoice,
  type CoachStyle,
  type HeightUnit,
  type ProgressionRule,
  type Settings,
  type ThemePref,
  type TrainingBlock,
  type UnitSystem,
} from './settings'
export {
  exportBackupJson,
  exportBackupZip,
  importBackupJson,
  importBackupZip,
  importBackupFile,
  peekBackupMeta,
  exportCsv,
  wipeAllData,
  type BackupImportResult,
  type BackupMeta,
  type BackupZipResult,
} from './backup'
export { countProgressPhotos, listLoggedSetsBetween, listLoggedSetsSince } from './setReads'
