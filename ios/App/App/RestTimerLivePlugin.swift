import Foundation
import Capacitor

#if canImport(ActivityKit)
import ActivityKit
#endif

/// First-party Capacitor 9 bridge managing iOS ActivityKit Live Activities & Dynamic Island rest countdowns.
@objc(RestTimerLivePlugin)
public class RestTimerLivePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RestTimerLivePlugin"
    public let jsName = "RestTimerLive"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startOrUpdate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumePendingAction", returnType: CAPPluginReturnPromise),
    ]

    private var pendingAction: String?

    @objc public func isSupported(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            call.resolve(["supported": ActivityAuthorizationInfo().areActivitiesEnabled])
            return
        }
        #endif
        call.resolve(["supported": false])
    }

    @objc public func startOrUpdate(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else {
                call.resolve(["active": false])
                return
            }

            let exerciseName = call.getString("exerciseName") ?? "Workout"
            let sessionName = call.getString("sessionName") ?? "C' Lifts"
            let nextSetLabel = call.getString("nextSetLabel") ?? "Next set ready"
            let durationSeconds = max(1, call.getInt("durationSeconds") ?? 90)
            let startAtMs = call.getDouble("startAtMs") ?? (Date().timeIntervalSince1970 * 1000)
            let endAtMs = call.getDouble("endAtMs") ?? ((Date().timeIntervalSince1970 + Double(durationSeconds)) * 1000)

            let startDate = Date(timeIntervalSince1970: startAtMs / 1000.0)
            let endDate = Date(timeIntervalSince1970: endAtMs / 1000.0)
            guard endDate > Date() else {
                call.resolve(["active": false])
                return
            }

            let state = RestTimerAttributes.ContentState(
                startDate: startDate,
                endDate: endDate,
                nextSetLabel: nextSetLabel,
                durationSeconds: durationSeconds,
                isComplete: false
            )
            let content = ActivityContent(state: state, staleDate: endDate.addingTimeInterval(30))

            Task {
                let existing = Activity<RestTimerAttributes>.activities
                if let current = existing.first, current.attributes.exerciseName == exerciseName {
                    await current.update(content)
                    for extra in existing.dropFirst() {
                        await extra.end(nil, dismissalPolicy: .immediate)
                    }
                    call.resolve(["active": true])
                    return
                }

                for old in existing {
                    await old.end(nil, dismissalPolicy: .immediate)
                }

                do {
                    let attrs = RestTimerAttributes(exerciseName: exerciseName, sessionName: sessionName)
                    _ = try Activity<RestTimerAttributes>.request(attributes: attrs, content: content, pushType: nil)
                    call.resolve(["active": true])
                } catch {
                    call.resolve(["active": false])
                }
            }
            return
        }
        #endif
        call.resolve(["active": false])
    }

    @objc public func end(_ call: CAPPluginCall) {
        let completed = call.getBool("completed") ?? false
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            Task {
                for activity in Activity<RestTimerAttributes>.activities {
                    if completed {
                        let doneState = RestTimerAttributes.ContentState(
                            startDate: activity.content.state.startDate,
                            endDate: Date(),
                            nextSetLabel: activity.content.state.nextSetLabel,
                            durationSeconds: activity.content.state.durationSeconds,
                            isComplete: true
                        )
                        let finalContent = ActivityContent(state: doneState, staleDate: nil)
                        await activity.end(finalContent, dismissalPolicy: .after(Date().addingTimeInterval(4)))
                    } else {
                        await activity.end(nil, dismissalPolicy: .immediate)
                    }
                }
                call.resolve()
            }
            return
        }
        #endif
        call.resolve()
    }

    @objc public func consumePendingAction(_ call: CAPPluginCall) {
        let action = pendingAction
        pendingAction = nil
        if let action = action {
            call.resolve(["action": action])
        } else {
            call.resolve([:])
        }
    }

    #if DEBUG
    /// Debug-only helper invoked when iOS Simulator CI passes `-CLIFTS_SIM_PREVIEW_REST`
    /// so Xcode Simulator can capture real Dynamic Island & Lock Screen Live Activity screenshots.
    public static func startSimulatorPreviewIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("-CLIFTS_SIM_PREVIEW_REST") else { return }
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            Task {
                for old in Activity<RestTimerAttributes>.activities {
                    await old.end(nil, dismissalPolicy: .immediate)
                }
                let now = Date()
                let attrs = RestTimerAttributes(exerciseName: "Barbell bench press", sessionName: "Upper A")
                let state = RestTimerAttributes.ContentState(
                    startDate: now,
                    endDate: now.addingTimeInterval(120),
                    nextSetLabel: "Next: Set 2 · 185 lb × 8",
                    durationSeconds: 120,
                    isComplete: false
                )
                let content = ActivityContent(state: state, staleDate: now.addingTimeInterval(150))
                do {
                    let act = try Activity<RestTimerAttributes>.request(attributes: attrs, content: content, pushType: nil)
                    NSLog("CLIFTS_SIM_LIVE_ACTIVITY_STARTED id=%@", act.id)
                } catch {
                    NSLog("CLIFTS_SIM_LIVE_ACTIVITY_ERROR %@", error.localizedDescription)
                }
            }
        }
        #endif
    }
    #endif
}
