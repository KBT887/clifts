import Foundation
import Capacitor
#if canImport(FoundationModels)
import FoundationModels
#endif

/// First-party on-device Apple Foundation Models bridge (iOS 26+ Neural Engine, $0, zero network).
/// Safely compiles on older SDKs and reports unavailable on pre-iOS 26 or non-Apple-Intelligence hardware.
@objc(CoachModelPlugin)
public final class CoachModelPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CoachModelPlugin"
    public let jsName = "CoachModel"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkAvailability", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "generate", returnType: CAPPluginReturnPromise),
    ]

    @objc func checkAvailability(_ call: CAPPluginCall) {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                call.resolve(["available": true])
                return
            case .unavailable(let reason):
                call.resolve(["available": false, "reason": String(describing: reason)])
                return
            @unknown default:
                call.resolve(["available": false, "reason": "unknown"])
                return
            }
        }
        #endif
        call.resolve(["available": false, "reason": "requires_ios_26"])
    }

    @objc func generate(_ call: CAPPluginCall) {
        guard let userPrompt = call.getString("userPrompt"), !userPrompt.isEmpty else {
            call.reject("Missing userPrompt")
            return
        }
        let systemPrompt = call.getString("systemPrompt") ?? ""

        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            guard case .available = SystemLanguageModel.default.availability else {
                call.reject("Apple Foundation Models unavailable on this device")
                return
            }
            Task {
                do {
                    let session = LanguageModelSession(instructions: systemPrompt)
                    let response = try await session.respond(to: userPrompt)
                    call.resolve(["text": response.content])
                } catch {
                    call.reject("On-device generation failed: \(error.localizedDescription)")
                }
            }
            return
        }
        #endif
        call.reject("Apple Foundation Models requires iOS 26 or newer")
    }
}
