import Foundation
import UIKit
import Capacitor

#if canImport(HealthKit)
import HealthKit
#endif

/// First-party Capacitor 9 HealthKit bridge for C' Lifts.
/// Write-only: requests only HKObjectType.workoutType() share permission when opted in from Settings,
/// writes HKWorkoutActivityType.traditionalStrengthTraining sessions with exact start/end timestamps
/// and active metadata (zero invented calories or heart rate, zero health reads).
@objc(HealthSyncPlugin)
public class HealthSyncPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HealthSyncPlugin"
    public let jsName = "HealthSync"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeStrengthWorkout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
    ]

    #if canImport(HealthKit)
    private lazy var healthStore: HKHealthStore? = HKHealthStore.isHealthDataAvailable() ? HKHealthStore() : nil

    private func workoutPermissionString(for store: HKHealthStore) -> String {
        switch store.authorizationStatus(for: HKObjectType.workoutType()) {
        case .sharingAuthorized:
            return "granted"
        case .sharingDenied:
            return "denied"
        case .notDetermined:
            return "prompt"
        @unknown default:
            return "prompt"
        }
    }
    #endif

    @objc public func isAvailable(_ call: CAPPluginCall) {
        #if canImport(HealthKit)
        let available = HKHealthStore.isHealthDataAvailable()
        if available {
            call.resolve(["available": true, "platform": "ios"])
        } else {
            call.resolve([
                "available": false,
                "platform": "ios",
                "reason": "Apple Health is not available on this device.",
            ])
        }
        #else
        call.resolve([
            "available": false,
            "platform": "ios",
            "reason": "HealthKit is unavailable in this build.",
        ])
        #endif
    }

    @objc public func checkPermission(_ call: CAPPluginCall) {
        #if canImport(HealthKit)
        guard let store = healthStore else {
            call.resolve(["status": "unavailable"])
            return
        }
        call.resolve(["status": workoutPermissionString(for: store)])
        #else
        call.resolve(["status": "unavailable"])
        #endif
    }

    @objc public func requestPermission(_ call: CAPPluginCall) {
        #if canImport(HealthKit)
        guard let store = healthStore else {
            call.resolve(["status": "unavailable"])
            return
        }
        let shareTypes: Set<HKSampleType> = [HKObjectType.workoutType()]
        store.requestAuthorization(toShare: shareTypes, read: []) { [weak self] _, _ in
            guard let self else { return }
            let status = self.workoutPermissionString(for: store)
            call.resolve(["status": status])
        }
        #else
        call.resolve(["status": "unavailable"])
        #endif
    }

    @objc public func writeStrengthWorkout(_ call: CAPPluginCall) {
        #if canImport(HealthKit)
        guard let store = healthStore else {
            call.resolve(["written": false])
            return
        }
        guard store.authorizationStatus(for: HKObjectType.workoutType()) == .sharingAuthorized else {
            call.resolve(["written": false])
            return
        }

        let sessionId = call.getString("sessionId") ?? UUID().uuidString
        let title = call.getString("title") ?? "C' Lifts strength session"
        let startAtMs = call.getDouble("startAtMs") ?? 0
        let endAtMs = call.getDouble("endAtMs") ?? 0
        let setCount = max(1, call.getInt("setCount") ?? 1)
        let notes = call.getString("notes")

        guard startAtMs > 0, endAtMs > startAtMs else {
            call.resolve(["written": false])
            return
        }

        let startDate = Date(timeIntervalSince1970: startAtMs / 1000.0)
        let endDate = Date(timeIntervalSince1970: endAtMs / 1000.0)

        let config = HKWorkoutConfiguration()
        config.activityType = .traditionalStrengthTraining
        config.locationType = .indoor

        let builder = HKWorkoutBuilder(healthStore: store, configuration: config, device: .local())
        var metadata: [String: Any] = [
            HKMetadataKeyExternalUUID: sessionId,
            HKMetadataKeyWorkoutBrandName: "C' Lifts",
            "clifts_routine": title,
            "clifts_sets": setCount,
        ]
        if let notes, !notes.isEmpty {
            metadata["clifts_notes"] = notes
        }

        builder.beginCollection(withStart: startDate) { started, _ in
            guard started else {
                call.resolve(["written": false])
                return
            }
            builder.addMetadata(metadata) { _, _ in
                builder.endCollection(withEnd: endDate) { ended, _ in
                    guard ended else {
                        call.resolve(["written": false])
                        return
                    }
                    builder.finishWorkout { workout, _ in
                        if let workout {
                            call.resolve(["written": true, "recordId": workout.uuid.uuidString])
                        } else {
                            call.resolve(["written": false])
                        }
                    }
                }
            }
        }
        #else
        call.resolve(["written": false])
        #endif
    }

    @objc public func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url, options: [:]) { _ in
                    call.resolve()
                }
            } else {
                call.resolve()
            }
        }
    }
}
