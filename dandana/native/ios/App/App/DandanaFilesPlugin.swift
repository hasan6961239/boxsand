import Foundation
import UIKit
import Capacitor

/// Files and network for دندنة's iPhone app.
///
/// Songs live as real files in the app's Documents folder, which the Files
/// app shows under "On My iPhone › دندنة". Downloads go straight from the
/// network to a file (no browser limits, nothing passes through the web view),
/// and `request` makes API calls without the browser's cross-site rules.
@objc(DandanaFilesPlugin)
public class DandanaFilesPlugin: CAPPlugin, CAPBridgedPlugin, URLSessionDownloadDelegate {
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
        CAPPluginMethod(name: "takeOpenUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "nativeLog", returnType: CAPPluginReturnPromise)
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
    private let lock = NSLock()

    final class Job {
        let id: String
        let call: CAPPluginCall
        let dest: URL
        var lastReport = Date.distantPast
        init(id: String, call: CAPPluginCall, dest: URL) { self.id = id; self.call = call; self.dest = dest }
    }

    private var handledUrl: URL?
    private var launchTaken = false

    override public func load() {
        // dandana://add?url=… (from a Shortcut on YouTube's share button)
        NotificationCenter.default.addObserver(forName: .capacitorOpenURL, object: nil, queue: .main) { [weak self] n in
            guard let self = self, let d = n.object as? [String: Any], let url = d["url"] as? URL else { return }
            self.handledUrl = url
            self.notifyListeners("openUrl", data: ["url": url.absoluteString], retainUntilConsumed: true)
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
            self.launchTaken = true
            call.resolve(["url": u?.absoluteString ?? NSNull()])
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
            "free": free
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
        let task = session.downloadTask(with: req)
        lock.lock(); jobs[task.taskIdentifier] = Job(id: id, call: call, dest: dest); lock.unlock()
        task.resume()
    }

    @objc func cancel(_ call: CAPPluginCall) {
        let id = call.getString("id")
        lock.lock()
        let ids = jobs.filter { $0.value.id == id }.map { $0.key }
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

    // MARK: - download delegate

    private func job(_ task: URLSessionTask) -> Job? {
        lock.lock(); defer { lock.unlock() }
        return jobs[task.taskIdentifier]
    }

    private func finish(_ task: URLSessionTask) -> Job? {
        lock.lock(); defer { lock.unlock() }
        return jobs.removeValue(forKey: task.taskIdentifier)
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let j = job(downloadTask), Date().timeIntervalSince(j.lastReport) > 0.4 else { return }
        j.lastReport = Date()
        var total = totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : 0
        if total == 0, let h = (downloadTask.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Estimated-Content-Length"), let v = Int64(h) {
            total = v
        }
        notifyListeners("progress", data: ["id": j.id, "got": totalBytesWritten, "total": total])
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let j = finish(downloadTask) else { return }
        let http = downloadTask.response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        if status >= 400 {
            j.call.reject("HTTP \(status)", "http")
            return
        }
        let size = fileSize(location)
        if size < 2048 {
            j.call.reject("empty file", "fetch.empty")
            return
        }
        do {
            try ensureParent(j.dest)
            let dest = unique(j.dest)
            try fm.moveItem(at: location, to: dest)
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
