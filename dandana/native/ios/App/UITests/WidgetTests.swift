import XCTest

/// Only for the build machine: puts the widget on the Home Screen of a
/// simulator while a song with lyrics plays, and presses its buttons.
final class WidgetTests: XCTestCase {
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let app = XCUIApplication(bundleIdentifier: "ly.dandana.app")

    override func setUp() { continueAfterFailure = true }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private func dump(_ name: String) {
        let a = XCTAttachment(string: home.debugDescription)
        a.name = name + "-tree"
        a.lifetime = .keepAlways
        add(a)
    }

    private func tap(_ e: XCUIElement, _ name: String, wait: TimeInterval = 10) -> Bool {
        if e.waitForExistence(timeout: wait) { e.tap(); return true }
        shot("missing-" + name)
        dump("missing-" + name)
        return false
    }

    private func button(_ label: String) -> XCUIElement {
        home.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    private func text(_ part: String) -> XCUIElement {
        home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    func testWidget() {
        app.launchArguments = ["-dandanaWidgetDemo"]
        app.launch()
        XCTAssertTrue(app.staticTexts["DEMO READY"].waitForExistence(timeout: 150), "the demo song plays")
        shot("1-app")

        XCUIDevice.shared.press(.home)
        sleep(2)
        XCUIDevice.shared.press(.home)
        sleep(1)
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2.5)
        sleep(1)
        if button("Edit").waitForExistence(timeout: 5) { button("Edit").tap() }
        XCTAssertTrue(tap(button("Add Widget"), "add-widget"))
        sleep(3)
        shot("2-gallery")
        let search = home.searchFields.firstMatch
        if tap(search, "search") {
            search.typeText("دندنة")
            sleep(2)
            shot("3-search")
        }
        let row = home.cells.matching(NSPredicate(format: "label CONTAINS 'دندنة' OR label CONTAINS[c] 'dandana'")).firstMatch
        let any = home.descendants(matching: .any).matching(NSPredicate(format: "label == 'دندنة' AND elementType != %d", XCUIElement.ElementType.searchField.rawValue)).firstMatch
        XCTAssertTrue(tap(row.waitForExistence(timeout: 6) ? row : any, "row"))
        sleep(2)
        shot("4-choose")
        let add = home.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Add Widget'")).firstMatch
        XCTAssertTrue(tap(add, "add"))
        sleep(2)
        if button("Done").exists { button("Done").tap() } else { XCUIDevice.shared.press(.home) }
        sleep(4)
        shot("5-widget")
        dump("5-widget")

        // the demo's words change every 5 seconds
        XCTAssertTrue(text("السطر رقم").waitForExistence(timeout: 20), "the line being sung is on the widget")
        sleep(6)
        shot("6-next-line")

        XCTAssertTrue(tap(button("إيقاف"), "pause"))
        XCTAssertTrue(button("تشغيل").waitForExistence(timeout: 10), "pause works from the widget")
        shot("7-paused")
        XCTAssertTrue(tap(button("التالية"), "next"))
        XCTAssertTrue(text("أغنية ثانية").waitForExistence(timeout: 10), "next works from the widget")
        sleep(2)
        shot("8-next-song")

        // the app is closed: the button must start the music without opening it
        app.terminate()
        sleep(3)
        shot("9-closed")
        let play = button("تشغيل")
        XCTAssertTrue(tap(play.waitForExistence(timeout: 15) ? play : button("إيقاف"), "play"))
        XCTAssertTrue(button("إيقاف").waitForExistence(timeout: 20), "play works with the app closed")
        sleep(3)
        shot("10-played-while-closed")
        XCTAssertNotEqual(app.state, .runningForeground, "the app stays in the background")
        XCTAssertNotEqual(app.state, .notRunning, "the app plays in the background")
    }
}
