import XCTest

/// Adds the locally served static build to the Simulator's Home Screen as a web app and
/// screenshots its top edge, so the iOS 26+ status-bar blur can be checked without a phone.
/// The workflow opens the page in Safari first and sets light/dark between runs.
/// Env (passed by xcodebuild as TEST_RUNNER_*): SCREENS_DIR, SHOT_PREFIX.
/// Every step also dumps the accessibility tree, so a selector that stops matching after
/// an iOS update can be fixed from the artifact.
final class PwaTopEdgeTests: XCTestCase {
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    /// The process that hosts a Home Screen web app on iOS 26.
    let webApp = XCUIApplication(bundleIdentifier: "com.apple.webapp")

    var outDir: URL {
        URL(fileURLWithPath: ProcessInfo.processInfo.environment["SCREENS_DIR"] ?? NSTemporaryDirectory())
    }
    var prefix: String { ProcessInfo.processInfo.environment["SHOT_PREFIX"] ?? "shot" }

    override func setUp() {
        continueAfterFailure = true
    }

    /// Best effort: on a busy runner XCUIScreen can time out, which XCTest records as a
    /// failure. The screenshots that matter are taken by the workflow with simctl.
    func shot(_ name: String) {
        XCTExpectFailure("Screenshot is best effort", options: .nonStrict()) {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            try? png.write(to: outDir.appendingPathComponent("\(prefix)-\(name).png"))
        }
    }

    func dump(_ app: XCUIApplication, _ name: String) {
        try? app.debugDescription.write(
            to: outDir.appendingPathComponent("tree-\(prefix)-\(name).txt"), atomically: true, encoding: .utf8)
    }

    /// Taps the first hittable element whose identifier or label matches one of `labels`.
    @discardableResult
    func tapFirst(_ app: XCUIApplication, _ labels: [String], timeout: TimeInterval = 8) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            for label in labels {
                let predicate = NSPredicate(format: "identifier == %@ OR label ==[c] %@", label, label)
                for query in [app.buttons, app.cells, app.staticTexts, app.otherElements] {
                    let el = query.matching(predicate).firstMatch
                    if el.exists && el.isHittable {
                        el.tap()
                        return true
                    }
                }
            }
            usleep(300_000)
        } while Date() < deadline
        return false
    }

    func testInstallWebApp() throws {
        safari.activate()
        sleep(3)
        tapFirst(safari, ["Continue", "Not Now", "Close"], timeout: 2) // first-run sheets
        sleep(6)
        dump(safari, "safari")
        shot("install-safari")

        let shareOpened = tapFirst(safari, ["ShareButton", "Share"], timeout: 3)
            || (tapFirst(safari, ["MoreButton", "More", "Page Menu", "Show Page Menu"], timeout: 5)
                && { sleep(1); self.dump(self.safari, "page-menu"); return self.tapFirst(self.safari, ["Share"], timeout: 5) }())
        guard shareOpened else {
            dump(safari, "no-share")
            shot("install-no-share")
            XCTFail("Could not open the share sheet")
            return
        }
        sleep(2)
        dump(safari, "share-sheet")
        shot("install-share-sheet")

        var found = tapFirst(safari, ["Add to Home Screen"], timeout: 3)
        var swipes = 0
        while !found && swipes < 4 {
            safari.swipeUp()
            found = tapFirst(safari, ["Add to Home Screen"], timeout: 2)
            swipes += 1
        }
        guard found else {
            dump(safari, "no-add")
            shot("install-no-add")
            XCTFail("No Add to Home Screen action")
            return
        }
        // The sheet opens empty with Add disabled and fills in (name, icon, "Open as Web
        // App") once it has read the page; Add enables then.
        let add = safari.buttons.matching(NSPredicate(format: "label == 'Add'")).firstMatch
        let enabled = expectation(for: NSPredicate(format: "exists == true AND enabled == true"), evaluatedWith: add)
        let ready = XCTWaiter().wait(for: [enabled], timeout: 45) == .completed
        dump(safari, "add-sheet")
        shot("install-add-sheet")
        guard ready else {
            XCTFail("Add stayed disabled")
            return
        }
        add.tap()
        sleep(4)
        dump(springboard, "home")
        shot("install-home")
    }

    func testCaptureWebApp() throws {
        XCUIDevice.shared.press(.home)
        sleep(1)
        let icon = springboard.icons["Heirloom"]
        if !icon.waitForExistence(timeout: 10) {
            dump(springboard, "no-icon")
            shot("no-icon")
            XCTFail("No Heirloom icon on the Home Screen")
            return
        }
        // A new icon lands on the last Home Screen page; page right until it shows.
        var pages = 0
        while !icon.isHittable && pages < 6 {
            springboard.swipeLeft()
            sleep(1)
            pages += 1
        }
        icon.tap()
        sleep(10)
        // First launch shows the static build's storage notices; tap "Got it" on each once
        // the page has loaded (the web view is empty for a while after launch).
        let deadline = Date().addingTimeInterval(45)
        var dismissed = 0
        while Date() < deadline && dismissed < 2 {
            if tapFirst(webApp, ["Got it"], timeout: 3) { dismissed += 1; sleep(1) }
        }
        dump(webApp, "webapp")
    }

    /// Opens Options (a long page under the app top bar) from the menu.
    func testOpenOptions() throws {
        XCTAssertTrue(tapFirst(webApp, ["Toggle menu"], timeout: 10), "No menu button")
        sleep(1)
        dump(webApp, "menu")
        XCTAssertTrue(tapFirst(webApp, ["Options"], timeout: 10), "No Options link")
        sleep(4)
    }

    /// Scrolls the web app in front; the workflow screenshots before and after.
    func testScrollWebApp() throws {
        let from = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
        from.press(forDuration: 0.05, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)))
        sleep(2)
    }
}
