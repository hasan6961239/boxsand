import Foundation
import UIKit
import UniformTypeIdentifiers
import Capacitor

/// Files and network for دندنة's iPhone app.
///
/// Songs live as real files in the app's Documents folder, which the Files
/// app shows under "On My iPhone › دندنة". Downloads go straight from the
/// network to a file (no browser limits, nothing passes through the web view),
/// and `request` makes API calls without the browser's cross-site rules.
@objc(DandanaFilesPlugin)
public class DandanaFilesPlugin: CAPPlugin, CAPBridgedPlugin, URLSessionDownloadDelegate, UIDocumentPickerDelegate {
    public let identifier = "DandanaFilesPlugin"
    public let jsName = "DandanaFiles"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "move", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "mkdir", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "download", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openBackup", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forgetBackup", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "backupSync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "closeFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeOpenUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "nativeLog", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setIcon", returnType: CAPPluginReturnPromise)
    ]

    private let fm = FileManager.default
    private let io = DispatchQueue(label: "dandana.files", qos: .userInitiated)
    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 45      // no data for 45 s = stalled
        c.timeoutIntervalForResource = 60 * 60
        c.httpMaximumConnectionsPerHost = 4
        return URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }()
    private var jobs: [Int: Job] = [:]
    private var stopped: Set<String> = []
    private let lock = NSLock()
    private let downloadTime = BackgroundTime()

    // folders the user picked, outside the app (see "folders outside the app")
    private var folders: [String: URL] = [:]
    private var pickCall: CAPPluginCall?
    private let copies = DispatchQueue(label: "dandana.copies", qos: .utility)

    final class Job {
        let id: String
        let call: CAPPluginCall
        let dest: URL
        var lastReport = Date.distantPast
        // in pieces: the request to repeat, what is already here and where
        var piece: Int64 = 0
        var request: URLRequest?
        var got: Int64 = 0
        var total: Int64 = 0
        var sofar: URL?
        init(id: String, call: CAPPluginCall, dest: URL) { self.id = id; self.call = call; self.dest = dest }
    }

    /// Extra time from iOS to finish something after the user leaves the app. Main thread only.
    final class BackgroundTime {
        private var id = UIBackgroundTaskIdentifier.invalid
        func begin() {
            guard id == .invalid else { return }
            id = UIApplication.shared.beginBackgroundTask { [weak self] in self?.end() }
        }
        func end() {
            guard id != .invalid else { return }
            UIApplication.shared.endBackgroundTask(id)
            id = .invalid
        }
    }

    private var handledUrl: URL?
    private var launchTaken = false

    override public func load() {
        clearUnfinished()
        // dandana://add?url=… (from a Shortcut on YouTube's share button)
        NotificationCenter.default.addObserver(forName: .capacitorOpenURL, object: nil, queue: .main) { [weak self] n in
            guard let self = self, let d = n.object as? [String: Any], let url = d["url"] as? URL else { return }
            self.handledUrl = url
            self.notifyListeners("openUrl", data: ["url": url.absoluteString], retainUntilConsumed: true)
        }
    }

    /// Halves of downloads that were cut off when the app was closed last time.
    private func clearUnfinished() {
        let dir = root(nil).appendingPathComponent(Self.songsName, isDirectory: true)
        let names = (try? fm.contentsOfDirectory(atPath: dir.path)) ?? []
        for n in names where n.hasPrefix(".part-") || n.hasPrefix(".incoming-") {
            try? fm.removeItem(at: dir.appendingPathComponent(n))
        }
    }

    /// The link the app was launched with, if the web app missed the event.
    @objc func takeOpenUrl(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var u = self.launchTaken ? nil : ApplicationDelegateProxy.shared.lastURL
            // the build machine starts the self-test this way (a link would ask "Open in …?")
            if u == nil && !self.launchTaken && ProcessInfo.processInfo.arguments.contains("-dandanaSelftest") {
                u = URL(string: "dandana://selftest")
            }
            if u == nil && !self.launchTaken && ProcessInfo.processInfo.arguments.contains("-dandanaWidgetDemo") {
                u = URL(string: "dandana://widgetdemo")
            }
            if u == nil && !self.launchTaken && ProcessInfo.processInfo.arguments.contains("-dandanaBrowserDemo") {
                u = URL(string: "dandana://browserdemo")
            }
            self.launchTaken = true
            call.resolve(["url": u?.absoluteString ?? NSNull()])
        }
    }

    // MARK: - the app's icon

    /// {name: "" for the first icon, else the id; names: every id inside the app}
    @objc func getIcon(_ call: CAPPluginCall) {
        let icons = (Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any])?["CFBundleAlternateIcons"] as? [String: Any] ?? [:]
        let ids = icons.keys.filter { $0.hasPrefix("Icon-") }.map { String($0.dropFirst(5)) }.sorted()
        DispatchQueue.main.async {
            let now = UIApplication.shared.alternateIconName ?? ""
            call.resolve(["name": now.hasPrefix("Icon-") ? String(now.dropFirst(5)) : "", "names": UIApplication.shared.supportsAlternateIcons ? ids : []])
        }
    }

    /// name: an id from getIcon, or "" for the first icon.
    @objc func setIcon(_ call: CAPPluginCall) {
        let id = call.getString("name") ?? ""
        DispatchQueue.main.async {
            guard UIApplication.shared.supportsAlternateIcons else { return call.reject("unsupported") }
            UIApplication.shared.setAlternateIconName(id.isEmpty ? nil : "Icon-" + id) { error in
                if let e = error { call.reject(e.localizedDescription) } else { call.resolve() }
            }
        }
    }

    /// A line in the system log (the self-test's results, read by the build machine).
    @objc func nativeLog(_ call: CAPPluginCall) {
        NSLog("DANDANA %@", call.getString("message") ?? "")
        call.resolve()
    }

    private func fileSize(_ u: URL) -> Int64 {
        ((try? fm.attributesOfItem(atPath: u.path))?[.size] as? NSNumber)?.int64Value ?? 0
    }

    // MARK: - paths

    private func root(_ name: String?) -> URL {
        switch name {
        case "caches": return fm.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        case "library": return fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        default: return fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
        }
    }

    private func resolve(_ call: CAPPluginCall, _ key: String = "path") -> URL? {
        guard let rel = call.getString(key) else { return nil }
        return resolve(rel, root: call.getString("root"))
    }

    private func resolve(_ rel: String, root r: String?) -> URL? {
        let parts = rel.split(separator: "/").map(String.init)
        if parts.contains("..") { return nil }
        var u = root(r)
        for p in parts where !p.isEmpty { u.appendPathComponent(p) }
        return u
    }

    private func ensureParent(_ u: URL) throws {
        try fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
    }

    /// "a.mp3" → "a (2).mp3" when taken.
    private func unique(_ u: URL) -> URL {
        if !fm.fileExists(atPath: u.path) { return u }
        let ext = u.pathExtension
        let base = u.deletingPathExtension().lastPathComponent
        let dir = u.deletingLastPathComponent()
        for i in 2...9999 {
            let name = ext.isEmpty ? "\(base) (\(i))" : "\(base) (\(i)).\(ext)"
            let c = dir.appendingPathComponent(name)
            if !fm.fileExists(atPath: c.path) { return c }
        }
        return dir.appendingPathComponent(UUID().uuidString + (ext.isEmpty ? "" : "." + ext))
    }

    /// The path under a root, as the web app spells it. iOS can hand back a
    /// folder name in another Unicode form (الأغاني) or through /private, so
    /// both sides are compared in one form (NFC) with links resolved.
    private func relative(_ u: URL, root r: String?) -> String {
        let nfc = { (s: String) in s.precomposedStringWithCanonicalMapping }
        for base in [root(r).standardizedFileURL.path, root(r).resolvingSymlinksInPath().path] {
            for p in [u.standardizedFileURL.path, u.resolvingSymlinksInPath().path] {
                let b = nfc(base), q = nfc(p)
                if q.hasPrefix(b + "/") { return String(q.dropFirst(b.count + 1)) }
            }
        }
        return nfc(u.path)
    }

    // MARK: - JS API

    @objc func info(_ call: CAPPluginCall) {
        var free: Int64 = 0
        if let v = try? root(nil).resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage {
            free = v
        }
        call.resolve([
            "documents": root(nil).path,
            "caches": root("caches").path,
            "library": root("library").path,
            "free": free,
            "backup": UserDefaults.standard.string(forKey: Self.backupNameKey) ?? NSNull()
        ])
    }

    /// Append (or start) a file from base64 chunks sent by the web app.
    @objc func write(_ call: CAPPluginCall) {
        guard let u = resolve(call), let b64 = call.getString("data") else { return call.reject("bad path") }
        let append = call.getBool("append", false)
        io.async {
            guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) else { return call.reject("bad data") }
            do {
                try self.ensureParent(u)
                if append, self.fm.fileExists(atPath: u.path) {
                    let h = try FileHandle(forWritingTo: u)
                    defer { try? h.close() }
                    try h.seekToEnd()
                    try h.write(contentsOf: data)
                } else {
                    try data.write(to: u, options: .atomic)
                }
                call.resolve(["size": self.fileSize(u), "path": u.path])
            } catch {
                call.reject("write failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        let paths = call.getArray("paths") as? [String] ?? [call.getString("path")].compactMap { $0 }
        let r = call.getString("root")
        io.async {
            var removed = 0
            for p in paths {
                if let u = self.resolve(p, root: r), (try? self.fm.removeItem(at: u)) != nil { removed += 1 }
            }
            call.resolve(["removed": removed])
        }
    }

    /// Move/rename (or copy); returns the final relative path (made unique when taken).
    @objc func move(_ call: CAPPluginCall) {
        guard let from = resolve(call, "from"), let toRel = call.getString("to") else { return call.reject("bad path") }
        let toRoot = call.getString("toRoot") ?? call.getString("root")
        guard var to = resolve(toRel, root: toRoot) else { return call.reject("bad path") }
        let copy = call.getBool("copy", false)
        io.async {
            do {
                if from.standardizedFileURL.path == to.standardizedFileURL.path {
                    return call.resolve(["path": self.relative(to, root: toRoot), "absolute": to.path])
                }
                try self.ensureParent(to)
                to = self.unique(to)
                if copy { try self.fm.copyItem(at: from, to: to) } else { try self.fm.moveItem(at: from, to: to) }
                call.resolve(["path": self.relative(to, root: toRoot), "absolute": to.path, "size": self.fileSize(to)])
            } catch {
                call.reject("move failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func stat(_ call: CAPPluginCall) {
        guard let u = resolve(call) else { return call.reject("bad path") }
        var isDir: ObjCBool = false
        let exists = fm.fileExists(atPath: u.path, isDirectory: &isDir)
        let attrs = exists ? (try? fm.attributesOfItem(atPath: u.path)) : nil
        call.resolve([
            "exists": exists,
            "dir": isDir.boolValue,
            "size": (attrs?[.size] as? NSNumber)?.int64Value ?? 0,
            "mtime": ((attrs?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0) * 1000,
            "absolute": u.path
        ])
    }

    @objc func list(_ call: CAPPluginCall) {
        let r = call.getString("root")
        guard let u = resolve(call.getString("path") ?? "", root: r) else { return call.reject("bad path") }
        let deep = call.getBool("recursive", false)
        io.async {
            var out: [[String: Any]] = []
            let keys: [URLResourceKey] = [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey]
            let add: (URL) -> Void = { f in
                let v = try? f.resourceValues(forKeys: Set(keys))
                out.append([
                    "name": f.lastPathComponent.precomposedStringWithCanonicalMapping,
                    "path": self.relative(f, root: r),
                    "dir": v?.isDirectory ?? false,
                    "size": v?.fileSize ?? 0,
                    "mtime": (v?.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000
                ])
            }
            if deep {
                if let e = self.fm.enumerator(at: u, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]) {
                    for case let f as URL in e { add(f) }
                }
            } else if let items = try? self.fm.contentsOfDirectory(at: u, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]) {
                items.forEach(add)
            }
            call.resolve(["entries": out])
        }
    }

    @objc func mkdir(_ call: CAPPluginCall) {
        guard let u = resolve(call) else { return call.reject("bad path") }
        do {
            try fm.createDirectory(at: u, withIntermediateDirectories: true)
            call.resolve()
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    /// Download a URL straight into a file. Progress arrives as "progress" events.
    @objc func download(_ call: CAPPluginCall) {
        guard let urlStr = call.getString("url"), let url = URL(string: urlStr),
              let dest = resolve(call) else { return call.reject("bad url or path") }
        let id = call.getString("id") ?? UUID().uuidString
        var req = URLRequest(url: url)
        req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", forHTTPHeaderField: "User-Agent")
        if let headers = call.getObject("headers") {
            for (k, v) in headers { if let s = v as? String { req.setValue(s, forHTTPHeaderField: k) } }
        }
        let j = Job(id: id, call: call, dest: dest)
        j.piece = Int64(call.getInt("piece") ?? 0)
        j.request = req
        begin(j)
        updateBackgroundTask()
    }

    /// Start a download, or its next piece.
    private func begin(_ j: Job) {
        guard var req = j.request else { return }
        if j.piece > 0 { req.setValue("bytes=\(j.got)-\(j.got + j.piece - 1)", forHTTPHeaderField: "Range") }
        let task = session.downloadTask(with: req)
        lock.lock()
        let stop = stopped.remove(j.id) != nil
        if !stop { jobs[task.taskIdentifier] = j }
        lock.unlock()
        if stop {
            if let f = j.sofar { try? fm.removeItem(at: f) }
            return j.call.reject("cancelled", "abort")
        }
        task.resume()
    }

    /// One piece arrived. True when more are on the way (or the download is over with an error).
    private func addPiece(_ j: Job, _ file: URL, _ http: HTTPURLResponse?) throws -> Bool {
        guard j.piece > 0, http?.statusCode == 206 else { return false } // the whole file came at once
        if let r = http?.value(forHTTPHeaderField: "Content-Range"), let t = r.split(separator: "/").last, let n = Int64(t) { j.total = n }
        let size = fileSize(file)
        if j.got == 0 && size >= j.total { return false }
        if let f = j.sofar {
            let h = try FileHandle(forWritingTo: f)
            defer { try? h.close() }
            try h.seekToEnd()
            try h.write(contentsOf: Data(contentsOf: file))
        } else {
            let f = fm.temporaryDirectory.appendingPathComponent("pieces-" + UUID().uuidString)
            try fm.moveItem(at: file, to: f)
            j.sofar = f
        }
        j.got += size
        if size == 0 || j.got >= j.total { return false }
        begin(j)
        return true
    }

    /// Ask iOS for time to finish downloads when the user leaves the app.
    private func updateBackgroundTask() {
        DispatchQueue.main.async {
            self.lock.lock(); let busy = !self.jobs.isEmpty; self.lock.unlock()
            if busy { return self.downloadTime.begin() }
            // the web app may start the next step (or the next song) right away
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
                self.lock.lock(); let still = !self.jobs.isEmpty; self.lock.unlock()
                if !still { self.downloadTime.end() }
            }
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        let id = call.getString("id")
        lock.lock()
        let ids = jobs.filter { $0.value.id == id }.map { $0.key }
        if ids.isEmpty, let id = id { stopped.insert(id) } // between two pieces
        lock.unlock()
        session.getAllTasks { tasks in
            tasks.filter { ids.contains($0.taskIdentifier) }.forEach { $0.cancel() }
            call.resolve(["cancelled": ids.count])
        }
    }

    /// Plain HTTP call (JSON APIs) without the web view's cross-site restrictions.
    @objc func request(_ call: CAPPluginCall) {
        guard let urlStr = call.getString("url"), let url = URL(string: urlStr) else { return call.reject("bad url") }
        var req = URLRequest(url: url)
        req.httpMethod = call.getString("method", "GET")
        req.timeoutInterval = call.getDouble("timeout", 30000) / 1000
        if let headers = call.getObject("headers") {
            for (k, v) in headers { if let s = v as? String { req.setValue(s, forHTTPHeaderField: k) } }
        }
        if let body = call.getString("body") { req.httpBody = body.data(using: .utf8) }
        URLSession.shared.dataTask(with: req) { data, resp, err in
            if let err = err { return call.reject(err.localizedDescription, "network") }
            let http = resp as? HTTPURLResponse
            var headers: [String: String] = [:]
            for (k, v) in http?.allHeaderFields ?? [:] { headers[String(describing: k).lowercased()] = String(describing: v) }
            let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            call.resolve(["status": http?.statusCode ?? 0, "headers": headers, "body": text, "url": http?.url?.absoluteString ?? urlStr])
        }.resume()
    }

    /// iOS share sheet for a file (save to Files, send on WhatsApp, AirDrop…).
    @objc func share(_ call: CAPPluginCall) {
        guard let u = resolve(call) else { return call.reject("bad path") }
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else { return call.reject("no view") }
            let a = UIActivityViewController(activityItems: [u], applicationActivities: nil)
            if let pop = a.popoverPresentationController {
                pop.sourceView = vc.view
                pop.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.maxY - 40, width: 1, height: 1)
            }
            a.completionWithItemsHandler = { _, done, _, _ in call.resolve(["shared": done]) }
            vc.present(a, animated: true)
        }
    }

    // MARK: - folders outside the app
    //
    // The app's own folder goes away when the app is deleted. The user can pick
    // a folder of their own (iCloud Drive, On My iPhone…): the app keeps
    // permission to it (a bookmark) and copies every song and the library's
    // list there, so everything can come back after a reinstall. Nothing is
    // ever deleted from it. The same picker imports a whole folder of songs.

    private static let backupKey = "dandana.backupFolder"
    private static let backupNameKey = "dandana.backupName"
    private static let folderName = "دندنة"
    private static let songsName = "الأغاني"
    private static let listName = "dandana-library.json"
    private static let mediaTypes: Set<String> = ["mp3", "m4a", "aac", "wav", "flac", "aif", "aiff", "caf", "ogg", "opus", "oga", "alac", "mp4", "m4v", "mov", "webm", "3gp"]

    /// remember: keep it as the backup folder. root + path: a folder inside the app (self-test), no picker.
    @objc func pickFolder(_ call: CAPPluginCall) {
        if call.getString("path") != nil {
            guard let u = resolve(call) else { return call.reject("bad path") }
            copies.async {
                try? self.fm.createDirectory(at: u, withIntermediateDirectories: true)
                self.open(u, call: call, remember: false)
            }
            return
        }
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else { return call.reject("no view") }
            self.pickCall?.reject("cancelled", "abort")
            self.pickCall = call
            let p = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
            p.delegate = self
            p.allowsMultipleSelection = false
            vc.present(p, animated: true)
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pickCall?.reject("cancelled", "abort")
        pickCall = nil
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pickCall else { return }
        pickCall = nil
        guard let u = urls.first else { return call.reject("cancelled", "abort") }
        let remember = call.getBool("remember", false)
        copies.async { self.open(u, call: call, remember: remember) }
    }

    /// Open the backup folder picked earlier.
    @objc func openBackup(_ call: CAPPluginCall) {
        copies.async {
            guard let u = self.backupFolder() else { return call.reject("no backup folder", "none") }
            self.open(u, call: call, remember: false)
        }
    }

    @objc func forgetBackup(_ call: CAPPluginCall) {
        UserDefaults.standard.removeObject(forKey: Self.backupKey)
        UserDefaults.standard.removeObject(forKey: Self.backupNameKey)
        call.resolve()
    }

    @objc func closeFolder(_ call: CAPPluginCall) {
        let token = call.getString("token") ?? ""
        copies.async {
            self.folders.removeValue(forKey: token)?.stopAccessingSecurityScopedResource()
            call.resolve()
        }
    }

    private func backupFolder() -> URL? {
        guard let data = UserDefaults.standard.data(forKey: Self.backupKey) else { return nil }
        var stale = false
        guard let u = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if stale {
            let ok = u.startAccessingSecurityScopedResource()
            if let d = try? u.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) { UserDefaults.standard.set(d, forKey: Self.backupKey) }
            if ok { u.stopAccessingSecurityScopedResource() }
        }
        return u
    }

    private func isInsideApp(_ u: URL) -> Bool {
        let p = u.resolvingSymlinksInPath().path, d = root(nil).resolvingSymlinksInPath().path
        return p == d || p.hasPrefix(d + "/")
    }

    /// Where the backup lives in a picked folder: the folder itself when it is called دندنة, else دندنة inside it.
    private func backupBase(_ u: URL) -> URL {
        let name = u.lastPathComponent.precomposedStringWithCanonicalMapping
        return name == Self.folderName ? u : u.appendingPathComponent(Self.folderName, isDirectory: true)
    }

    /// Runs on `copies`. Answers {token, name, files:[{path,name,size}], library}.
    private func open(_ u: URL, call: CAPPluginCall, remember: Bool) {
        if remember, isInsideApp(u) { return call.reject("inside the app", "inside") }
        _ = u.startAccessingSecurityScopedResource()
        if remember {
            do {
                try fm.createDirectory(at: backupBase(u).appendingPathComponent(Self.songsName, isDirectory: true), withIntermediateDirectories: true)
                let d = try u.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
                UserDefaults.standard.set(d, forKey: Self.backupKey)
                UserDefaults.standard.set(u.lastPathComponent.precomposedStringWithCanonicalMapping, forKey: Self.backupNameKey)
            } catch {
                u.stopAccessingSecurityScopedResource()
                return call.reject("folder not writable: \(error.localizedDescription)", "readonly")
            }
        }
        let token = UUID().uuidString
        folders[token] = u
        var files: [[String: Any]] = []
        let keys: [URLResourceKey] = [.isDirectoryKey, .fileSizeKey]
        let base = u.standardizedFileURL.path
        if let e = fm.enumerator(at: u, includingPropertiesForKeys: keys) {
            for case let f as URL in e {
                let v = try? f.resourceValues(forKeys: Set(keys))
                if v?.isDirectory == true { continue }
                var name = f.lastPathComponent
                var size = v?.fileSize ?? 0
                // a song still in iCloud, not on the phone: ".song.mp3.icloud"
                if name.hasPrefix("."), name.hasSuffix(".icloud") {
                    name = String(name.dropFirst().dropLast(".icloud".count))
                    size = 0
                } else if name.hasPrefix(".") { continue }
                guard Self.mediaTypes.contains((name as NSString).pathExtension.lowercased()) else { continue }
                let dir = f.deletingLastPathComponent().standardizedFileURL.path
                let rel = dir == base ? name : String(dir.dropFirst(base.count + 1)) + "/" + name
                files.append(["path": rel, "name": name.precomposedStringWithCanonicalMapping, "size": size])
            }
        }
        var library: String?
        for d in [backupBase(u), u] where library == nil {
            library = readCoordinated(d.appendingPathComponent(Self.listName)).flatMap { String(data: $0, encoding: .utf8) }
        }
        call.resolve([
            "token": token,
            "name": u.lastPathComponent.precomposedStringWithCanonicalMapping,
            "base": backupBase(u) == u ? "" : Self.folderName + "/",
            "files": files,
            "library": library ?? NSNull()
        ])
    }

    /// Reads through the file coordinator, which fetches the file from iCloud when it isn't on the phone.
    private func readCoordinated(_ u: URL) -> Data? {
        var out: Data?
        var err: NSError?
        NSFileCoordinator().coordinate(readingItemAt: u, options: [], error: &err) { out = try? Data(contentsOf: $0) }
        return out
    }

    /// Copy one file from an opened folder into the app. {token, path, to} → {path, size}
    @objc func copyIn(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), let rel = call.getString("path"), let toRel = call.getString("to"),
              !rel.split(separator: "/").contains(".."), let to = resolve(toRel, root: call.getString("root")) else { return call.reject("bad path") }
        copies.async {
            guard let base = self.folders[token] else { return call.reject("folder closed") }
            let from = base.appendingPathComponent(rel)
            var err: NSError?
            var failure: Error?
            var dest = to
            NSFileCoordinator().coordinate(readingItemAt: from, options: [], error: &err) { src in
                do {
                    try self.ensureParent(to)
                    dest = self.unique(to)
                    try self.fm.copyItem(at: src, to: dest)
                } catch { failure = error }
            }
            if let e = failure ?? err { return call.reject("copy failed: \(e.localizedDescription)") }
            call.resolve(["path": self.relative(dest, root: call.getString("root")), "size": self.fileSize(dest)])
        }
    }

    /// A song's path in the backup: as under الأغاني, so equal names in different folders stay apart.
    private static func nameInBackup(_ rel: String) -> String {
        let p = rel.precomposedStringWithCanonicalMapping
        let songs = songsName.precomposedStringWithCanonicalMapping + "/"
        return p.hasPrefix(songs) ? String(p.dropFirst(songs.count)) : p
    }

    /// Copy songs the backup doesn't have yet, and the library's list.
    /// {files:[path under the app's folder], covers:[cover id], library, token?} → {copied, failed, total}
    @objc func backupSync(_ call: CAPPluginCall) {
        let files = call.getArray("files") as? [String] ?? []
        let covers = call.getArray("covers") as? [String] ?? []
        let library = call.getString("library")
        let token = call.getString("token")
        copies.async {
            let opened = token.flatMap { self.folders[$0] }
            guard let u = opened ?? self.backupFolder() else { return call.reject("no backup folder", "none") }
            let scoped = opened == nil && u.startAccessingSecurityScopedResource()
            defer { if scoped { u.stopAccessingSecurityScopedResource() } }
            let time = BackgroundTime()
            DispatchQueue.main.async { time.begin() }
            defer { DispatchQueue.main.async { time.end() } }
            let base = self.backupBase(u)
            let songs = base.appendingPathComponent(Self.songsName, isDirectory: true)
            do { try self.fm.createDirectory(at: songs, withIntermediateDirectories: true) } catch {
                return call.reject("folder not available: \(error.localizedDescription)", "gone")
            }
            // what is there already, also songs iCloud moved off the phone (".name.icloud")
            var have: [String: Int64] = [:] // path in the backup → size (-1: not known)
            if let e = self.fm.enumerator(atPath: songs.path) {
                for case let p as String in e {
                    var parts = p.split(separator: "/").map(String.init)
                    guard var name = parts.popLast() else { continue }
                    var size = (e.fileAttributes?[.size] as? NSNumber)?.int64Value ?? -1
                    if name.hasPrefix("."), name.hasSuffix(".icloud") {
                        name = String(name.dropFirst().dropLast(".icloud".count))
                        size = -1
                    }
                    parts.append(name)
                    have[parts.joined(separator: "/").precomposedStringWithCanonicalMapping] = size
                }
            }
            var copied = 0, failed = 0
            var lastError = ""
            for (i, rel) in files.enumerated() {
                guard let from = self.resolve(rel, root: nil), self.fm.fileExists(atPath: from.path) else { continue }
                let name = Self.nameInBackup(rel)
                let size = self.fileSize(from)
                let to = songs.appendingPathComponent(name)
                if let there = have[name] {
                    if there < 0 || there == size { continue }
                    // another song with this name (from an earlier install): keep both
                    try? self.fm.moveItem(at: to, to: self.unique(to))
                }
                let tmp = songs.appendingPathComponent(".part-" + UUID().uuidString)
                do {
                    try self.fm.copyItem(at: from, to: tmp)
                    try self.ensureParent(to)
                    try self.fm.moveItem(at: tmp, to: to)
                    have[name] = size
                    copied += 1
                } catch {
                    try? self.fm.removeItem(at: tmp)
                    failed += 1
                    lastError = error.localizedDescription
                    if (error as NSError).code == NSFileWriteOutOfSpaceError { break }
                }
                if copied % 5 == 0 { self.notifyListeners("backupProgress", data: ["done": i + 1, "total": files.count]) }
            }
            let art = base.appendingPathComponent("covers", isDirectory: true)
            if !covers.isEmpty { try? self.fm.createDirectory(at: art, withIntermediateDirectories: true) }
            for id in covers {
                guard let from = self.resolve("art/\(id).jpg", root: "library") else { continue }
                let to = art.appendingPathComponent(id + ".jpg")
                if !self.fm.fileExists(atPath: to.path), !self.fm.fileExists(atPath: art.appendingPathComponent(".\(id).jpg.icloud").path) {
                    try? self.fm.copyItem(at: from, to: to)
                }
            }
            if let text = library, let data = text.data(using: .utf8) {
                do { try data.write(to: base.appendingPathComponent(Self.listName), options: .atomic) } catch {
                    failed += 1
                    lastError = error.localizedDescription
                }
            }
            call.resolve(["copied": copied, "failed": failed, "total": files.count, "error": lastError])
        }
    }

    // MARK: - download delegate

    private func job(_ task: URLSessionTask) -> Job? {
        lock.lock(); defer { lock.unlock() }
        return jobs[task.taskIdentifier]
    }

    private func finish(_ task: URLSessionTask) -> Job? {
        lock.lock()
        let j = jobs.removeValue(forKey: task.taskIdentifier)
        lock.unlock()
        if j != nil { updateBackgroundTask() }
        return j
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let j = job(downloadTask), Date().timeIntervalSince(j.lastReport) > 0.4 else { return }
        j.lastReport = Date()
        var total = totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : 0
        if total == 0, let h = (downloadTask.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Estimated-Content-Length"), let v = Int64(h) {
            total = v
        }
        if j.total > 0 { total = j.total }
        else if j.piece > 0, let r = (downloadTask.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Range"), let t = r.split(separator: "/").last, let n = Int64(t) { total = n }
        notifyListeners("progress", data: ["id": j.id, "got": j.got + totalBytesWritten, "total": total])
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let j = finish(downloadTask) else { return }
        let http = downloadTask.response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        if status >= 400 {
            if let f = j.sofar { try? fm.removeItem(at: f) }
            j.call.reject("HTTP \(status)", "http")
            return
        }
        do { if try addPiece(j, location, http) { return updateBackgroundTask() } } catch {
            return j.call.reject("save failed: \(error.localizedDescription)")
        }
        let arrived = j.sofar ?? location
        let size = fileSize(arrived)
        if size < 2048 {
            j.call.reject("empty file", "fetch.empty")
            return
        }
        do {
            try ensureParent(j.dest)
            let dest = unique(j.dest)
            try fm.moveItem(at: arrived, to: dest)
            var filename = ""
            if let cd = http?.value(forHTTPHeaderField: "Content-Disposition") { filename = Self.filename(fromDisposition: cd) }
            j.call.resolve([
                "path": relative(dest, root: j.call.getString("root")),
                "absolute": dest.path,
                "size": size,
                "mime": http?.mimeType ?? "",
                "filename": filename,
                "status": status
            ])
        } catch {
            j.call.reject("save failed: \(error.localizedDescription)")
        }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error = error, let j = finish(task) else { return }
        if let f = j.sofar { try? fm.removeItem(at: f) }
        let ns = error as NSError
        if ns.code == NSURLErrorCancelled { j.call.reject("cancelled", "abort") }
        else if ns.code == NSURLErrorTimedOut { j.call.reject("stalled", "stall") }
        else { j.call.reject(error.localizedDescription, "network") }
    }

    static func filename(fromDisposition cd: String) -> String {
        // filename*=UTF-8''%D8%A3... first, then filename="..."
        for part in cd.components(separatedBy: ";") {
            let p = part.trimmingCharacters(in: .whitespaces)
            if p.lowercased().hasPrefix("filename*=") {
                var v = String(p.dropFirst("filename*=".count))
                if let r = v.range(of: "''") { v = String(v[r.upperBound...]) }
                return v.removingPercentEncoding ?? v
            }
        }
        for part in cd.components(separatedBy: ";") {
            let p = part.trimmingCharacters(in: .whitespaces)
            if p.lowercased().hasPrefix("filename=") {
                return String(p.dropFirst("filename=".count)).trimmingCharacters(in: CharacterSet(charactersIn: "\""))
            }
        }
        return ""
    }
}
