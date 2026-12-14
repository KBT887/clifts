import SwiftUI
import Capacitor

/// Custom bridge controller registering local in-app native plugins
/// (ActivityKit Live Activity, Apple Health write-back, and on-device voice set logging).
public final class CliftsBridgeViewController: CAPBridgeViewController {
    override public func capacitorDidLoad() {
        bridge?.registerPluginInstance(RestTimerLivePlugin())
        bridge?.registerPluginInstance(HealthSyncPlugin())
        bridge?.registerPluginInstance(VoiceSetPlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        CliftsBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
