// Re-export facade so callers and tests can import native bridge helpers directly while Vite/Rolldown
// keeps web builds inside the existing lazy storageHealth chunk (0 extra precache entries, 0 kB entry JS).
export {
  getNativePlatform,
  initNativeShell,
  isNativeApp,
  setNativePlatformForTests,
  type NativePlatform,
} from '../storageHealth'
