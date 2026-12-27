import Foundation
import AVFoundation
import MediaPlayer
import UIKit
import WidgetKit
import Capacitor

/// Native music engine for دندنة.
///
/// The web app owns the queue (shuffle, playlists, "for you" feeds). It hands
/// this engine the current song plus the songs before and after it. The
/// engine plays them with AVPlayer, so playback, the lock screen, the car
/// screen and headphone buttons keep working while iOS has frozen the web
/// view in the background: when a song ends, or next/previous is pressed in
/// the car, the engine moves on by itself and tells the web app afterwards.
@objc(DandanaAudioPlugin)
public class DandanaAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DandanaAudioPlugin"
    public let jsName = "DandanaAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "playItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNeighbors", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRepeat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSleep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNowPlaying", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLyrics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setOptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSkips", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getWidget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pretend", returnType: CAPPluginReturnPromise)
    ]

    /// One engine for the page, the widget's buttons and Siri. The last two can
    /// start the app in the background, where there is no page.
    static let shared = DandanaAudioPlugin()

    struct Item {
        let key: String
        let url: URL
        var title: String
        var artist: String
        var album: String
        var artwork: String?
        var duration: Double
        let live: Bool
        /// The library's id for this song (nil for streams and radio).
        let tid: String?
        /// A JSON file with the song's timed lyrics, if it has any.
        var lyrics: String?
        /// Parts that aren't music (talking, promos): jumped over while playing.
        var skips: [(start: Double, end: Double)]

        init?(_ o: JSObject) {
            guard let key = o["key"] as? String,
                  let raw = o["url"] as? String,
                  let url = Item.makeURL(raw) else { return nil }
            self.key = key
            self.url = url
            title = o["title"] as? String ?? ""
            artist = o["artist"] as? String ?? ""
            album = o["album"] as? String ?? ""
            artwork = o["artwork"] as? String
            duration = (o["duration"] as? Double) ?? Double(o["duration"] as? Int ?? 0)
            live = o["live"] as? Bool ?? false
            tid = o["tid"] as? String
            lyrics = o["lyrics"] as? String
            skips = Item.parseSkips(o["skips"] as? String)
        }

        /// "12.5-30,200-215" in seconds
        static func parseSkips(_ s: String?) -> [(start: Double, end: Double)] {
            return (s ?? "").split(separator: ",").compactMap { part -> (start: Double, end: Double)? in
                let p = part.split(separator: "-").compactMap { Double($0) }
                return p.count == 2 && p[1] > p[0] ? (start: p[0], end: p[1]) : nil
            }
        }

        /// The same fields `init` reads, to keep on disk.
        var saved: [String: Any] {
            var d: [String: Any] = [
                "key": key, "url": Item.portable(url.isFileURL ? url.path : url.absoluteString),
                "title": title, "artist": artist, "album": album, "duration": duration, "live": live,
                "skips": skips.map { "\($0.start)-\($0.end)" }.joined(separator: ",")
            ]
            if let a = artwork { d["artwork"] = Item.portable(a) }
            if let t = tid { d["tid"] = t }
            if let l = lyrics { d["lyrics"] = Item.portable(l) }
            return d
        }

        /// iOS moves the app's folder with every update: keep paths without it.
        private static let home = "@HOME@/"
        static func portable(_ path: String) -> String {
            guard !path.hasPrefix("http") else { return path }
            let plain = path.hasPrefix("file://") ? (URL(string: path)?.path ?? path) : path
            return plain.replacingOccurrences(of: "/.*/Containers/Data/Application/[^/]+/", with: home, options: .regularExpression)
        }
        static func local(_ path: String) -> String {
            path.replacingOccurrences(of: home, with: NSHomeDirectory() + "/")
        }

        static func makeURL(_ s: String) -> URL? {
            if s.hasPrefix("/") { return URL(fileURLWithPath: s) }
            if s.hasPrefix("file://") { return URL(string: s) }
            if s.hasPrefix("http://") || s.hasPrefix("https://") {
                return URL(string: s) ?? URL(string: s.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? s)
            }
            return nil
        }
    }

    struct LyricLine {
        let time: Double
        let text: String
        let sub: String
    }

    private var player = AVPlayer()
    private var current: Item?
    private var upcoming: [Item] = []
    private var history: [Item] = []
    private var preloaded: (key: String, item: AVPlayerItem)?
    private var wantPlaying = false
    private var rate: Float = 1
    private var repeatOne = false
    private var loopSingle = false
    private var finished = false
    private var lastSkip = Date.distantPast
    private var seekButtons = false
    private var carLyrics = true
    private var voiceFirst = true
    private var widgetOn = true
    private var pretendVoice = false
    private var lines: [LyricLine] = []
    private var lineIndex = -1
    private var listened: Double = 0
    private var lastTime: Double?
    private var pendingSeek: Double = 0
    private var timeObserver: Any?
    private var statusObs: NSKeyValueObservation?
    private var itemObs: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    private var failObserver: NSObjectProtocol?
    private var interruptedWhilePlaying = false
    private var interruptedAt = Date.distantPast
    private var sleepAt: Date?
    private var sleepEndOfTrack = false
    private var scanTimer: Timer?
    private var artKey: String?
    private var artImage: UIImage?
    private var nowOverride: (title: String, artist: String, artwork: String?)?
    private var seq = 0
    private var log: [[String: Any]] = []
    private var lastTimeEvent = Date.distantPast
    private var isSetUp = false
    private var saveWork: DispatchWorkItem?
    private var savedPosition = Date.distantPast
    private var widgetWork: DispatchWorkItem?
    private var widgetSeen = ""
    private var widgetStart: Double = 0
    private var widgetArt: (key: String, data: Data?)?
    private var widgetLyrics = true
    private var widgetLine = -1
    private var widgetLineWork: DispatchWorkItem?
    private var widgetReloaded = Date.distantPast
    private var widgetReloads = 0
    /// Redraws asked for since the widget last came for the song: many, and nobody has added it.
    private var widgetMisses = 0
    /// One song into the next: how many seconds they share (0: off), and the song on its way out.
    private var crossfade: Double = 0
    private var tail: AVPlayer?
    private var fadeTimer: Timer?
    private var fadeLength: Double = 0
    private var fadeDone: Double = 0
    /// Trial: silence that keeps the car's Bluetooth awake during a voice note.
    private var quietVoice = false
    private var quiet: AVAudioPlayer?
    private var quietTimer: Timer?

    // MARK: - lifecycle

    override public func load() {
        DispatchQueue.main.async { self.setup() }
    }

    private func setup() {
        if isSetUp { return }
        isSetUp = true
        configureSession()
        setupPlayer()
        setupRemote()
        CarServer.shared.onAsk = { [weak self] in self?.widgetMisses = 0 }
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(onInterruption(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        nc.addObserver(self, selector: #selector(onRouteChange(_:)), name: AVAudioSession.routeChangeNotification, object: nil)
        nc.addObserver(self, selector: #selector(onMediaReset(_:)), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
    }

    private func configureSession() {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .default, options: [])
    }

    private func activateSession() {
        try? AVAudioSession.sharedInstance().setActive(true)
    }

    private func setupPlayer() {
        if let o = timeObserver { player.removeTimeObserver(o) }
        statusObs = nil
        player = AVPlayer()
        player.automaticallyWaitsToMinimizeStalling = true
        player.allowsExternalPlayback = true
        timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] t in
            self?.onTick(t.seconds)
        }
        statusObs = player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.onStatus() }
        }
    }

    // MARK: - JS API

    @objc func playItem(_ call: CAPPluginCall) {
        guard let obj = call.getObject("item"), let item = Item(obj) else {
            call.reject("bad item"); return
        }
        let autoplay = call.getBool("autoplay", true)
        let startAt = call.getDouble("startAt", 0)
        let loop = call.getBool("loop", false)
        let up = (call.getArray("upcoming") as? [JSObject] ?? []).compactMap { Item($0) }
        let hist = (call.getArray("history") as? [JSObject] ?? []).compactMap { Item($0) }
        DispatchQueue.main.async {
            self.upcoming = up
            self.history = hist
            self.loopSingle = loop
            self.nowOverride = nil
            self.start(item, autoplay: autoplay, startAt: startAt)
            call.resolve()
        }
    }

    @objc func setNeighbors(_ call: CAPPluginCall) {
        let key = call.getString("key")
        let loop = call.getBool("loop", false)
        let up = (call.getArray("upcoming") as? [JSObject] ?? []).compactMap { Item($0) }
        let hist = (call.getArray("history") as? [JSObject] ?? []).compactMap { Item($0) }
        DispatchQueue.main.async {
            // ignore lists meant for a song the engine has already moved past
            if let key = key, key != self.current?.key { call.resolve(["applied": false]); return }
            self.upcoming = up
            self.history = hist
            self.loopSingle = loop
            self.preloadNext()
            self.saveLast()
            call.resolve(["applied": true])
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.doPlay(); call.resolve() }
    }

    @objc func pause(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.doPause(); call.resolve() }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.wantPlaying = false
            self.dropTail()
            self.endQuiet()
            self.player.pause()
            self.player.replaceCurrentItem(with: nil)
            self.current = nil
            self.upcoming = []
            self.history = []
            self.preloaded = nil
            self.lines = []
            self.lineIndex = -1
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            self.saveLast()
            self.widgetChanged()
            call.resolve()
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let t = call.getDouble("time", 0)
        DispatchQueue.main.async { self.doSeek(t); call.resolve() }
    }

    @objc func setRate(_ call: CAPPluginCall) {
        let r = Float(call.getDouble("rate", 1))
        DispatchQueue.main.async {
            self.rate = r > 0 ? r : 1
            if self.current?.live == true { return call.resolve() }
            self.player.defaultRate = self.rate
            if self.player.rate > 0 { self.player.rate = self.rate }
            self.tail?.defaultRate = self.rate
            if let t = self.tail, t.rate > 0 { t.rate = self.rate }
            self.updateNowPlaying()
            self.saveLast()
            call.resolve()
        }
    }

    @objc func setRepeat(_ call: CAPPluginCall) {
        let mode = call.getString("mode", "off")
        DispatchQueue.main.async { self.repeatOne = mode == "one"; self.saveLast(); call.resolve() }
    }

    @objc func setSleep(_ call: CAPPluginCall) {
        let at = call.getDouble("at")
        let end = call.getBool("endOfTrack", false)
        DispatchQueue.main.async {
            self.sleepAt = at.map { Date(timeIntervalSince1970: $0 / 1000) }
            self.sleepEndOfTrack = end
            call.resolve()
        }
    }

    /// Radio: show the song now on air instead of the station name.
    @objc func setNowPlaying(_ call: CAPPluginCall) {
        let key = call.getString("key")
        let title = call.getString("title")
        let artist = call.getString("artist", "")
        let artwork = call.getString("artwork")
        DispatchQueue.main.async {
            guard key == nil || key == self.current?.key else { return call.resolve() }
            if let title = title { self.nowOverride = (title, artist, artwork) } else { self.nowOverride = nil }
            self.updateNowPlaying(full: true)
            call.resolve()
        }
    }

    /// The current song's lyrics were written, translated or removed.
    @objc func setLyrics(_ call: CAPPluginCall) {
        let key = call.getString("key")
        let path = call.getString("lyrics")
        DispatchQueue.main.async {
            guard key == self.current?.key else { return call.resolve() }
            self.current?.lyrics = path
            self.loadLyrics(path)
            self.updateNowPlaying()
            self.saveLast()
            call.resolve(["lines": self.lines.count])
        }
    }

    /// The parts of the current song to jump over (looked up by the web app).
    @objc func setSkips(_ call: CAPPluginCall) {
        let key = call.getString("key")
        let skips = Item.parseSkips(call.getString("skips"))
        DispatchQueue.main.async {
            if key == self.current?.key { self.current?.skips = skips }
            call.resolve()
        }
    }

    /// carLyrics: the line being sung on the car and lock screen.
    /// carButtons: "tracks" (next/previous) or "seek" (10 seconds forward/back).
    /// voiceFirst: a play command from outside waits while another app talks.
    /// carWidget: the widget shows the song. widgetLyrics: and the line being sung.
    /// crossfade: seconds one song and the next share (0: off).
    /// quietVoice: silence goes on playing during a voice note.
    @objc func setOptions(_ call: CAPPluginCall) {
        let lyrics = call.getBool("carLyrics")
        let buttons = call.getString("carButtons")
        let voice = call.getBool("voiceFirst")
        let widget = call.getBool("carWidget")
        let words = call.getBool("widgetLyrics")
        let fade = call.getDouble("crossfade")
        let hush = call.getBool("quietVoice")
        DispatchQueue.main.async {
            if let f = fade { self.crossfade = max(0, min(f, 15)) }
            if let q = hush { self.quietVoice = q; if !q { self.endQuiet() } }
            if let l = lyrics { self.carLyrics = l }
            if let v = voice { self.voiceFirst = v }
            if let w = widget, w != self.widgetOn { self.widgetOn = w; self.updateWidget(force: true) }
            if let w = words, w != self.widgetLyrics { self.widgetLyrics = w; self.updateWidget(force: true) }
            if let b = buttons { self.seekButtons = b == "seek" }
            self.updateCommands()
            if self.current != nil { self.updateNowPlaying(); self.saveLast() }
            call.resolve()
        }
    }

    @objc func getState(_ call: CAPPluginCall) {
        let since = call.getInt("since", 0)
        DispatchQueue.main.async {
            call.resolve(self.state(since: since))
        }
    }

    // MARK: - playback

    private func state(since: Int = Int.max) -> [String: Any] {
        var d: [String: Any] = [
            "key": current?.key ?? NSNull(),
            "time": currentTime,
            "duration": duration,
            "playing": player.timeControlStatus != .paused,
            "buffering": player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
            "wantPlaying": wantPlaying,
            "seq": seq,
            "listened": listened,
            "tid": current?.tid ?? NSNull(),
            "lyricLines": lines.count,
            "fading": tail.map { $0.timeControlStatus == .playing } ?? false,
            "volume": Double(player.volume),
            "tailVolume": Double(tail?.volume ?? 0),
            "quiet": quiet?.isPlaying ?? false,
            "skipButtons": MPRemoteCommandCenter.shared().skipForwardCommand.isEnabled,
            "shownTitle": MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyTitle] as? String ?? "",
            "shownArtist": MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyArtist] as? String ?? ""
        ]
        if since < seq { d["log"] = log.filter { ($0["seq"] as? Int ?? 0) > since } }
        return d
    }

    private var currentTime: Double {
        let t = player.currentTime().seconds
        return t.isFinite ? max(0, t) : 0
    }

    private var duration: Double {
        if let d = player.currentItem?.duration.seconds, d.isFinite, d > 0 { return d }
        return current?.duration ?? 0
    }

    /// keepTail: the song before is still fading out (crossOver); anything else ends it.
    private func start(_ item: Item, autoplay: Bool, startAt: Double, keepTail: Bool = false) {
        if !keepTail { dropTail() }
        current = item
        finished = false
        listened = 0
        lastTime = nil
        pendingSeek = startAt
        loadLyrics(item.lyrics)
        lineIndex = line(at: startAt)
        let playerItem: AVPlayerItem
        if let p = preloaded, p.key == item.key, p.item.status != .failed {
            playerItem = p.item
        } else {
            playerItem = AVPlayerItem(url: item.url)
        }
        preloaded = nil
        playerItem.preferredForwardBufferDuration = item.live ? 0 : 30
        observe(playerItem)
        player.replaceCurrentItem(with: playerItem)
        player.defaultRate = item.live ? 1 : rate
        if autoplay {
            wantPlaying = true
            activateSession()
            if startAt <= 0.5 { player.play() }
        } else {
            wantPlaying = false
        }
        updateNowPlaying(full: true)
        updateCommands()
        preloadNext()
        savePosition(startAt)
        saveLast()
    }

    private func observe(_ item: AVPlayerItem) {
        itemObs = item.observe(\.status, options: [.initial, .new]) { [weak self] it, _ in
            DispatchQueue.main.async { self?.onItemStatus(it) }
        }
        let nc = NotificationCenter.default
        if let o = endObserver { nc.removeObserver(o) }
        if let o = failObserver { nc.removeObserver(o) }
        endObserver = nc.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.onEnded()
        }
        failObserver = nc.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] n in
            let err = n.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
            self?.onFailed(err?.localizedDescription ?? "playback failed")
        }
    }

    private func onItemStatus(_ it: AVPlayerItem) {
        guard it == player.currentItem else { return }
        switch it.status {
        case .readyToPlay:
            if pendingSeek > 0.5 {
                let t = pendingSeek
                pendingSeek = 0
                player.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
                    guard let self = self else { return }
                    if self.wantPlaying { self.player.play() }
                    self.updateNowPlaying()
                }
            }
            if var c = current, duration > 0 { c.duration = duration; current = c }
            emit("loaded", ["key": current?.key ?? "", "duration": duration])
            updateNowPlaying()
            updateCommands()
        case .failed:
            onFailed(it.error?.localizedDescription ?? "cannot open")
        default:
            break
        }
    }

    private func onFailed(_ message: String) {
        let key = current?.key ?? ""
        let canSkip = wantPlaying && !upcoming.isEmpty && current?.live != true
        emit("error", ["key": key, "message": message, "handled": canSkip])
        if canSkip {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
                // not if the user paused or picked another song meanwhile
                guard let self = self, self.current?.key == key, self.wantPlaying else { return }
                self.advance(dir: "auto")
            }
        }
    }

    private func doPlay() {
        guard let c = current else { return }
        endQuiet()
        // a sleep timer that ran out while the music was paused (last night) is over
        if let at = sleepAt, Date() >= at { sleepAt = nil }
        wantPlaying = true
        interruptedWhilePlaying = false
        activateSession()
        if finished {
            // the last song had ended: go on with what was added since, or play it again
            if !upcoming.isEmpty { advance(dir: "auto") } else { start(c, autoplay: true, startAt: 0) }
            return
        }
        let item = player.currentItem
        if c.live || item == nil || item?.status == .failed {
            // live radio always reconnects; a broken item is rebuilt at the same spot
            let t = c.live ? 0 : currentTime
            start(c, autoplay: true, startAt: t)
            return
        }
        player.play()
        tail?.play()
        updateNowPlaying()
    }

    private func doPause() {
        wantPlaying = false
        interruptedWhilePlaying = false
        endQuiet()
        player.pause()
        tail?.pause()
        updateNowPlaying()
        savePosition(finished ? 0 : currentTime)
    }

    private func doSeek(_ t: Double, keepTail: Bool = false) {
        guard let c = current, !c.live else { return }
        if !keepTail { dropTail() }
        let target = max(0, min(t, duration > 0 ? duration - 0.2 : t))
        finished = false
        lastTime = nil
        player.seek(to: CMTime(seconds: target, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            guard let self = self else { return }
            self.lineIndex = self.line(at: self.currentTime)
            self.updateNowPlaying()
            self.emit("seeked", ["time": self.currentTime])
        }
    }

    private func onTick(_ t: Double) {
        guard t.isFinite else { return }
        if let last = lastTime, player.timeControlStatus == .playing {
            let d = t - last
            if d > 0 && d < 2 { listened += d }
        }
        lastTime = t
        if wantPlaying, Date().timeIntervalSince(savedPosition) > 10 { savePosition(t) }
        if wantPlaying, let c = current, let s = c.skips.first(where: { t >= $0.start && t < $0.end - 0.6 }),
           Date().timeIntervalSince(lastSkip) > 1.5 {
            lastSkip = Date()
            emit("skipped", ["key": c.key])
            if duration > 0 && s.end >= duration - 1 {
                player.pause()
                onEnded()
            } else {
                doSeek(s.end, keepTail: true)
            }
            return
        }
        if let left = crossLeft(t) { crossOver(left); return }
        if !lines.isEmpty {
            let i = line(at: t)
            if i != lineIndex {
                lineIndex = i
                if carLyrics { updateNowPlaying() }
            }
            let w = CarNow.page(lines.map(\.time), rate: Double(player.rate), at: t)
            if w != widgetLine {
                widgetLine = w
                if player.timeControlStatus == .playing { widgetNewLine() }
            }
        }
        if let at = sleepAt, Date() >= at {
            sleepAt = nil
            doPause()
            emit("sleep", [:])
        }
        // the web view only needs the clock while it is on screen
        if UIApplication.shared.applicationState == .active, Date().timeIntervalSince(lastTimeEvent) > 0.45 {
            lastTimeEvent = Date()
            notifyListeners("time", data: ["time": t, "duration": duration, "key": current?.key ?? ""])
        }
    }

    private func onStatus() {
        emit("status", [
            "playing": player.timeControlStatus != .paused,
            "buffering": player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
            "key": current?.key ?? ""
        ])
        updateNowPlaying()
    }

    private func onEnded() {
        guard let c = current else { return }
        if sleepEndOfTrack {
            sleepEndOfTrack = false
            finished = true
            doPause()
            emit("sleep", [:])
            return
        }
        if (repeatOne || (loopSingle && upcoming.isEmpty)) && !c.live {
            record("looped", ["key": c.key, "listened": listened])
            listened = 0
            lastTime = nil
            player.seek(to: .zero) { [weak self] _ in self?.player.play() }
            return
        }
        if !upcoming.isEmpty {
            advance(dir: "auto")
        } else {
            wantPlaying = false
            finished = true
            record("ended", ["key": c.key, "listened": listened])
            updateNowPlaying()
            savePosition(0)
        }
    }

    // MARK: - one song into the next

    /// Time to bring the next song in? → the seconds left of this one.
    private func crossLeft(_ t: Double) -> Double? {
        guard crossfade > 0, wantPlaying, player.timeControlStatus == .playing, tail == nil, !repeatOne, !sleepEndOfTrack, !finished,
              let c = current, !c.live, let n = upcoming.first, !n.live, n.url.isFileURL, duration > 0 else { return nil }
        // the music may end before the file does (the talk after it is skipped)
        let end = c.skips.first { $0.end >= duration - 1 }?.start ?? duration
        let left = (end - t) / Double(max(rate, 0.1))
        guard left <= crossfade, left > 0.4 else { return nil }
        // short pieces (a jingle, a voice memo) play one after the other
        guard end >= crossfade * 2 + 1, n.duration <= 0 || n.duration >= crossfade * 2 + 1 else { return nil }
        return left
    }

    /// The next song starts now, on a player of its own, and becomes the current
    /// one: its name and words are what the car shows from here. The song before
    /// goes on under it, quieter and quieter.
    private func crossOver(_ seconds: Double) {
        let old = player
        setupPlayer()
        tail = old
        player.volume = 0
        fadeLength = seconds
        fadeDone = 0
        advance(dir: "auto", keepTail: true)
        let timer = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in self?.fadeStep() }
        RunLoop.main.add(timer, forMode: .common)
        fadeTimer = timer
    }

    private func fadeStep() {
        guard let old = tail else { return dropTail() }
        // paused, or the new song isn't sounding yet: wait with it
        guard player.timeControlStatus == .playing else { return }
        fadeDone += 0.05
        let p = min(1, fadeDone / max(0.2, fadeLength))
        // equal power: no dip in the middle
        player.volume = Float(sin(p * .pi / 2))
        old.volume = Float(cos(p * .pi / 2))
        if p >= 1 { dropTail() }
    }

    private func dropTail() {
        fadeTimer?.invalidate()
        fadeTimer = nil
        if let old = tail {
            tail = nil
            old.pause()
            old.replaceCurrentItem(with: nil)
        }
        if player.volume != 1 { player.volume = 1 }
    }

    // MARK: - next, previous

    /// Move to the next song on our own (end of song, or "next" from the car).
    private func advance(dir: String, keepTail: Bool = false) {
        guard let from = current, !upcoming.isEmpty else { return }
        let l = listened
        let next = upcoming.removeFirst()
        history.append(from)
        if history.count > 50 { history.removeFirst(history.count - 50) }
        nowOverride = nil
        start(next, autoplay: true, startAt: 0, keepTail: keepTail)
        record("advanced", ["key": next.key, "from": from.key, "dir": dir, "listened": l])
    }

    private func back() {
        guard let cur = current else { return }
        if cur.live || currentTime > 4 || history.isEmpty {
            doSeek(0)
            if !wantPlaying { doPlay() }
            return
        }
        let l = listened
        let prev = history.removeLast()
        upcoming.insert(cur, at: 0)
        nowOverride = nil
        start(prev, autoplay: true, startAt: 0)
        record("advanced", ["key": prev.key, "from": cur.key, "dir": "prev", "listened": l])
    }

    private func preloadNext() {
        guard let n = upcoming.first, !n.live else { preloaded = nil; return }
        if preloaded?.key == n.key { return }
        let it = AVPlayerItem(url: n.url)
        preloaded = (n.key, it)
    }

    // MARK: - events

    private func emit(_ name: String, _ data: [String: Any]) {
        notifyListeners(name, data: data)
    }

    /// Events the web app must not miss: kept in a log it reads back when it wakes up.
    private func record(_ name: String, _ data: [String: Any]) {
        seq += 1
        var d = data
        d["seq"] = seq
        d["type"] = name
        d["at"] = Date().timeIntervalSince1970 * 1000
        log.append(d)
        if log.count > 400 { log.removeFirst(log.count - 400) }
        notifyListeners(name, data: d)
    }

    // MARK: - lock screen, car, headphones

    private func setupRemote() {
        UIApplication.shared.beginReceivingRemoteControlEvents()
        let cc = MPRemoteCommandCenter.shared()
        cc.playCommand.addTarget { [weak self] _ in self?.outsidePlay() ?? .commandFailed }
        cc.pauseCommand.addTarget { [weak self] _ in self?.doPause(); return .success }
        cc.stopCommand.addTarget { [weak self] _ in self?.doPause(); return .success }
        cc.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            if self.player.timeControlStatus == .paused { return self.outsidePlay() }
            self.doPause()
            return .success
        }
        cc.nextTrackCommand.addTarget { [weak self] _ in
            guard let self = self, self.current != nil else { return .noActionableNowPlayingItem }
            if self.upcoming.isEmpty {
                self.record("remote", ["command": "next"])
            } else {
                self.advance(dir: "next")
            }
            return .success
        }
        cc.previousTrackCommand.addTarget { [weak self] _ in
            guard let self = self, self.current != nil else { return .noActionableNowPlayingItem }
            self.back()
            return .success
        }
        // moving along the song from the lock screen or a car screen,
        // alongside next/previous (Safari can only offer one or the other)
        cc.changePlaybackPositionCommand.addTarget { [weak self] e in
            guard let self = self, let e = e as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self.doSeek(e.positionTime)
            return .success
        }
        cc.seekForwardCommand.addTarget { [weak self] e in self?.scan(e, by: 5) ?? .commandFailed }
        cc.seekBackwardCommand.addTarget { [weak self] e in self?.scan(e, by: -5) ?? .commandFailed }
        cc.skipForwardCommand.preferredIntervals = [10]
        cc.skipBackwardCommand.preferredIntervals = [10]
        cc.skipForwardCommand.isEnabled = false
        cc.skipBackwardCommand.isEnabled = false
        cc.skipForwardCommand.addTarget { [weak self] e in self?.skip(e, 1) ?? .commandFailed }
        cc.skipBackwardCommand.addTarget { [weak self] e in self?.skip(e, -1) ?? .commandFailed }
        cc.likeCommand.isEnabled = false
        cc.dislikeCommand.isEnabled = false
        cc.bookmarkCommand.isEnabled = false
        cc.changeRepeatModeCommand.isEnabled = false
        cc.changeShuffleModeCommand.isEnabled = false
    }

    /// Another app is talking right now: a WhatsApp voice note, a call.
    private var othersTalk: Bool {
        if pretendVoice { return true }
        guard player.timeControlStatus == .paused else { return false }
        let s = AVAudioSession.sharedInstance()
        return s.secondaryAudioShouldBeSilencedHint || (interruptedWhilePlaying && s.isOtherAudioPlaying)
    }

    /// "Play" from the car, headphones or the lock screen. Some car screens send
    /// it by themselves, for example when the volume is turned up during a voice
    /// note; obeying would cut the voice note off. The music comes back on its
    /// own when it ends (onInterruption), or with the next press after it.
    private func outsidePlay() -> MPRemoteCommandHandlerStatus {
        if voiceFirst && othersTalk {
            NSLog("DANDANA play from outside ignored: another app is talking")
            return .commandFailed
        }
        doPlay()
        return .success
    }

    /// The self-test: "voice" / "quiet" stand for another app talking; "play" for the car's button.
    @objc func pretend(_ call: CAPPluginCall) {
        let what = call.getString("what", "")
        DispatchQueue.main.async {
            #if DEBUG
            switch what {
            case "voice", "quiet":
                self.pretendVoice = what == "voice"
                NotificationCenter.default.post(name: AVAudioSession.interruptionNotification, object: nil, userInfo: what == "voice"
                    ? [AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.began.rawValue]
                    : [AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.ended.rawValue,
                       AVAudioSessionInterruptionOptionKey: AVAudioSession.InterruptionOptions.shouldResume.rawValue])
                if what == "voice" { self.player.pause() }
            case "play":
                _ = self.outsidePlay()
            default:
                break
            }
            call.resolve(["on": true])
            #else
            call.resolve(["on": false])
            #endif
        }
    }

    /// Holding fast-forward/rewind (car buttons, some head units).
    private func scan(_ e: MPRemoteCommandEvent, by step: Double) -> MPRemoteCommandHandlerStatus {
        guard let e = e as? MPSeekCommandEvent, current?.live != true else { return .commandFailed }
        scanTimer?.invalidate()
        scanTimer = nil
        if e.type == .beginSeeking {
            scanTimer = Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in
                guard let self = self else { return }
                self.doSeek(self.currentTime + step)
            }
        }
        return .success
    }

    private func skip(_ e: MPRemoteCommandEvent, _ sign: Double) -> MPRemoteCommandHandlerStatus {
        guard current != nil, current?.live != true else { return .commandFailed }
        let by = (e as? MPSkipIntervalCommandEvent)?.interval ?? 15
        doSeek(currentTime + sign * (by > 0 ? by : 10))
        return .success
    }

    private func updateCommands() {
        let cc = MPRemoteCommandCenter.shared()
        let seekable = current != nil && current?.live != true
        cc.changePlaybackPositionCommand.isEnabled = seekable
        cc.seekForwardCommand.isEnabled = seekable
        cc.seekBackwardCommand.isEnabled = seekable
        // iOS shows one pair of buttons: 15-second skips, or next/previous
        let skips = seekButtons && seekable
        cc.skipForwardCommand.isEnabled = skips
        cc.skipBackwardCommand.isEnabled = skips
        cc.nextTrackCommand.isEnabled = current != nil && !skips
        cc.previousTrackCommand.isEnabled = current != nil && !skips
    }

    private func updateNowPlaying(full: Bool = false) {
        guard let c = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        if full || info[MPMediaItemPropertyTitle] == nil {
            info = [:]
        }
        let title = nowOverride?.title ?? c.title
        let artist = nowOverride.map { $0.artist.isEmpty ? c.title : $0.artist } ?? c.artist
        if let l = shownLine {
            // the words being sung take the big line; the translation (if any)
            // and the song's name go under it
            let song = [title, artist].filter { !$0.isEmpty }.joined(separator: " — ")
            info[MPMediaItemPropertyTitle] = l.text
            info[MPMediaItemPropertyArtist] = l.sub.isEmpty ? song : l.sub
            info[MPMediaItemPropertyAlbumTitle] = l.sub.isEmpty ? (c.album.isEmpty ? "دندنة" : c.album) : song
        } else {
            info[MPMediaItemPropertyTitle] = title.isEmpty ? "دندنة" : title
            info[MPMediaItemPropertyArtist] = artist
            info[MPMediaItemPropertyAlbumTitle] = c.album.isEmpty ? "دندنة" : c.album
        }
        info[MPNowPlayingInfoPropertyIsLiveStream] = c.live
        info[MPNowPlayingInfoPropertyMediaType] = MPNowPlayingInfoMediaType.audio.rawValue
        if !c.live && duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = duration
            info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = currentTime
        } else {
            info.removeValue(forKey: MPMediaItemPropertyPlaybackDuration)
            info.removeValue(forKey: MPNowPlayingInfoPropertyElapsedPlaybackTime)
        }
        let playing = player.timeControlStatus == .playing
        info[MPNowPlayingInfoPropertyPlaybackRate] = playing ? Double(player.rate) : 0.0
        info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = 1.0
        let artSource = nowOverride?.artwork ?? c.artwork
        let wantKey = c.key + "|" + (artSource ?? "")
        if artKey == wantKey, let img = artImage {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
        } else {
            info.removeValue(forKey: MPMediaItemPropertyArtwork)
            loadArtwork(artSource, key: wantKey)
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        widgetChanged()
    }

    // MARK: - the widget (Home Screen and CarPlay)

    /// Something the widget shows may have changed.
    private func widgetChanged() {
        widgetWork?.cancel()
        let w = DispatchWorkItem { [weak self] in self?.updateWidget() }
        widgetWork = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: w)
    }

    /// Other lines are sung (a page of them, see CarNow.pages). iOS doesn't keep to a list of lines a few seconds apart
    /// (Apple: "at least about 5 minutes"), so the widget is drawn again for each one,
    /// which costs nothing while دندنة is the app that plays (Apple: "Keeping a widget
    /// up to date").
    private func widgetNewLine() {
        guard widgetOn, widgetLyrics, widgetLineWork == nil else { return }
        let since = Date().timeIntervalSince(widgetReloaded)
        // nobody came for the last ones: the widget isn't there. Look again now and then.
        if widgetMisses >= 8 && since < 20 { return }
        if since >= 1.5 { return updateWidget(force: true) }
        let w = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            self.widgetLineWork = nil
            if self.wantPlaying { self.updateWidget(force: true) }
        }
        widgetLineWork = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5 - since, execute: w)
    }

    /// Hands the song to the widget; tells iOS to redraw it only when what it shows is different.
    private func updateWidget(force: Bool = false, done: (() -> Void)? = nil) {
        let n = widgetState()
        // same song, same state, and the song has run on normally since the last time
        let start = n.rate > 0 ? n.at - n.position / n.rate : n.position
        let seen = [n.key, n.title, n.artist, "\(n.playing)", "\(n.rate)", "\(Int(n.duration))", "\(n.art?.count ?? 0)",
                    "\(n.lines.map { $0.text + $0.sub }.joined().hashValue)"].joined(separator: "|")
        if !force && seen == widgetSeen && abs(start - widgetStart) < 0.7 { done?(); return }
        widgetSeen = seen
        widgetStart = start
        widgetReloaded = Date()
        widgetReloads += 1
        widgetMisses += 1
        guard let data = try? JSONEncoder().encode(n) else { done?(); return }
        // stay awake long enough for the widget to come and ask, also when paused
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            if task != .invalid { app.endBackgroundTask(task) }
            task = .invalid
        }
        task = app.beginBackgroundTask(withName: "widget", expirationHandler: end)
        CarServer.shared.publish(data) {
            WidgetCenter.shared.reloadTimelines(ofKind: CarLink.kind)
            DispatchQueue.main.async { done?() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 5, execute: end)
        }
    }

    private func widgetState() -> CarNow {
        var n = CarNow()
        n.at = Date().timeIntervalSince1970
        guard widgetOn, let c = current else { return n }
        n.key = c.key
        n.title = nowOverride?.title ?? c.title
        n.artist = nowOverride.map { $0.artist.isEmpty ? c.title : $0.artist } ?? c.artist
        n.live = c.live
        // a call or a voice note has stopped the music: the play button shows meanwhile
        n.playing = wantPlaying && !interruptedWhilePlaying
        n.rate = n.playing && player.timeControlStatus == .playing ? Double(player.rate) : 0
        n.duration = c.live ? 0 : duration
        n.position = pendingSeek > 0.5 ? pendingSeek : currentTime
        if widgetLyrics && !c.live { n.lines = lines.map { CarNow.Line(t: $0.time, text: $0.text, sub: $0.sub) } }
        if let img = artImage, let key = artKey {
            if widgetArt?.key != key {
                let small = img.preparingThumbnail(of: CGSize(width: 140, height: 140 * img.size.height / max(1, img.size.width)))
                widgetArt = (key, small?.jpegData(compressionQuality: 0.7))
            }
            n.art = widgetArt?.data
        }
        return n
    }

    /// A button of the widget, or "Hey Siri, شغّل دندنة": "play", "toggle", "next" or "prev".
    func remote(_ command: String) async {
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            DispatchQueue.main.async {
                self.setup()
                if self.current == nil {
                    // the app was closed: go on from where the music stopped
                    if self.loadLast(), command == "next", !self.upcoming.isEmpty { self.advance(dir: "next") }
                } else {
                    switch command {
                    case "next":
                        if self.upcoming.isEmpty { self.record("remote", ["command": "next"]) } else { self.advance(dir: "next") }
                    case "prev":
                        self.back()
                    case "play":
                        self.doPlay()
                    default:
                        if self.player.timeControlStatus == .paused { self.doPlay() } else { self.doPause() }
                    }
                }
                self.updateWidget(force: true) { c.resume() }
            }
        }
    }

    /// The self-test: what the widget gets when it asks.
    @objc func getWidget(_ call: CAPPluginCall) {
        let press = call.getString("press")
        Task {
            if let p = press { await self.remote(p) }
            guard let n = await CarLink.fetch() else { return call.reject("the widget gets no answer") }
            let list = n.entries(from: Date())
            call.resolve([
                "reloads": self.widgetReloads,
                "title": n.title, "playing": n.playing, "position": n.position(at: Date()), "art": n.art?.count ?? 0,
                "lines": list.map { ["in": $0.date.timeIntervalSinceNow, "text": $0.lines.map(\.text).joined(separator: "\n"), "sub": $0.lines.map(\.sub).joined(separator: "\n")] as [String: Any] }
            ])
        }
    }

    // MARK: - the last queue, for when a button of the widget starts the app

    private static let lastFile: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("last-queue.json")
    }()

    private func saveLast() {
        saveWork?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            guard let c = self.current else { try? FileManager.default.removeItem(at: Self.lastFile); return }
            let d: [String: Any] = [
                "current": c.saved, "upcoming": self.upcoming.prefix(40).map(\.saved), "history": self.history.suffix(10).map(\.saved),
                "loop": self.loopSingle, "repeatOne": self.repeatOne, "rate": Double(self.rate),
                "carLyrics": self.carLyrics, "seekButtons": self.seekButtons, "voiceFirst": self.voiceFirst, "carWidget": self.widgetOn, "widgetLyrics": self.widgetLyrics,
                "crossfade": self.crossfade, "quietVoice": self.quietVoice
            ]
            guard let data = try? JSONSerialization.data(withJSONObject: d) else { return }
            DispatchQueue.global(qos: .utility).async { try? data.write(to: Self.lastFile, options: .atomic) }
        }
        saveWork = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: w)
    }

    private func savePosition(_ t: Double) {
        savedPosition = Date()
        UserDefaults.standard.set(current?.live == true ? 0 : t, forKey: "lastPosition")
    }

    /// Plays the last song again from where it stopped. false: there is none.
    private func loadLast() -> Bool {
        guard let data = try? Data(contentsOf: Self.lastFile),
              let d = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return false }
        let read: (Any?) -> Item? = { o in
            guard var o = o as? [String: Any] else { return nil }
            for k in ["url", "artwork", "lyrics"] { if let p = o[k] as? String { o[k] = Item.local(p) } }
            guard let js = JSTypes.coerceDictionaryToJSObject(o as [AnyHashable: Any]), let i = Item(js),
                  !i.url.isFileURL || FileManager.default.fileExists(atPath: i.url.path) else { return nil }
            return i
        }
        var up = (d["upcoming"] as? [Any] ?? []).compactMap { read($0) }
        var at = UserDefaults.standard.double(forKey: "lastPosition")
        var item = read(d["current"])
        if item == nil && !up.isEmpty { item = up.removeFirst(); at = 0 } // that song was deleted
        guard let first = item else { return false }
        history = (d["history"] as? [Any] ?? []).compactMap { read($0) }
        upcoming = up
        loopSingle = d["loop"] as? Bool ?? false
        repeatOne = d["repeatOne"] as? Bool ?? false
        rate = Float(d["rate"] as? Double ?? 1)
        carLyrics = d["carLyrics"] as? Bool ?? true
        seekButtons = d["seekButtons"] as? Bool ?? false
        voiceFirst = d["voiceFirst"] as? Bool ?? true
        widgetOn = d["carWidget"] as? Bool ?? true
        widgetLyrics = d["widgetLyrics"] as? Bool ?? true
        crossfade = d["crossfade"] as? Double ?? 0
        quietVoice = d["quietVoice"] as? Bool ?? false
        start(first, autoplay: true, startAt: at)
        return true
    }

    // MARK: - lyrics on the car and lock screen

    private var shownLine: LyricLine? {
        guard carLyrics, current?.live != true, lines.indices.contains(lineIndex) else { return nil }
        let l = lines[lineIndex]
        return l.text.isEmpty ? nil : l
    }

    /// The line being sung at `t` (shown a moment early: car screens lag a little), or -1 before the first.
    private func line(at t: Double) -> Int {
        var lo = 0, hi = lines.count
        while lo < hi {
            let mid = (lo + hi) / 2
            if lines[mid].time <= t + 0.35 { lo = mid + 1 } else { hi = mid }
        }
        return lo - 1
    }

    /// {"lines":[{"t":12.3,"text":"…","sub":"translation"}]}, written by the web app (lyricfiles.js).
    private func loadLyrics(_ path: String?) {
        lines = []
        lineIndex = -1
        guard let path = path, !path.isEmpty,
              let data = FileManager.default.contents(atPath: path),
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let list = json["lines"] as? [[String: Any]] else { return }
        lines = list.compactMap { l in
            guard let t = (l["t"] as? NSNumber)?.doubleValue else { return nil }
            return LyricLine(time: t, text: l["text"] as? String ?? "", sub: l["sub"] as? String ?? "")
        }.sorted { $0.time < $1.time }
        lineIndex = line(at: currentTime)
    }

    private func loadArtwork(_ src: String?, key: String) {
        artKey = key
        artImage = nil
        let fallback: () -> UIImage? = { UIImage(named: "DefaultArt") }
        guard let src = src, !src.isEmpty else {
            artImage = fallback()
            if artImage != nil { updateNowPlaying() }
            return
        }
        if src.hasPrefix("/") || src.hasPrefix("file://") {
            let path = src.hasPrefix("file://") ? (URL(string: src)?.path ?? "") : src
            artImage = UIImage(contentsOfFile: path) ?? fallback()
            if artImage != nil { updateNowPlaying() }
            return
        }
        guard let url = URL(string: src), url.scheme?.hasPrefix("http") == true else {
            artImage = fallback()
            return
        }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            let img = data.flatMap { UIImage(data: $0) }
            DispatchQueue.main.async {
                guard let self = self, self.artKey == key else { return }
                self.artImage = img ?? fallback()
                if self.artImage != nil { self.updateNowPlaying() }
            }
        }.resume()
    }

    // MARK: - interruptions (calls, voice notes, Siri) and routes

    @objc private func onInterruption(_ n: Notification) {
        guard let info = n.userInfo,
              let raw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        DispatchQueue.main.async {
            if type == .began {
                if self.wantPlaying {
                    self.interruptedWhilePlaying = true
                    self.interruptedAt = Date()
                }
                self.emit("interruption", ["state": "began"])
                self.updateNowPlaying()
                if self.quietVoice && self.interruptedWhilePlaying { self.startQuiet() }
            } else {
                let opts = AVAudioSession.InterruptionOptions(rawValue: info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
                let short = Date().timeIntervalSince(self.interruptedAt) < 180
                let resume = self.interruptedWhilePlaying && (opts.contains(.shouldResume) || short)
                self.endQuiet()
                self.emit("interruption", ["state": "ended", "resumed": resume])
                if resume {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.doPlay() }
                }
            }
        }
    }

    /// A trial for cars that go mute when the music pauses, and then also mute the
    /// voice note: silence goes on, mixed under the other app. iOS then sends no
    /// "ended", so we look for ourselves whether the other app is still talking.
    private func startQuiet() {
        guard quiet == nil else { return }
        let s = AVAudioSession.sharedInstance()
        do {
            try s.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try s.setActive(true)
            let p = try AVAudioPlayer(data: Self.silence)
            p.numberOfLoops = -1
            guard p.play() else { throw NSError(domain: "dandana", code: 2) }
            quiet = p
        } catch {
            // a phone call, for example: as if the trial were off
            NSLog("DANDANA silence during the voice note: no (\(error.localizedDescription))")
            configureSession()
            return
        }
        var calm = 0
        let began = Date()
        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let self = self, self.quiet != nil else { return }
            let talking = self.pretendVoice || s.isOtherAudioPlaying
            calm = talking ? 0 : calm + 1
            if Date().timeIntervalSince(began) > 600 { return self.endQuiet() }
            // two seconds of quiet: the voice note is over
            guard calm >= 4, Date().timeIntervalSince(began) > 2 else { return }
            let resume = self.interruptedWhilePlaying
            self.endQuiet()
            if resume { self.doPlay() }
        }
        RunLoop.main.add(timer, forMode: .common)
        quietTimer = timer
    }

    private func endQuiet() {
        quietTimer?.invalidate()
        quietTimer = nil
        guard let p = quiet else { return }
        quiet = nil
        p.stop()
        configureSession()
    }

    /// One second of nothing (WAV, 8 kHz).
    private static let silence: Data = {
        func le<T: FixedWidthInteger>(_ v: T) -> Data { withUnsafeBytes(of: v.littleEndian) { Data($0) } }
        let n: UInt32 = 16000
        var d = Data("RIFF".utf8) + le(36 + n) + Data("WAVEfmt ".utf8)
        d += le(UInt32(16)) + le(UInt16(1)) + le(UInt16(1))
        d += le(UInt32(8000)) + le(UInt32(16000)) + le(UInt16(2)) + le(UInt16(16))
        d += Data("data".utf8) + le(n)
        d += Data(count: Int(n))
        return d
    }()

    @objc private func onRouteChange(_ n: Notification) {
        guard let raw = n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: raw) else { return }
        if reason == .oldDeviceUnavailable {
            // headphones unplugged / car disconnected: pause like the Music app
            DispatchQueue.main.async {
                guard self.wantPlaying else { return }
                self.doPause()
                self.emit("status", ["playing": false, "buffering": false, "key": self.current?.key ?? ""])
            }
        }
    }

    @objc private func onMediaReset(_ n: Notification) {
        DispatchQueue.main.async {
            let c = self.current
            let t = self.currentTime
            let was = self.wantPlaying
            self.dropTail()
            self.endQuiet()
            self.configureSession()
            self.setupPlayer()
            if let c = c { self.start(c, autoplay: was, startAt: c.live ? 0 : t) }
        }
    }
}
