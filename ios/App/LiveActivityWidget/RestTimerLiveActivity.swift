import SwiftUI
import WidgetKit

#if canImport(ActivityKit)
import ActivityKit

private extension Color {
    static let cliftsCanvas = Color(red: 0.11, green: 0.114, blue: 0.122)      // #1C1D1F
    static let cliftsSurface = Color(red: 0.145, green: 0.149, blue: 0.161)    // #252629
    static let cliftsEmerald = Color(red: 0.204, green: 0.827, blue: 0.600)    // #34D399
    static let cliftsInk = Color(red: 0.961, green: 0.961, blue: 0.957)        // #F5F5F4
    static let cliftsMuted = Color(red: 0.631, green: 0.639, blue: 0.663)      // #A1A3A9
}

private extension View {
    @ViewBuilder
    func cliftsAccentable() -> some View {
        if #available(iOS 18.0, *) {
            self.widgetAccentable()
        } else {
            self
        }
    }
}

@available(iOS 16.2, *)
struct RestTimerLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RestTimerAttributes.self) { context in
            LockScreenRestView(context: context)
                .activityBackgroundTint(Color.cliftsCanvas)
                .activitySystemActionForegroundColor(Color.cliftsInk)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 5) {
                        Image(systemName: "timer")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Color.cliftsEmerald)
                            .cliftsAccentable()
                        Text("REST")
                            .font(.caption2.weight(.bold))
                            .tracking(0.6)
                            .foregroundStyle(Color.cliftsMuted)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if context.state.isComplete {
                        Text("Ready")
                            .font(.title3.weight(.bold))
                            .foregroundStyle(Color.cliftsEmerald)
                            .cliftsAccentable()
                            .padding(.trailing, 4)
                    } else {
                        Text(timerInterval: context.state.startDate...context.state.endDate, countsDown: true)
                            .font(.title3.monospacedDigit().weight(.bold))
                            .foregroundStyle(Color.cliftsEmerald)
                            .cliftsAccentable()
                            .multilineTextAlignment(.trailing)
                            .frame(minWidth: 54, alignment: .trailing)
                            .padding(.trailing, 4)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(context.attributes.exerciseName)
                                .font(.subheadline.weight(.bold))
                                .foregroundStyle(Color.cliftsInk)
                                .lineLimit(1)
                            Text(context.state.nextSetLabel)
                                .font(.caption)
                                .foregroundStyle(Color.cliftsMuted)
                                .lineLimit(1)
                        }
                        if !context.state.isComplete {
                            ProgressView(timerInterval: context.state.startDate...context.state.endDate, countsDown: true) {
                                EmptyView()
                            } currentValueLabel: {
                                EmptyView()
                            }
                            .tint(Color.cliftsEmerald)
                            .cliftsAccentable()
                        }
                        HStack(spacing: 8) {
                            Link(destination: URL(string: "clifts://rest/add15")!) {
                                Text("+15s")
                                    .font(.caption.weight(.semibold))
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 6)
                                    .background(Color.cliftsSurface, in: Capsule())
                                    .foregroundStyle(Color.cliftsInk)
                            }
                            Link(destination: URL(string: "clifts://rest/skip")!) {
                                Text("Skip")
                                    .font(.caption.weight(.semibold))
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 6)
                                    .background(Color.cliftsSurface, in: Capsule())
                                    .foregroundStyle(Color.cliftsInk)
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: "timer")
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(Color.cliftsEmerald)
                    .cliftsAccentable()
            } compactTrailing: {
                if context.state.isComplete {
                    Image(systemName: "checkmark")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(Color.cliftsEmerald)
                        .cliftsAccentable()
                } else {
                    Text(timerInterval: context.state.startDate...context.state.endDate, countsDown: true)
                        .font(.caption2.monospacedDigit().weight(.bold))
                        .foregroundStyle(Color.cliftsInk)
                        .multilineTextAlignment(.trailing)
                        .frame(minWidth: 38, maxWidth: 48, alignment: .trailing)
                }
            } minimal: {
                Image(systemName: context.state.isComplete ? "checkmark" : "timer")
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(Color.cliftsEmerald)
                    .cliftsAccentable()
            }
            .widgetURL(URL(string: "clifts://rest/open"))
            .keylineTint(Color.cliftsEmerald)
        }
    }
}

@available(iOS 16.2, *)
private struct LockScreenRestView: View {
    @Environment(\.isLuminanceReduced) private var isLuminanceReduced
    let context: ActivityViewContext<RestTimerAttributes>

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("REST TIMER · \(context.attributes.sessionName.uppercased())")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(Color.cliftsMuted)
                        .lineLimit(1)
                    Text(context.attributes.exerciseName)
                        .font(.headline.weight(.bold))
                        .foregroundStyle(Color.cliftsInk)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                if context.state.isComplete {
                    Text("Ready")
                        .font(.title2.weight(.bold))
                        .foregroundStyle(Color.cliftsEmerald)
                        .cliftsAccentable()
                } else {
                    Text(timerInterval: context.state.startDate...context.state.endDate, countsDown: true)
                        .font(.title2.monospacedDigit().weight(.bold))
                        .foregroundStyle(Color.cliftsInk)
                        .multilineTextAlignment(.trailing)
                        .frame(minWidth: 62, alignment: .trailing)
                }
            }

            if !context.state.isComplete {
                ProgressView(timerInterval: context.state.startDate...context.state.endDate, countsDown: true) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .tint(Color.cliftsEmerald)
                .cliftsAccentable()
                .opacity(isLuminanceReduced ? 0.65 : 1.0)
            }

            HStack(spacing: 8) {
                Text(context.state.nextSetLabel)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.cliftsMuted)
                    .lineLimit(1)
                Spacer(minLength: 6)
                Link(destination: URL(string: "clifts://rest/add15")!) {
                    Text("+15s")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .background(Color.cliftsSurface.opacity(isLuminanceReduced ? 0.5 : 1.0), in: Capsule())
                        .foregroundStyle(Color.cliftsInk)
                }
                Link(destination: URL(string: "clifts://rest/skip")!) {
                    Text("Skip")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .background(Color.cliftsSurface.opacity(isLuminanceReduced ? 0.5 : 1.0), in: Capsule())
                        .foregroundStyle(Color.cliftsInk)
                }
            }
        }
        .padding(14)
        .widgetURL(URL(string: "clifts://rest/open"))
    }
}

@main
@available(iOS 16.2, *)
struct CliftsLiveActivityBundle: WidgetBundle {
    var body: some Widget {
        RestTimerLiveActivityWidget()
    }
}
#endif
