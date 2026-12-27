import AppIntents

// The widget's buttons. iOS runs an AudioPlaybackIntent inside the app itself
// and starts the app in the background if it was closed, so they also work
// from the car screen while the phone stays locked in your pocket.

@available(iOS 17.0, *)
struct DandanaPlayIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "شغّل دندنة"
    static var description = IntentDescription("يكمّل آخر أغنية كنت تسمع فيها.")

    func perform() async throws -> some IntentResult {
        await CarLink.run?("play")
        return .result()
    }
}

@available(iOS 17.0, *)
struct DandanaToggleIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "تشغيل / إيقاف"

    func perform() async throws -> some IntentResult {
        await CarLink.run?("toggle")
        return .result()
    }
}

@available(iOS 17.0, *)
struct DandanaNextIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "الأغنية التالية"

    func perform() async throws -> some IntentResult {
        await CarLink.run?("next")
        return .result()
    }
}

@available(iOS 17.0, *)
struct DandanaPreviousIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "الأغنية السابقة"

    func perform() async throws -> some IntentResult {
        await CarLink.run?("prev")
        return .result()
    }
}
