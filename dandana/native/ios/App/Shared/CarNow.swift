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
    /// The words being sung and their translation ("" when there are none).
    var line = ""
    var sub = ""
    var playing = false
    var art: Data?
    /// Nothing has been played yet.
    var empty = false

    static func sample(_ date: Date = Date()) -> CarEntry {
        CarEntry(date: date, title: "دندنة", artist: "أغانيك", line: "السطر اللي يتغنى", sub: "وترجمته تحته", playing: true)
    }
}

extension CarNow {
    /// A line shows a moment early, like on the lock screen.
    private static let lead = 0.35

    private func index(at t: Double) -> Int {
        (lines.firstIndex { $0.t > t + Self.lead } ?? lines.count) - 1
    }

    private func entry(_ date: Date, _ i: Int) -> CarEntry {
        let l = lines.indices.contains(i) ? lines[i] : nil
        return CarEntry(date: date, title: title, artist: artist, line: l?.text ?? "", sub: l?.sub ?? "", playing: playing, art: art)
    }

    /// One entry now, and one for every line still to be sung.
    func entries(from now: Date) -> [CarEntry] {
        let pos = position(at: now)
        let first = index(at: pos)
        var out = [entry(now, first)]
        guard playing, rate > 0 else { return out }
        for i in lines.indices where i > first {
            let wait = (lines[i].t - Self.lead - pos) / rate
            if wait > 0 { out.append(entry(now.addingTimeInterval(wait), i)) }
        }
        return Array(out.prefix(300))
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
