import type { CapacitorConfig } from '@capacitor/cli'

// Bundled offline dist/ only — NEVER set server.url (required for Apple App Store Guideline 4.2
// and offline-first gym reliability).
const config: CapacitorConfig = {
  appId: 'dev.ghostaistudio.clifts',
  appName: "C' Lifts",
  webDir: 'dist',
  backgroundColor: '#1C1D1F',
  loggingBehavior: 'debug',
  ios: {
    scheme: 'App',
    contentInset: 'never',
    backgroundColor: '#1C1D1F',
    scrollEnabled: true,
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
  },
  android: {
    backgroundColor: '#1C1D1F',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#1C1D1F',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#1C1D1F',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_clifts_timer',
      iconColor: '#34D399',
    },
  },
}

export default config
