import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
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
    // Service worker must revalidate so a deploy's new sw.js is picked up instead of served stale.
    expect(headers).toMatch(/\/sw\.js\s+Cache-Control:\s*no-cache/)
  })
})

function collectTsFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectTsFiles(full))
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(full)
  }
  return out
}

describe('PR #6 adaptive i18n, Dynamic Type, privacy manifests & store-packaging contracts', () => {
  it('uses user-locale Intl defaults everywhere in src/ with zero hardcoded en-US/en-GB UI formatters', () => {
    const hardcoded = []
    for (const file of collectTsFiles(resolve(ROOT, 'src'))) {
      const content = readFileSync(file, 'utf8')
      if (/(Intl\.(DateTimeFormat|NumberFormat)\s*\(\s*['"]en-(US|GB)['"]|toLocale(?:Date|Time)?String\s*\(\s*['"]en-(US|GB)['"])/.test(content)) {
        hardcoded.push(file)
      }
    }
    expect(hardcoded).toEqual([])
  })

  it('bundles Apple PrivacyInfo.xcprivacy for App & Widget, sets arm64, and bridges iOS Dynamic Type', () => {
    const appPrivacy = readFileSync(resolve(ROOT, 'ios/App/App/PrivacyInfo.xcprivacy'), 'utf8')
    expect(appPrivacy).toContain('<key>NSPrivacyTracking</key>')
    expect(appPrivacy).toContain('<false/>')
    expect(appPrivacy).toContain('NSPrivacyAccessedAPICategoryUserDefaults')
    expect(appPrivacy).toContain('CA92.1')
    expect(appPrivacy).toContain('NSPrivacyAccessedAPICategoryFileTimestamp')
    expect(appPrivacy).toContain('C617.1')

    const widgetPrivacy = readFileSync(resolve(ROOT, 'ios/App/LiveActivityWidget/PrivacyInfo.xcprivacy'), 'utf8')
    expect(widgetPrivacy).toContain('<key>NSPrivacyTracking</key>')
    expect(widgetPrivacy).toContain('<false/>')

    const projectYml = readFileSync(resolve(ROOT, 'ios/App/project.yml'), 'utf8')
    expect(projectYml).toContain('path: App/PrivacyInfo.xcprivacy')
    expect(projectYml).toContain('path: LiveActivityWidget/PrivacyInfo.xcprivacy')

    const infoPlist = readFileSync(resolve(ROOT, 'ios/App/App/Info.plist'), 'utf8')
    expect(infoPlist).toContain('<string>arm64</string>')
    expect(infoPlist).not.toContain('<string>armv7</string>')
    expect(infoPlist).toContain('<key>ITSAppUsesNonExemptEncryption</key>')

    const bridgeSwift = readFileSync(resolve(ROOT, 'ios/App/App/CapacitorView.swift'), 'utf8')
    expect(bridgeSwift).toContain('UIContentSizeCategory.didChangeNotification')
    expect(bridgeSwift).toContain('UIFontMetrics.default.scaledValue')
  })

  it('configures Android Play Store release R8 rules, 16KB packaging, env-var signing, and manual-only CI', () => {
    const gradle = readFileSync(resolve(ROOT, 'android/app/build.gradle'), 'utf8')
    expect(gradle).toContain('package.json')
    expect(gradle).toContain('CLIFTS_KEYSTORE_PATH')
    expect(gradle).toContain('minifyEnabled true')
    expect(gradle).toContain('shrinkResources true')
    expect(gradle).toContain('useLegacyPackaging = false')

    const proguard = readFileSync(resolve(ROOT, 'android/app/proguard-rules.pro'), 'utf8')
    expect(proguard).toContain('com.getcapacitor.**')
    expect(proguard).toContain('dev.ghostaistudio.clifts.**')
    expect(proguard).toContain('@com.getcapacitor.PluginMethod')
    expect(proguard).toContain('androidx.health.connect.client.**')

    const codemagic = readFileSync(resolve(ROOT, 'codemagic.yaml'), 'utf8')
    expect(codemagic).toContain('android-play-release-manual:')
    expect(codemagic).toContain('./gradlew bundleRelease')
    expect(codemagic).toContain('submit_to_testflight: false')
    expect(codemagic).toContain('submit_to_app_store: false')
  })

  it('includes complete Apple, Google Play & Canadian legal pre-submission docs without unverified ad claims', () => {
    for (const rel of [
      'docs/store-submission/apple-app-store.md',
      'docs/store-submission/google-play.md',
      'docs/store-submission/canada-legal-checklist.md',
    ]) {
      const full = resolve(ROOT, rel)
      expect(existsSync(full)).toBe(true)
      const text = readFileSync(full, 'utf8')
      expect(text.length).toBeGreaterThan(800)
    }
    const apple = readFileSync(resolve(ROOT, 'docs/store-submission/apple-app-store.md'), 'utf8')
    expect(apple).toContain('Guideline 4.2')
    expect(apple).toContain('Apple speech recognition')
    expect(apple).not.toContain('stays strictly on-device')
    expect(apple).toContain('PrivacyInfo.xcprivacy')
    expect(apple).toContain('Accessibility Nutrition Labels')

    const play = readFileSync(resolve(ROOT, 'docs/store-submission/google-play.md'), 'utf8')
    expect(play).toContain('Data Safety')
    expect(play).toContain('cloud speech recognition')
    expect(play).toContain('14-Day / 12-Tester')
    expect(play).toContain('WRITE_EXERCISE')

    const legal = readFileSync(resolve(ROOT, 'docs/store-submission/canada-legal-checklist.md'), 'utf8')
    expect(legal).toContain('PIPEDA')
    expect(legal).toContain('Law 25')
    expect(legal).toContain('CASL')
    expect(legal).toContain('Competition Act')
  })
})

describe('Prelaunch security hardening contracts', () => {
  it('splits the preview FEEDBACK_KV namespace from production in wrangler.toml', () => {
    const wrangler = readFileSync(resolve(ROOT, 'wrangler.toml'), 'utf8')
    const idAfter = (header) => {
      const start = wrangler.indexOf(header)
      expect(start).toBeGreaterThanOrEqual(0)
      const block = wrangler.slice(start + header.length).split(/\n\s*\[/)[0]
      expect(block).toMatch(/binding\s*=\s*"FEEDBACK_KV"/)
      return block.match(/id\s*=\s*"([0-9a-f]{32})"/)?.[1]
    }
    const production = idAfter('\n[[kv_namespaces]]')
    const preview = idAfter('[[env.preview.kv_namespaces]]')
    expect(production).toBe('2f776c9686d6459d85246eda3ed74b0e')
    expect(preview).toBe('0598e2a543d14d549608c5f1bc4271bc')
    expect(preview).not.toBe(production)
  })

  it('keeps local .env files out of git', () => {
    const lines = readFileSync(resolve(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim())
    expect(lines).toContain('.env')
    expect(lines).toContain('.env.*')
    expect(lines).toContain('!.env.example')
  })

  it('does not ship Capacitor debug logging unconditionally', () => {
    const cap = readFileSync(resolve(ROOT, 'capacitor.config.ts'), 'utf8')
    expect(cap).not.toMatch(/loggingBehavior:\s*'debug'\s*,/)
    expect(cap).toContain("process.env.CAPACITOR_DEBUG === '1' ? 'debug' : 'none'")
  })

  it('excludes private app data from iCloud device backups at launch', () => {
    const delegate = readFileSync(resolve(ROOT, 'ios/App/App/AppDelegate.swift'), 'utf8')
    expect(delegate).toContain('excludePrivateDataFromICloudBackup()')
    expect(delegate).toContain('isExcludedFromBackup = true')
    expect(delegate).toContain('.applicationSupportDirectory')
    expect(delegate).toContain('.documentDirectory')
    expect(delegate).toContain('"WebKit"')
  })

  it('pins @trapezedev/configure@7.1.13 in every CI invocation', () => {
    for (const rel of ['.github/workflows/native-build.yml', 'codemagic.yaml']) {
      const text = readFileSync(resolve(ROOT, rel), 'utf8')
      const uses = text.match(/@trapezedev\/configure\S*/g) ?? []
      expect(uses.length).toBeGreaterThan(0)
      for (const use of uses) expect(use).toBe('@trapezedev/configure@7.1.13')
    }
  })

  it('never claims exported ZIP backups are encrypted in store submission docs', () => {
    const dir = resolve(ROOT, 'docs/store-submission')
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
      const text = readFileSync(join(dir, name), 'utf8')
      for (const line of text.split(/\r?\n/)) {
        if (/\bZIP\b/i.test(line) && /backup/i.test(line)) {
          expect(line, `${name}: ${line}`).not.toMatch(/(?<!un)encrypted/i)
        }
      }
    }
  })
})
