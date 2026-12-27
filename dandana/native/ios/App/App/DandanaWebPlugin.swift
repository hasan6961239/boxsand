import AVFoundation
import Capacitor
import Foundation
import UIKit
import WebKit
import YouTubeKit

/// The «تنزيل» page's native half.
///
/// `open` shows a site (YouTube, TikTok…) inside the app, with a button that
/// sends the page on screen to the web app as something to download.
/// `streams` asks YouTube, from the phone itself, where a video's files are
/// (the open-source YouTubeKit). `join` puts a separate sound and picture into
/// one file, without encoding anything again.
@objc(DandanaWebPlugin)
public class DandanaWebPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DandanaWebPlugin"
    public let jsName = "DandanaWeb"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "streams", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "join", returnType: CAPPluginReturnPromise)
    ]

    private weak var browser: SiteBrowser?

    // MARK: - the browser

    /// url, title · match: [regex] of the pages that hold one song or clip ·
    /// choices: [{id, label}] shown when the button is tapped.
    /// Events: "pick" {url, title, choice} · "webPlay" (the page started to make sound) · "closed".
    @objc func open(_ call: CAPPluginCall) {
        guard let s = call.getString("url"), let url = URL(string: s) else { return call.reject("bad url") }
        let title = call.getString("title") ?? ""
        let match = (call.getArray("match") ?? []).compactMap { $0 as? String }.compactMap { try? NSRegularExpression(pattern: $0, options: [.caseInsensitive]) }
        let choices: [(String, String)] = (call.getArray("choices") ?? []).compactMap {
            guard let o = $0 as? [String: Any], let id = o["id"] as? String, let label = o["label"] as? String else { return nil }
            return (id, label)
        }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { return call.reject("no view") }
            if let b = self.browser { b.load(url); return call.resolve() }
            let b = SiteBrowser(url: url, title: title, match: match, choices: choices)
            b.onPick = { [weak self] url, title, choice in self?.notifyListeners("pick", data: ["url": url, "title": title, "choice": choice]) }
            b.onSound = { [weak self] in self?.notifyListeners("webPlay", data: [:]) }
            b.onClose = { [weak self] in self?.notifyListeners("closed", data: [:]) }
            // over (not instead of) the web app, which goes on working behind it
            b.modalPresentationStyle = .overFullScreen
            self.browser = b
            host.present(b, animated: true) { call.resolve() }
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.browser?.finish()
            call.resolve()
        }
    }

    /// text: the line above the browser's button ("" hides it).
    @objc func status(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            self.browser?.status(text)
            call.resolve(["open": self.browser != nil])
        }
    }

    // MARK: - YouTube, from the phone itself

    /// id → {title, streams: [{url, ext, audio, video, height, bitrate, native, wait}]}
    @objc func streams(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), id.count == 11 else { return call.reject("bad id") }
        Task {
            do {
                let video = YouTube(videoID: id, methods: [.local])
                let all = try await video.streams
                let title = (try? await video.metadata)?.title ?? ""
                let list: [[String: Any]] = all.map { s in
                    [
                        "url": s.url.absoluteString,
                        "ext": s.fileExtension.rawValue,
                        "audio": s.includesAudioTrack,
                        "video": s.includesVideoTrack,
                        "height": s.videoResolution ?? 0,
                        "bitrate": s.averageBitrate ?? s.bitrate ?? 0,
                        "native": s.isNativelyPlayable,
                        "wait": max(0, s.availableAt.timeIntervalSinceNow)
                    ]
                }
                call.resolve(["title": title, "streams": list])
            } catch {
                let code = (error as? YouTubeKitError)?.rawValue ?? "extract"
                call.reject(error.localizedDescription, code)
            }
        }
    }

    /// audio, video (either may be missing): files · to: the new file · seconds: the real
    /// length, when known (YouTube's sound files claim twice as much) · title, artist.
    @objc func join(_ call: CAPPluginCall) {
        guard let to = file(call.getString("to"), call.getString("root")) else { return call.reject("bad path") }
        let parts: [(URL, AVMediaType)] = [
            (file(call.getString("video"), call.getString("root")), AVMediaType.video),
            (file(call.getString("audio"), call.getString("root")), AVMediaType.audio)
        ].compactMap { u, t in u.map { ($0, t) } }
        guard !parts.isEmpty else { return call.reject("nothing to join") }
        let seconds = call.getDouble("seconds") ?? 0
        let names: [(AVMetadataIdentifier, String)] = [(.commonIdentifierTitle, call.getString("title") ?? ""), (.commonIdentifierArtist, call.getString("artist") ?? "")]
        Task {
            do {
                let whole = AVMutableComposition()
                for (url, type) in parts {
                    let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
                    guard let from = try await asset.loadTracks(withMediaType: type).first,
                          let track = whole.addMutableTrack(withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid) else { throw NSError(domain: "dandana", code: 1, userInfo: [NSLocalizedDescriptionKey: "no \(type.rawValue) in the file"]) }
                    var range = try await from.load(.timeRange)
                    if seconds > 1 { range.duration = CMTimeMinimum(range.duration, CMTime(seconds: seconds, preferredTimescale: 44100)) }
                    try track.insertTimeRange(range, of: from, at: .zero)
                    if type == .video { track.preferredTransform = try await from.load(.preferredTransform) }
                }
                guard let out = AVAssetExportSession(asset: whole, presetName: AVAssetExportPresetPassthrough) else { return call.reject("cannot join") }
                let hasVideo = parts.contains { $0.1 == .video }
                try? FileManager.default.removeItem(at: to)
                out.outputURL = to
                out.outputFileType = hasVideo ? .mp4 : .m4a
                out.shouldOptimizeForNetworkUse = true
                out.metadata = names.filter { !$0.1.isEmpty }.map { id, value in
                    let m = AVMutableMetadataItem()
                    m.identifier = id
                    m.value = value as NSString
                    m.extendedLanguageTag = "und"
                    return m
                }
                await out.export()
                if out.status != .completed { return call.reject(out.error?.localizedDescription ?? "join failed") }
                let size = ((try? FileManager.default.attributesOfItem(atPath: to.path))?[.size] as? NSNumber)?.int64Value ?? 0
                let length = (try? await AVURLAsset(url: to).load(.duration).seconds) ?? 0
                call.resolve(["size": size, "duration": length])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    private func file(_ rel: String?, _ root: String?) -> URL? {
        guard let rel = rel, !rel.isEmpty, !rel.split(separator: "/").contains("..") else { return nil }
        let dir: FileManager.SearchPathDirectory = root == "caches" ? .cachesDirectory : .documentDirectory
        return FileManager.default.urls(for: dir, in: .userDomainMask)[0].appendingPathComponent(rel)
    }
}

/// A plain browser page with one extra button: «نزّل».
final class SiteBrowser: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var onPick: ((String, String, String) -> Void)?
    var onSound: (() -> Void)?
    var onClose: (() -> Void)?

    private let start: URL
    private let name: String
    private let match: [NSRegularExpression]
    private let choices: [(String, String)]
    private var web: WKWebView!
    private var watching: [NSKeyValueObservation] = []

    private let place = UILabel()
    private let line = UILabel()
    private let get = UIButton(type: .system)
    private let back = UIButton(type: .system)
    private let forward = UIButton(type: .system)
    private let bar = UIProgressView(progressViewStyle: .bar)
    private let gold = UIColor(red: 0.96, green: 0.76, blue: 0.36, alpha: 1)
    private let ink = UIColor(red: 12 / 255, green: 10 / 255, blue: 16 / 255, alpha: 1)

    init(url: URL, title: String, match: [NSRegularExpression], choices: [(String, String)]) {
        start = url
        name = title
        self.match = match
        self.choices = choices
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = ink
        view.semanticContentAttribute = .forceRightToLeft

        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.applicationNameForUserAgent = "Version/18.0 Mobile/15E148 Safari/604.1"
        // tells the app when the page starts to make sound, so the song in دندنة stops
        c.userContentController.addUserScript(WKUserScript(source: "document.addEventListener('play', function (e) { if (!e.target.muted) webkit.messageHandlers.dandana.postMessage('play'); }, true); document.addEventListener('volumechange', function (e) { if (!e.target.muted && !e.target.paused) webkit.messageHandlers.dandana.postMessage('play'); }, true);", injectionTime: .atDocumentStart, forMainFrameOnly: false))
        c.userContentController.add(Weak(self), name: "dandana")
        web = WKWebView(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.backgroundColor = ink
        web.isOpaque = false

        let done = UIButton(type: .system)
        done.setTitle("رجوع لدندنة", for: .normal)
        done.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold)
        done.tintColor = gold
        done.accessibilityIdentifier = "dandana.done"
        done.addAction(UIAction { [weak self] _ in self?.finish() }, for: .touchUpInside)

        place.text = name
        place.textColor = .white
        place.font = .systemFont(ofSize: 15, weight: .semibold)
        place.textAlignment = .center

        let again = UIButton(type: .system)
        again.setImage(UIImage(systemName: "arrow.clockwise"), for: .normal)
        again.accessibilityLabel = "حدّث الصفحة"
        again.tintColor = .white
        again.addAction(UIAction { [weak self] _ in self?.web.reload() }, for: .touchUpInside)

        // right to left: "back" points right
        back.setImage(UIImage(systemName: "chevron.right"), for: .normal)
        back.accessibilityLabel = "الصفحة السابقة"
        forward.setImage(UIImage(systemName: "chevron.left"), for: .normal)
        forward.accessibilityLabel = "الصفحة التالية"
        for b in [back, forward] { b.tintColor = .white; b.isEnabled = false }
        back.addAction(UIAction { [weak self] _ in self?.web.goBack() }, for: .touchUpInside)
        forward.addAction(UIAction { [weak self] _ in self?.web.goForward() }, for: .touchUpInside)

        var look = UIButton.Configuration.filled()
        look.cornerStyle = .capsule
        look.image = UIImage(systemName: "arrow.down.circle.fill")
        look.imagePadding = 8
        look.baseBackgroundColor = gold
        look.baseForegroundColor = ink
        look.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 18, bottom: 12, trailing: 18)
        get.configuration = look
        get.accessibilityIdentifier = "dandana.get"
        get.addAction(UIAction { [weak self] _ in self?.ask() }, for: .touchUpInside)

        line.textColor = UIColor.white.withAlphaComponent(0.85)
        line.font = .systemFont(ofSize: 13, weight: .medium)
        line.textAlignment = .center
        line.numberOfLines = 2
        line.isHidden = true
        bar.progressTintColor = gold
        bar.trackTintColor = .clear

        let top = UIStackView(arrangedSubviews: [done, place, again])
        top.spacing = 12
        top.alignment = .center
        let buttons = UIStackView(arrangedSubviews: [back, forward, get])
        buttons.spacing = 14
        buttons.alignment = .center
        let bottom = UIStackView(arrangedSubviews: [line, buttons])
        bottom.axis = .vertical
        bottom.spacing = 8
        for s in [top, buttons, bottom] { s.semanticContentAttribute = .forceRightToLeft }

        let safe = view.safeAreaLayoutGuide
        for v in [top, bar, web!, bottom] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        for b in [done, again, back, forward] {
            b.setContentHuggingPriority(.required, for: .horizontal)
            b.setContentCompressionResistancePriority(.required, for: .horizontal)
            b.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        }
        for b in [again, back, forward] { b.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true }
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: safe.topAnchor),
            top.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 14),
            top.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -14),
            top.heightAnchor.constraint(equalToConstant: 48),
            bar.topAnchor.constraint(equalTo: top.bottomAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.heightAnchor.constraint(equalToConstant: 2),
            web.topAnchor.constraint(equalTo: bar.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottom.topAnchor.constraint(equalTo: web.bottomAnchor, constant: 8),
            bottom.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 14),
            bottom.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -14),
            bottom.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -6)
        ])

        watching = [
            web.observe(\.url) { [weak self] _, _ in DispatchQueue.main.async { self?.refresh() } },
            web.observe(\.canGoBack) { [weak self] _, _ in DispatchQueue.main.async { self?.refresh() } },
            web.observe(\.canGoForward) { [weak self] _, _ in DispatchQueue.main.async { self?.refresh() } },
            web.observe(\.estimatedProgress) { [weak self] w, _ in
                let p = w.estimatedProgress
                DispatchQueue.main.async { self?.bar.progress = Float(p); self?.bar.isHidden = p >= 1 }
            }
        ]
        refresh()
        web.load(URLRequest(url: start))
    }

    func load(_ url: URL) { web.load(URLRequest(url: url)) }

    func status(_ text: String) {
        line.text = text
        line.isHidden = text.isEmpty
    }

    /// One song or clip on screen?
    private var onSong: Bool {
        guard let u = web.url?.absoluteString else { return false }
        return match.contains { $0.firstMatch(in: u, range: NSRange(u.startIndex..., in: u)) != nil }
    }

    private func refresh() {
        back.isEnabled = web.canGoBack
        forward.isEnabled = web.canGoForward
        let on = onSong
        get.isEnabled = on
        get.configuration?.title = on ? "نزّل" : "افتح أغنية باش تنزّلها"
    }

    private func ask() {
        guard onSong, let url = web.url?.absoluteString else { return }
        let title = web.title ?? ""
        if choices.count == 1 { onPick?(url, title, choices[0].0); return }
        let menu = UIAlertController(title: "كيف تبيها؟", message: nil, preferredStyle: .actionSheet)
        for (id, label) in choices {
            menu.addAction(UIAlertAction(title: label, style: .default) { [weak self] _ in self?.onPick?(url, title, id) })
        }
        menu.addAction(UIAlertAction(title: "إلغاء", style: .cancel))
        menu.popoverPresentationController?.sourceView = get
        present(menu, animated: true)
    }

    func finish() {
        web.stopLoading()
        web.pauseAllMediaPlayback(completionHandler: nil)
        presentingViewController?.dismiss(animated: true) { [onClose] in onClose?() }
    }

    // MARK: - staying inside the app

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        // links that would leave for another app (youtube://, the App Store…) are ignored
        let scheme = action.request.url?.scheme?.lowercased() ?? ""
        guard ["http", "https", "about", "blob", "data"].contains(scheme) else { return .cancel }
        // allow + 2: also don't hand an ordinary link over to the site's own app
        return WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url, action.targetFrame == nil { webView.load(URLRequest(url: u)) }
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { status("الصفحة ما فتحتش. شوف الإنترنت وجرّب زر التحديث.") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) { onSound?() }

    /// The web view keeps its message handler for ever; this one lets the page go.
    private final class Weak: NSObject, WKScriptMessageHandler {
        weak var to: SiteBrowser?
        init(_ to: SiteBrowser) { self.to = to }
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) { to?.userContentController(c, didReceive: message) }
    }
}
