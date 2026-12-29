// Native-only Settings card for opt-in Apple Health / Health Connect workout write-back
// and opt-in on-device voice set logging.
// Lazy-loaded strictly behind __NATIVE_SHELL__ === true (0 B in Web PWA builds).

import { useEffect, useState } from 'react'
import { getNativePlatform } from '../../lib/native/bridge'
import {
  checkHealthAvailability,
  disableHealthSync,
  enableHealthSync,
  healthStoreName,
  openNativeHealthSettings,
  readHealthSyncPref,
  type HealthSyncPref,
} from '../../lib/native/health'
import {
  checkVoiceAvailability,
  disableVoiceLogging,
  enableVoiceLogging,
  isVoiceLoggingEnabled,
} from '../../lib/native/voice'
import { Button } from '../Button'
import { Toggle } from '../Toggle'

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export function NativeHealthMultimodalSettings({ open }: { open: boolean }) {
  const platform = getNativePlatform()
  const storeName = healthStoreName(platform)

  const [healthPref, setHealthPref] = useState<HealthSyncPref>(() => readHealthSyncPref())
  const [healthAvailable, setHealthAvailable] = useState(true)
  const [healthBusy, setHealthBusy] = useState(false)
  const [healthStatus, setHealthStatus] = useState<string | null>(null)

  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => isVoiceLoggingEnabled())
  const [voiceAvailable, setVoiceAvailable] = useState(true)
  const [voiceOnDevice, setVoiceOnDevice] = useState(true)
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    void checkHealthAvailability().then((res) => {
      if (!active) return
      setHealthPref(readHealthSyncPref())
      setHealthAvailable(res.available)
      if (!res.available && res.reason) setHealthStatus(res.reason)
    })
    void checkVoiceAvailability().then((res) => {
      if (!active) return
      setVoiceEnabled(isVoiceLoggingEnabled())
      setVoiceAvailable(res.available)
      setVoiceOnDevice(res.onDeviceSupported)
      if (!res.available && res.reason) setVoiceStatus(res.reason)
    })
    return () => {
      active = false
    }
  }, [open])

  const handleToggleHealth = () => {
    if (healthBusy) return
    if (healthPref.enabled) {
      setHealthPref(disableHealthSync())
      setHealthStatus(`${storeName} sync turned off.`)
      return
    }
    setHealthBusy(true)
    setHealthStatus(null)
    void enableHealthSync()
      .then((res) => {
        setHealthPref(readHealthSyncPref())
        setHealthStatus(res.message)
      })
      .finally(() => setHealthBusy(false))
  }

  const handleToggleVoice = () => {
    if (voiceBusy) return
    if (voiceEnabled) {
      disableVoiceLogging()
      setVoiceEnabled(false)
      setVoiceStatus('Voice set logging turned off.')
      return
    }
    setVoiceBusy(true)
    setVoiceStatus(null)
    void enableVoiceLogging()
      .then((res) => {
        setVoiceEnabled(res.enabled)
        setVoiceOnDevice(res.onDeviceSupported)
        setVoiceStatus(res.message)
      })
      .finally(() => setVoiceBusy(false))
  }

  const healthMeta = healthPref.enabled
    ? healthPref.lastSyncedAt
      ? `Synced · ${shortDate(healthPref.lastSyncedAt)}`
      : 'On'
    : healthAvailable
      ? 'Off'
      : 'Unavailable'

  return (
    <section className="mt-6 border-t border-line pt-4" aria-labelledby="settings-health-voice-heading" data-testid="native-health-voice-section">
      <h3 id="settings-health-voice-heading" className="t-title">
        Health &amp; voice
      </h3>

      {/* Apple Health (iOS) / Health Connect (Android) */}
      <div className="satin-card mt-3 rounded-2xl border border-line bg-surface p-3.5" data-testid="health-sync-card">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span id="settings-health-sync-label" className="block t-strong">
              {storeName}
            </span>
            <span className="block t-small text-muted" data-testid="health-sync-badge">
              {healthMeta}
            </span>
          </div>
          <Toggle labelledBy="settings-health-sync-label" checked={healthPref.enabled} onChange={handleToggleHealth} />
        </div>
        <p className="mt-2 t-small text-muted">
          Write completed strength workouts (start time, duration, routine) to {storeName} on this device. Never reads health data or invents calories.
        </p>
        {(healthStatus || healthPref.lastError) && (
          <p role="status" className="mt-2 t-small text-ink" data-testid="settings-health-status">
            {healthStatus ?? healthPref.lastError}
          </p>
        )}
        {platform === 'android' && (
          <Button
            variant="quiet"
            className="mt-2"
            onClick={() => void openNativeHealthSettings()}
            data-testid="open-health-connect-settings"
          >
            Open Health Connect settings
          </Button>
        )}
      </div>

      {/* Opt-in Voice Set Logging */}
      <div className="satin-card mt-3 rounded-2xl border border-line bg-surface p-3.5" data-testid="voice-logging-card">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span id="settings-voice-logging-label" className="block t-strong">
              Voice set logging
            </span>
            <span className="block t-small text-muted" data-testid="voice-logging-badge">
              {voiceEnabled ? (voiceOnDevice ? 'On · On-device' : 'On') : voiceAvailable ? 'Off' : 'Unavailable'}
            </span>
          </div>
          <Toggle labelledBy="settings-voice-logging-label" checked={voiceEnabled} onChange={handleToggleVoice} />
        </div>
        <p className="mt-2 t-small text-muted">
          Show a tap-to-speak mic on the active set row (for example &ldquo;185 for 8&rdquo;). Always asks for your tap before logging.
        </p>
        {voiceStatus && (
          <p role="status" className="mt-2 t-small text-ink" data-testid="settings-voice-status">
            {voiceStatus}
          </p>
        )}
      </div>
    </section>
  )
}
