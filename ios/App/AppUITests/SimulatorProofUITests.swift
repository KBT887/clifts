import XCTest

/// Captures real Apple iOS Simulator screenshots of C' Lifts inside WKWebView,
/// Dynamic Island (Compact & Expanded), and Lock Screen Live Activity banner.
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

        // 1. Real WKWebView cold render on iPhone Pro (after intro settles).
        sleep(3)
        snap("01-iphone-pro-wkwebview-launch")

        // Tap once to settle welcome intro, then try to enter Today & Start workout inside WKWebView.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35)).tap()
        sleep(1)

        let sampleBtn = app.webViews.buttons["Try the sample day"]
        if sampleBtn.waitForExistence(timeout: 3) {
            sampleBtn.tap()
            sleep(1)
        } else {
            let closeBtn = app.webViews.buttons["Close"].firstMatch
            if closeBtn.waitForExistence(timeout: 2) {
                closeBtn.tap()
                sleep(1)
            }
        }
        snap("02-iphone-pro-wkwebview-today")

        // 2. Press Home so Apple SpringBoard renders our REAL Compact Dynamic Island pill.
        XCUIDevice.shared.press(.home)
        sleep(2)
        snap("03-iphone-pro-home-dynamic-island-compact")

        // 3. Long-press the Dynamic Island pill to expand our REAL SwiftUI DynamicIslandExpandedRegion.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let islandCenter = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.028))
        islandCenter.press(forDuration: 0.85)
        sleep(1)
        snap("04-iphone-pro-dynamic-island-expanded")

        // Dismiss expanded island, then pull down Cover Sheet (Lock Screen) to capture our REAL LockScreenRestView.
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65)).tap()
        sleep(1)
        let topLeft = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.01))
        let bottomLeft = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.85))
        topLeft.press(forDuration: 0.05, thenDragTo: bottomLeft)
        sleep(2)
        snap("05-iphone-pro-lockscreen-live-activity")
    }
}
