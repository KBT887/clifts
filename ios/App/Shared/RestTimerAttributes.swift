import Foundation

#if canImport(ActivityKit)
import ActivityKit

/// Shared ActivityKit schema compiled into both the main App target and LiveActivityWidget extension.
/// Drives Lock Screen, StandBy, and Dynamic Island countdowns at 0% JS/battery cost via `Text(timerInterval:)`.
@available(iOS 16.2, *)
public struct RestTimerAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var startDate: Date
        public var endDate: Date
        public var nextSetLabel: String
        public var durationSeconds: Int
        public var isComplete: Bool

        public init(
            startDate: Date,
            endDate: Date,
            nextSetLabel: String,
            durationSeconds: Int,
            isComplete: Bool = false
        ) {
            self.startDate = startDate
            self.endDate = endDate
            self.nextSetLabel = nextSetLabel
            self.durationSeconds = durationSeconds
            self.isComplete = isComplete
        }
    }

    public var exerciseName: String
    public var sessionName: String

    public init(exerciseName: String, sessionName: String) {
        self.exerciseName = exerciseName
        self.sessionName = sessionName
    }
}
#endif
