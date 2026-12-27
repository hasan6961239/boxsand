import AppIntents

/// "Hey Siri, شغّل دندنة", with nothing to set up. Also in the Shortcuts app,
/// e.g. to start the music by itself when the phone connects to the car.
@available(iOS 17.0, *)
struct DandanaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: DandanaPlayIntent(),
            phrases: [
                "شغّل \(.applicationName)",
                "شغل \(.applicationName)",
                "شغّل الأغاني في \(.applicationName)",
                "Play \(.applicationName)",
                "Play my songs in \(.applicationName)"
            ],
            shortTitle: "شغّل دندنة",
            systemImageName: "music.note"
        )
    }
}
