import XCTest

/// Fast, non-blocking XCUITest capturing real Apple iPhone Pro Simulator screenshots of:
/// 1. C' Lifts inside WKWebView,
/// 2. Home Screen + Compact Dynamic Island pill,
/// 3. Expanded Dynamic Island, and
/// 4. Lock Screen Cover Sheet with our live SwiftUI RestTimerLiveActivity banner.
final class SimulatorProofUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = true
    }

    private func snap(_ name: String) {
        let att = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        att.name = name
        att.lifetime = .keepAlways
        add(att)
    }

    func testCaptureNewIphoneLiveActivityProofs() {
        let app = XCUIApplication()
        app.launchArguments = ["-CLIFTS_SIM_PREVIEW_REST"]
        app.launch()

        // 1. Real WKWebView render on iPhone Pro (after splash + initial welcome animation settle).
        sleep(7)
        snap("01-iphone-pro-wkwebview-launch")

        // 2. Press Home so Apple SpringBoard displays our REAL Compact Dynamic Island pill.
        XCUIDevice.shared.press(.home)
        sleep(2)
        snap("02-iphone-pro-home-dynamic-island-compact")

        // 3. Long-press the Dynamic Island pill to expand our REAL SwiftUI DynamicIslandExpandedRegion.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let islandCenter = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.026))
        islandCenter.press(forDuration: 0.9)
        sleep(1)
        snap("03-iphone-pro-dynamic-island-expanded")

        // 4. Dismiss expanded island, then pull down Cover Sheet (Lock Screen) for LockScreenRestView.
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65)).tap()
        sleep(1)
        let topLeft = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.01))
        let bottomLeft = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.85))
        topLeft.press(forDuration: 0.05, thenDragTo: bottomLeft)
        sleep(2)
        snap("04-iphone-pro-lockscreen-live-activity")
    }
}
