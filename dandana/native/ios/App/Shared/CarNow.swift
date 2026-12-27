import Foundation
import WidgetKit

/// What the widget (Home Screen and CarPlay) needs to know about the music.
///
/// The app hands it over on this phone only, at 127.0.0.1: an App Group would
/// need a capability that the tools people sign the app with rename or drop.
struct CarNow: Codable {
    struct Line: Codable {
        var t: Double
        var text: String
        var sub: String
    }

    var app = "dandana"
    var key = ""
    var title = ""
    var artist = ""
    var playing = false
    var live = false
    var duration: Double = 0
    /// Where the song was at `at` (seconds since 1970).
    var position: Double = 0
    var at: Double = 0
    var rate: Double = 1
    var lines: [Line] = []
    /// A small JPEG.
    var art: Data?

    func position(at date: Date) -> Double {
        playing ? position + (date.timeIntervalSince1970 - at) * rate : position
    }
}

struct CarEntry: TimelineEntry {
    var date: Date
    var title = ""
    var artist = ""
    /// The words being sung: one line, or a few when they come fast (none: the song's name shows).
    var lines: [CarNow.Line] = []
    var playing = false
    var art: Data?
    /// Nothing has been played yet.
    var empty = false

    static func sample(_ date: Date = Date()) -> CarEntry {
        CarEntry(date: date, title: "دندنة", artist: "أغانيك", lines: [CarNow.Line(t: 0, text: "السطر اللي يتغنى", sub: "وترجمته تحته")], playing: true)
    }
}

extension CarNow {
    /// A line shows a moment early: drawing it takes iOS a moment. The app asks for
    /// a new drawing with the same lead, so the new line is already the one to show.
    static let lead = 0.6
    /// Pages handed over ahead of time. The app asks again with every page; these are
    /// for when it can't. More would only slow the drawing down (iOS draws them all first).
    private static let ahead = 12

    /// A real iPhone draws a widget again about every 5 seconds at most (measured in
    /// CarPlay). Lines sung faster than that are shown together, a page at a time, so
    /// none of them is skipped.
    static let least = 5.2

    /// The first line of each page, for lines at these times.
    static func pages(_ times: [Double], rate: Double) -> [Int] {
        let span = least * max(rate, 1)
        var out: [Int] = []
        for i in times.indices where out.isEmpty || times[i] - times[out[out.count - 1]] >= span { out.append(i) }
        return out
    }

    /// Which of the pages (the times they start) shows at `t`; -1 before the first.
    static func index(_ starts: [Double], at t: Double) -> Int {
        (starts.firstIndex { $0 > t + lead } ?? starts.count) - 1
    }

    /// Which page shows at `t`, for the app, which asks for a new drawing with each.
    static func page(_ times: [Double], rate: Double, at t: Double) -> Int {
        index(pages(times, rate: rate).map { times[$0] }, at: t)
    }

    private func entry(_ date: Date, _ page: ArraySlice<Line>) -> CarEntry {
        let words = page.filter { !$0.text.isEmpty }
        return CarEntry(date: date, title: title, artist: artist, lines: Array(words), playing: playing,
                        art: words.isEmpty ? art : nil) // the cover only shows without words
    }

    /// One entry now, and one for each of the next pages.
    func entries(from now: Date) -> [CarEntry] {
        let pos = position(at: now)
        let starts = Self.pages(lines.map(\.t), rate: rate)
        let page = { (i: Int) in i < 0 ? lines[0..<0] : lines[starts[i]..<(i + 1 < starts.count ? starts[i + 1] : lines.count)] }
        let first = Self.index(starts.map { lines[$0].t }, at: pos)
        var out = [entry(now, page(first))]
        guard playing, rate > 0 else { return out }
        for i in starts.indices where i > first && out.count <= Self.ahead {
            let wait = (lines[starts[i]].t - Self.lead - pos) / rate
            if wait > 0 { out.append(entry(now.addingTimeInterval(wait), page(i))) }
        }
        return out
    }

    /// When to ask again if the app doesn't say so: after the last line handed over.
    func renew(from now: Date, _ entries: [CarEntry]) -> Date? {
        guard let stop = end(from: now) else { return nil }
        guard entries.count > Self.ahead, let last = entries.last?.date else { return stop.addingTimeInterval(3) }
        return Swift.min(last.addingTimeInterval(2), stop.addingTimeInterval(3))
    }

    /// When the song is over (nil: paused, or radio).
    func end(from now: Date) -> Date? {
        guard playing, !live, rate > 0, duration > 0 else { return nil }
        return now.addingTimeInterval(max(0, duration - position(at: now)) / rate)
    }
}

enum CarLink {
    static let kind = "DandanaCar"
    /// The first free one is used.
    static let ports: [UInt16] = [47321, 47322, 47323]
    /// Set by the app: carries out a button of the widget ("toggle", "next", "prev", "play").
    static var run: ((String) async -> Void)?

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 2
        c.timeoutIntervalForResource = 4
        c.connectionProxyDictionary = [:]
        return URLSession(configuration: c)
    }()

    /// Asks the app what is playing. nil when the app isn't running.
    static func fetch() async -> CarNow? {
        for p in ports {
            guard let u = URL(string: "http://127.0.0.1:\(p)/now"),
                  let (d, _) = try? await session.data(from: u),
                  let n = try? JSONDecoder().decode(CarNow.self, from: d), n.app == "dandana" else { continue }
            return n
        }
        return nil
    }
}
