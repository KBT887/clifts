import UIKit
import Capacitor

class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        excludePrivateDataFromICloudBackup()
        #if DEBUG
        RestTimerLivePlugin.startSimulatorPreviewIfRequested()
        #endif
        return true
    }

    /// Keeps the on-device workout database, progress photos and WebView storage out of iCloud device backups.
    /// Users back up on purpose with the in-app ZIP or JSON export instead.
    /// WKWebView keeps IndexedDB and local storage under Library/WebKit; Capacitor and the vault use Application Support.
    private func excludePrivateDataFromICloudBackup() {
        let fileManager = FileManager.default
        var targets: [URL] = []

        if let appSupport = try? fileManager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true) {
            targets.append(appSupport)
            let vault = appSupport.appendingPathComponent("clifts-vault", isDirectory: true)
            try? fileManager.createDirectory(at: vault, withIntermediateDirectories: true, attributes: nil)
            targets.append(vault)
        }
        if let documents = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first {
            targets.append(documents)
        }
        if let library = fileManager.urls(for: .libraryDirectory, in: .userDomainMask).first {
            let webKit = library.appendingPathComponent("WebKit", isDirectory: true)
            try? fileManager.createDirectory(at: webKit, withIntermediateDirectories: true, attributes: nil)
            targets.append(webKit)
        }

        for target in targets {
            var url = target
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? url.setResourceValues(values)
        }
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
