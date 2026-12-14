// Re-export facade so callers and tests can import haptics directly while Vite/Rolldown keeps
// web builds inside the existing lazy storageHealth chunk (0 extra precache entries, 0 kB entry JS).
export {
  getHapticsDriver,
  hapticImpact,
  hapticNotification,
  hapticSelection,
  setHapticsDriver,
  type HapticImpactStyle,
  type HapticNotificationType,
  type HapticsDriver,
} from './storageHealth'
