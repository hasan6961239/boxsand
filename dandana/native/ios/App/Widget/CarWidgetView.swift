import AppIntents
import SwiftUI
import UIKit
import WidgetKit

/// The small widget: the line being sung with its translation, and the buttons.
/// CarPlay removes the background and draws it beside its Home Screen.
struct CarWidgetView: View {
    let entry: CarEntry
    @Environment(\.showsWidgetContainerBackground) private var onBackground

    private let accent = Color(red: 0.95, green: 0.72, blue: 0.29)
    private var main: Color { onBackground ? .white : .primary }
    private var soft: Color { onBackground ? .white.opacity(0.7) : .secondary }

    var body: some View {
        VStack(spacing: 4) {
            if entry.empty {
                nothing
            } else if entry.lines.isEmpty {
                song
            } else {
                lyrics
            }
            buttons
        }
        .padding(onBackground ? 10 : 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .containerBackground(for: .widget) {
            LinearGradient(colors: [Color(red: 0.16, green: 0.12, blue: 0.10), Color(red: 0.05, green: 0.04, blue: 0.06)],
                           startPoint: .top, endPoint: .bottom)
        }
    }

    private var lyrics: some View {
        VStack(spacing: 3) {
            Text(entry.title)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(accent)
                .lineLimit(1)
            // the biggest that fits: long lines and several lines are written smaller
            ViewThatFits(in: .vertical) {
                words(18, 13, rows: 4)
                words(16, 12, rows: 3)
                words(14, 11, rows: 2)
                words(13, 10, rows: 1)
                words(11, 9, rows: 1)
                words(12, 0, rows: 1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .multilineTextAlignment(.center)
    }

    /// The lines with their translations (small 0: without them).
    private func words(_ big: CGFloat, _ small: CGFloat, rows: Int) -> some View {
        VStack(spacing: big > 14 ? 6 : 3) {
            ForEach(Array(entry.lines.enumerated()), id: \.offset) { _, l in
                VStack(spacing: 1) {
                    Text(l.text)
                        .font(.system(size: big, weight: .bold))
                        .foregroundStyle(main)
                        .lineLimit(rows)
                        .minimumScaleFactor(0.6)
                    if small > 0 && !l.sub.isEmpty {
                        Text(l.sub)
                            .font(.system(size: small, weight: .medium))
                            .foregroundStyle(soft)
                            .lineLimit(max(1, rows - 1))
                            .minimumScaleFactor(0.7)
                    }
                }
            }
        }
    }

    private var song: some View {
        VStack(spacing: 3) {
            Spacer(minLength: 0)
            if let d = entry.art, let img = UIImage(data: d) {
                Image(uiImage: img)
                    .resizable()
                    .aspectRatio(contentMode: .fill)
                    .frame(width: 46, height: 46)
                    .clipShape(RoundedRectangle(cornerRadius: 9))
            }
            Text(entry.title.isEmpty ? "دندنة" : entry.title)
                .font(.system(size: 15, weight: .bold))
                .foregroundStyle(main)
                .lineLimit(2)
                .minimumScaleFactor(0.75)
            if !entry.artist.isEmpty {
                Text(entry.artist)
                    .font(.system(size: 12))
                    .foregroundStyle(soft)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .multilineTextAlignment(.center)
    }

    private var nothing: some View {
        VStack(spacing: 3) {
            Spacer(minLength: 0)
            Text("دندنة")
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(accent)
            Text("شغّل أغنية من التطبيق أول مرة")
                .font(.system(size: 12))
                .foregroundStyle(soft)
                .multilineTextAlignment(.center)
            Spacer(minLength: 0)
        }
    }

    private var buttons: some View {
        HStack(spacing: 0) {
            Button(intent: DandanaPreviousIntent()) { symbol("backward.fill", 17) }
                .accessibilityLabel("السابقة")
            Button(intent: DandanaToggleIntent()) {
                symbol(entry.playing ? "pause.fill" : "play.fill", 18)
                    .foregroundStyle(.black)
                    .background(Circle().fill(accent).frame(width: 36, height: 36))
            }
            .accessibilityLabel(entry.playing ? "إيقاف" : "تشغيل")
            Button(intent: DandanaNextIntent()) { symbol("forward.fill", 17) }
                .accessibilityLabel("التالية")
        }
        .buttonStyle(.plain)
        .foregroundStyle(main)
        // previous stays on the left in Arabic too, as on every player
        .environment(\.layoutDirection, .leftToRight)
    }

    private func symbol(_ name: String, _ size: CGFloat) -> some View {
        Image(systemName: name)
            .font(.system(size: size, weight: .bold))
            .frame(maxWidth: .infinity, minHeight: 38)
            .contentShape(Rectangle())
    }
}
