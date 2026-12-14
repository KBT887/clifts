import SwiftUI
import UIKit
import WebKit
import Capacitor

/// Custom bridge controller registering local in-app native plugins
/// (ActivityKit Live Activity, Apple Health write-back, on-device voice set logging)
/// and forwarding iOS Dynamic Type text-size preference to the root rem scale.
public final class CliftsBridgeViewController: CAPBridgeViewController {
    private var contentSizeObserver: NSObjectProtocol?

    override public func capacitorDidLoad() {
        bridge?.registerPluginInstance(RestTimerLivePlugin())
        bridge?.registerPluginInstance(HealthSyncPlugin())
        bridge?.registerPluginInstance(VoiceSetPlugin())
        bridge?.registerPluginInstance(CoachModelPlugin())

        // Seed initial Dynamic Type root font-size on document load so rem tokens scale natively.
        let initialScript = WKUserScript(
            source: dynamicTypeScript(for: traitCollection),
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        )
        bridge?.webView?.configuration.userContentController.addUserScript(initialScript)

        contentSizeObserver = NotificationCenter.default.addObserver(
            forName: UIContentSizeCategory.didChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.applyDynamicTypeToWebView()
        }
    }

    override public func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        applyDynamicTypeToWebView()
    }

    deinit {
        if let observer = contentSizeObserver {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    private func scaledRootPx(for traits: UITraitCollection) -> Int {
        let scaled = UIFontMetrics.default.scaledValue(for: 16.0, compatibleWith: traits)
        let clamped = min(max(scaled, 14.0), 32.0)
        return Int(clamped.rounded())
    }

    private func dynamicTypeScript(for traits: UITraitCollection) -> String {
        "document.documentElement.style.fontSize = '\(scaledRootPx(for: traits))px';"
    }

    private func applyDynamicTypeToWebView() {
        bridge?.webView?.evaluateJavaScript(dynamicTypeScript(for: traitCollection), completionHandler: nil)
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        CliftsBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
