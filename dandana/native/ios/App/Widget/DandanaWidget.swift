import SwiftUI
import WidgetKit

@main
struct DandanaWidgets: WidgetBundle {
    var body: some Widget { CarWidget() }
}

/// Shows on the Home Screen, in StandBy and (iOS 26 and later) in CarPlay,
/// which takes small widgets from any app, without Apple's CarPlay approval.
struct CarWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: CarLink.kind, provider: CarProvider()) { CarWidgetView(entry: $0) }
            .configurationDisplayName("دندنة")
            .description("الأغنية والسطر اللي يتغنى وأزرار التشغيل. تقدر تحطها في CarPlay.")
            .supportedFamilies([.systemSmall])
            .contentMarginsDisabled()
    }
}

struct CarProvider: TimelineProvider {
    func placeholder(in context: Context) -> CarEntry { .sample() }

    func getSnapshot(in context: Context, completion: @escaping (CarEntry) -> Void) {
        if context.isPreview { return completion(.sample()) }
        Task { completion(await now().entries.first ?? .sample()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CarEntry>) -> Void) {
        Task {
            let n = await now()
            // the app asks for a new timeline with every line and every change; this is for when it can't
            completion(Timeline(entries: n.entries, policy: n.renew.map { .after($0) } ?? .never))
        }
    }

    private func now() async -> (entries: [CarEntry], renew: Date?) {
        if let n = await CarLink.fetch() {
            Self.remember(n)
            let d = Date()
            if n.key.isEmpty { return ([CarEntry(date: d, empty: true)], nil) }
            let e = n.entries(from: d)
            return (e, n.renew(from: d, e))
        }
        // the app is asleep or closed: the last song, waiting for the play button
        guard var n = Self.remembered, !n.key.isEmpty else { return ([CarEntry(date: Date(), empty: true)], nil) }
        n.playing = false
        n.lines = []
        return (n.entries(from: Date()), nil)
    }

    private static let file = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("last.json")

    private static func remember(_ n: CarNow) {
        var n = n
        n.lines = []
        try? JSONEncoder().encode(n).write(to: file, options: .atomic)
    }

    private static var remembered: CarNow? {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(CarNow.self, from: $0) }
    }
}
