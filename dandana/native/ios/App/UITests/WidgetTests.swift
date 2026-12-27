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

    // the demo has a line every 2 or 3 seconds, which the widget shows a few at a time
    func test2Lyrics() {
        settle(2)
        XCTAssertTrue(text("السطر رقم").waitForExistence(timeout: 25), "the line being sung is on the widget")
        shot("7-line")
        sleep(8)
        shot("8-next-line")
        dump("8-next-line")
    }

    /// The numbers of the lines on the widget now, in one look at the screen.
    func shown() -> [Int] {
        guard let all = try? home.snapshot(), let re = try? NSRegularExpression(pattern: "رقم (\\d+)") else { return [] }
        var out = Set<Int>()
        func walk(_ e: XCUIElementSnapshot) {
            for m in re.matches(in: e.label, range: NSRange(e.label.startIndex..., in: e.label)) {
                if let r = Range(m.range(at: 1), in: e.label), let n = Int(e.label[r]) { out.insert(n) }
            }
            e.children.forEach(walk)
        }
        walk(all)
        return out.sorted()
    }

    /// When line `n` of the demo is sung.
    func sung(_ n: Int) -> Double { Double((n - 1) / 2 * 5 + (n - 1) % 2 * 2) }

    /// For more than a minute: every line is seen, and the widget changes no faster than a real iPhone allows.
    func test2Steady() {
        XCTAssertTrue(text("السطر رقم").waitForExistence(timeout: 20))
        var got: [(at: Date, lines: [Int])] = []
        let from = Date()
        while Date().timeIntervalSince(from) < 75 {
            let l = shown()
            if !l.isEmpty, got.last?.lines != l {
                got.append((Date(), l))
                print("STEADY \(String(format: "%.1f", Date().timeIntervalSince(from)))s lines \(l)")
            }
            usleep(200_000)
        }
        shot("8b-steady")
        guard got.count > 2, let a = got.first?.lines.first, let b = got.last?.lines.last else { return XCTFail("the lines don't change") }
        let seen = Set(got.flatMap(\.lines)), missed = (a...b).filter { !seen.contains($0) }
        // how far behind each page came, against the first change
        let late = got.dropFirst().map { $0.at.timeIntervalSince(got[1].at) - (sung($0.lines[0]) - sung(got[1].lines[0])) }
        let gaps = zip(got.dropFirst(2), got.dropFirst()).map { sung($0.lines[0]) - sung($1.lines[0]) }
        print("STEADY \(seen.count) lines seen of \(b - a + 1), missed \(missed), \(got.count) pages, at least \(gaps.min() ?? 0)s apart, latest by \(String(format: "%.1f", late.max() ?? 0))s")
        XCTAssertGreaterThanOrEqual(b - a, 24, "the lines go on changing")
        XCTAssertTrue(missed.isEmpty, "every line is seen, missed \(missed)")
        XCTAssertGreaterThanOrEqual(gaps.min() ?? 0, 5, "no page is shorter than what a real iPhone draws")
        XCTAssertLessThan(Date().timeIntervalSince(got[got.count - 1].at), 12, "the last lines are not old ones")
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
