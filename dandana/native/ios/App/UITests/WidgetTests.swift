import XCTest

/// Only for the build machine.
class HomeScreenTests: XCTestCase {
    let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = true }

    func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    func dump(_ name: String) {
        let a = XCTAttachment(string: home.debugDescription)
        a.name = name + "-tree"
        a.lifetime = .keepAlways
        add(a)
    }

    func tap(_ e: XCUIElement, _ name: String, wait: TimeInterval = 10) -> Bool {
        if e.waitForExistence(timeout: wait) { e.tap(); return true }
        shot("missing-" + name)
        dump("missing-" + name)
        return false
    }

    func button(_ label: String) -> XCUIElement {
        home.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    func text(_ part: String) -> XCUIElement {
        home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    /// The Home Screen can be slow, or restart, while it draws a new widget.
    func settle(_ seconds: UInt32) {
        sleep(seconds)
        _ = home.wait(for: .runningForeground, timeout: 30)
    }

    /// Home Screen, press and hold, Edit, Add Widget, search, Add Widget.
    func addWidget(search word: String, shots: String) {
        XCUIDevice.shared.press(.home)
        sleep(2)
        XCUIDevice.shared.press(.home)
        sleep(1)
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).press(forDuration: 2.5)
        sleep(1)
        if button("Edit").waitForExistence(timeout: 5) { button("Edit").tap() }
        XCTAssertTrue(tap(button("Add Widget"), shots + "add-widget"))
        sleep(3)
        let search = home.searchFields.firstMatch
        if tap(search, shots + "search") {
            search.typeText(word)
            sleep(2)
            shot(shots + "3-search")
        }
        let row = home.cells.matching(NSPredicate(format: "label CONTAINS[c] %@", word)).firstMatch
        let any = home.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@ AND elementType != %d", word, XCUIElement.ElementType.searchField.rawValue)).firstMatch
        XCTAssertTrue(tap(row.waitForExistence(timeout: 6) ? row : any, shots + "row"))
        sleep(4)
        shot(shots + "4-choose")
        let add = home.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Add Widget'")).firstMatch
        XCTAssertTrue(tap(add, shots + "add"))
        settle(12)
        shot(shots + "5-added")
        XCUIDevice.shared.press(.home)
        settle(5)
        shot(shots + "6-widget")
    }
}

/// The same steps with one of Apple's widgets: tells a slow simulator from a fault of ours.
final class AppleWidgetTests: HomeScreenTests {
    func testAppleWidget() {
        addWidget(search: "Reminders", shots: "apple-")
        dump("apple-6-widget")
    }
}

/// Puts the widget on the Home Screen while a song with lyrics plays, and presses its buttons.
final class WidgetTests: HomeScreenTests {
    private let app = XCUIApplication(bundleIdentifier: "ly.dandana.app")

    func test1AddWidget() {
        app.launchArguments = ["-dandanaWidgetDemo"]
        app.launch()
        XCTAssertTrue(app.staticTexts["DEMO READY"].waitForExistence(timeout: 150), "the demo song plays")
        shot("1-app")
        addWidget(search: "دندنة", shots: "")
    }

    // the demo's words change every 5 seconds
    func test2Lyrics() {
        settle(2)
        XCTAssertTrue(text("السطر رقم").waitForExistence(timeout: 25), "the line being sung is on the widget")
        shot("7-line")
        sleep(6)
        shot("8-next-line")
        dump("8-next-line")
    }

    /// The line keeps up with the song for more than a minute, not only at first.
    func test2Steady() {
        let line = text("السطر رقم")
        XCTAssertTrue(line.waitForExistence(timeout: 20))
        var got: [(at: Date, n: Int)] = []
        let from = Date()
        while Date().timeIntervalSince(from) < 75 {
            let digits = line.exists ? line.label.components(separatedBy: "رقم").last?.split(whereSeparator: { !$0.isNumber }).first : nil
            if let d = digits, let n = Int(d), got.last?.n != n {
                got.append((Date(), n))
                print("STEADY \(String(format: "%.1f", Date().timeIntervalSince(from)))s line \(n)")
            }
            usleep(250_000)
        }
        shot("8b-steady")
        guard let a = got.first, let b = got.last else { return XCTFail("no line was read") }
        // a line every 5 seconds: how far behind the last one came, against the first change
        let base = got.count > 1 ? got[1] : a
        let late = got.dropFirst().map { $0.at.timeIntervalSince(base.at) - Double($0.n - base.n) * 5 }
        print("STEADY latest by \(String(format: "%.1f", late.max() ?? 0))s, \(got.count) lines seen of \(b.n - a.n + 1)")
        XCTAssertGreaterThanOrEqual(b.n - a.n, 12, "the line goes on changing")
        XCTAssertLessThan(Date().timeIntervalSince(b.at), 9, "the last line is not an old one")
    }

    func test3Buttons() {
        XCTAssertTrue(tap(button("إيقاف"), "pause"))
        XCTAssertTrue(button("تشغيل").waitForExistence(timeout: 15), "pause works from the widget")
        shot("9-paused")
        XCTAssertTrue(tap(button("التالية"), "next"))
        XCTAssertTrue(text("أغنية ثانية").waitForExistence(timeout: 15), "next works from the widget")
        sleep(2)
        shot("10-next-song")
    }

    /// The app is closed: the button must start the music without opening it.
    func test4PlayWhileClosed() {
        app.terminate()
        sleep(3)
        shot("11-closed")
        let play = button("تشغيل")
        XCTAssertTrue(tap(play.waitForExistence(timeout: 15) ? play : button("إيقاف"), "play"))
        XCTAssertTrue(button("إيقاف").waitForExistence(timeout: 20), "play works with the app closed")
        sleep(3)
        shot("12-played-while-closed")
        XCTAssertNotEqual(app.state, .runningForeground, "the app stays in the background")
        XCTAssertNotEqual(app.state, .notRunning, "the app plays in the background")
    }
}

/// The «تنزيل» page's browser: a video's page, the button, the choices.
final class BrowserTests: HomeScreenTests {
    func testBrowser() {
        let app = XCUIApplication(bundleIdentifier: "ly.dandana.app")
        app.launchArguments = ["-dandanaBrowserDemo"]
        app.launch()
        let get = app.buttons["dandana.get"]
        XCTAssertTrue(get.waitForExistence(timeout: 90), "the browser opens")
        sleep(12)
        shot("20-browser")
        XCTAssertTrue(get.isEnabled, "a video's page: the button is on")
        get.tap()
        sleep(2)
        shot("21-choices")
        let song = app.buttons["أغنية (الجودة الأصلية)"].firstMatch
        XCTAssertTrue(song.waitForExistence(timeout: 5), "the choices")
        song.tap()
        sleep(3)
        shot("22-started")
        sleep(25)
        shot("23-after")
        app.buttons["dandana.done"].tap()
        sleep(3)
        shot("24-page")
        XCTAssertFalse(get.exists, "back in دندنة")
    }
}
