import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(process.cwd())

describe('PR #4 native iOS Live Activity, Android chronometer & store-policy contracts', () => {
  it('declares iOS NSSupportsLiveActivities, clifts:// URL scheme, and zero-battery Text(timerInterval:)', () => {
    const infoPlist = readFileSync(resolve(ROOT, 'ios/App/App/Info.plist'), 'utf8')
    expect(infoPlist).toContain('<key>NSSupportsLiveActivities</key>')
    expect(infoPlist).toContain('<string>clifts</string>')

    const attrsSwift = readFileSync(resolve(ROOT, 'ios/App/Shared/RestTimerAttributes.swift'), 'utf8')
    expect(attrsSwift).toContain('struct RestTimerAttributes: ActivityAttributes')

    const pluginSwift = readFileSync(resolve(ROOT, 'ios/App/App/RestTimerLivePlugin.swift'), 'utf8')
    expect(pluginSwift).toContain('jsName = "RestTimerLive"')
    expect(pluginSwift).toContain('Activity<RestTimerAttributes>.request')

    const viewSwift = readFileSync(resolve(ROOT, 'ios/App/App/CapacitorView.swift'), 'utf8')
    expect(viewSwift).toContain('registerPluginInstance(RestTimerLivePlugin())')

    const widgetSwift = readFileSync(resolve(ROOT, 'ios/App/LiveActivityWidget/RestTimerLiveActivity.swift'), 'utf8')
    expect(widgetSwift).toContain('ActivityConfiguration(for: RestTimerAttributes.self)')
    expect(widgetSwift).toContain('Text(timerInterval:')
    expect(widgetSwift).toContain('clifts://rest/add15')
    expect(widgetSwift).toContain('clifts://rest/skip')

    const xcodegen = readFileSync(resolve(ROOT, 'ios/App/project.yml'), 'utf8')
    expect(xcodegen).toContain('LiveActivityWidget:')
    expect(xcodegen).toContain('type: app-extension')
    expect(xcodegen).toContain('ActivityKit.framework')
    expect(xcodegen).toContain('WidgetKit.framework')
    expect(xcodegen).toContain('buildPhase: resources')
    expect(xcodegen).toContain('path: App/public')
    expect(xcodegen).toContain('path: App/capacitor.config.json')
  })

  it('configures Android ongoing chronometer cleanly without Google Play restricted USE_EXACT_ALARM', () => {
    const manifest = readFileSync(resolve(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8')
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS')
    expect(manifest).not.toContain('USE_EXACT_ALARM')
    expect(manifest).toContain('RestTimerActionReceiver')
    expect(manifest).toContain('android:exported="false"')
    expect(manifest).toContain('android:scheme="clifts"')

    const pluginJava = readFileSync(
      resolve(ROOT, 'android/app/src/main/java/dev/ghostaistudio/clifts/RestTimerPlugin.java'),
      'utf8',
    )
    expect(pluginJava).toContain('@CapacitorPlugin(name = "RestTimerLive")')
    expect(pluginJava).toContain('.setUsesChronometer(true)')
    expect(pluginJava).toContain('setChronometerCountDown(true)')
    expect(pluginJava).toContain('.setOngoing(true)')

    const receiverJava = readFileSync(
      resolve(ROOT, 'android/app/src/main/java/dev/ghostaistudio/clifts/RestTimerActionReceiver.java'),
      'utf8',
    )
    expect(receiverJava).toContain('RestTimerPlugin.ACTION_ADD_15')
    expect(receiverJava).toContain('RestTimerPlugin.ACTION_SKIP')

    const mainActivity = readFileSync(
      resolve(ROOT, 'android/app/src/main/java/dev/ghostaistudio/clifts/MainActivity.java'),
      'utf8',
    )
    expect(mainActivity).toContain('registerPlugin(RestTimerPlugin.class)')
    expect(existsSync(resolve(ROOT, 'android/app/src/main/res/drawable/ic_stat_clifts_timer.xml'))).toBe(true)
  })
})

describe('PR #5 native Apple Health / Health Connect, camera & on-device voice contracts', () => {
  it('declares iOS HealthKit entitlements, usage descriptions, weak frameworks, and plugin registrations', () => {
    const entitlements = readFileSync(resolve(ROOT, 'ios/App/App/App.entitlements'), 'utf8')
    expect(entitlements).toContain('com.apple.developer.healthkit')

    const plist = readFileSync(resolve(ROOT, 'ios/App/App/Info.plist'), 'utf8')
    for (const key of [
      'NSHealthUpdateUsageDescription',
      'NSHealthShareUsageDescription',
      'NSCameraUsageDescription',
      'NSPhotoLibraryUsageDescription',
      'NSPhotoLibraryAddUsageDescription',
      'NSSpeechRecognitionUsageDescription',
      'NSMicrophoneUsageDescription',
    ]) {
      expect(plist).toContain(key)
    }

    const trapeze = readFileSync(resolve(ROOT, 'native/trapeze.yaml'), 'utf8')
    expect(trapeze).toContain('NSHealthUpdateUsageDescription')
    expect(trapeze).toContain('NSCameraUsageDescription')
    expect(trapeze).toContain('NSSpeechRecognitionUsageDescription')

    const projectYml = readFileSync(resolve(ROOT, 'ios/App/project.yml'), 'utf8')
    expect(projectYml).toContain('HealthKit.framework')
    expect(projectYml).toContain('Speech.framework')
    expect(projectYml).toContain('AVFoundation.framework')

    const viewSwift = readFileSync(resolve(ROOT, 'ios/App/App/CapacitorView.swift'), 'utf8')
    expect(viewSwift).toContain('registerPluginInstance(HealthSyncPlugin())')
    expect(viewSwift).toContain('registerPluginInstance(VoiceSetPlugin())')

    const healthSwift = readFileSync(resolve(ROOT, 'ios/App/App/HealthSyncPlugin.swift'), 'utf8')
    expect(healthSwift).toContain('jsName = "HealthSync"')
    expect(healthSwift).toContain('.traditionalStrengthTraining')
    expect(healthSwift).toContain('read: []')

    const voiceSwift = readFileSync(resolve(ROOT, 'ios/App/App/VoiceSetPlugin.swift'), 'utf8')
    expect(voiceSwift).toContain('jsName = "VoiceSet"')
    expect(voiceSwift).toContain('requiresOnDeviceRecognition')
    expect(voiceSwift).toContain('notifyOthersOnDeactivation')
  })

  it('declares minimal write-only Android Health Connect & voice permissions and keeps Web PWA headers locked', () => {
    const manifest = readFileSync(resolve(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8')
    expect(manifest).toContain('android.permission.health.WRITE_EXERCISE')
    expect(manifest).toContain('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE')
    expect(manifest).toContain('android.intent.action.VIEW_PERMISSION_USAGE')
    expect(manifest).toContain('android.permission.RECORD_AUDIO')
    expect(manifest).toContain('android.speech.RecognitionService')
    expect(manifest).not.toContain('android.permission.health.READ_')
    expect(manifest).not.toContain('USE_EXACT_ALARM')

    const healthKt = readFileSync(
      resolve(ROOT, 'android/app/src/main/java/dev/ghostaistudio/clifts/HealthSyncPlugin.kt'),
      'utf8',
    )
    expect(healthKt).toContain('EXERCISE_TYPE_STRENGTH_TRAINING')
    expect(healthKt).toContain('Metadata.manualEntry')

    const voiceJava = readFileSync(
      resolve(ROOT, 'android/app/src/main/java/dev/ghostaistudio/clifts/VoiceSetPlugin.java'),
      'utf8',
    )
    expect(voiceJava).toContain('@CapacitorPlugin')
    expect(voiceJava).toContain('createOnDeviceSpeechRecognizer')
    expect(voiceJava).toContain('EXTRA_PREFER_OFFLINE')

    const mainActivity = readFileSync(
      resolve(ROOT, 'android/app/src/main/java/dev/ghostaistudio/clifts/MainActivity.java'),
      'utf8',
    )
    expect(mainActivity).toContain('registerPlugin(HealthSyncPlugin.class)')
    expect(mainActivity).toContain('registerPlugin(VoiceSetPlugin.class)')

    const headers = readFileSync(resolve(ROOT, 'public/_headers'), 'utf8')
    expect(headers).toContain('camera=()')
    expect(headers).toContain('microphone=()')
  })
})
