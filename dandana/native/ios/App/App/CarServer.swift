import Foundation
import Network

/// Hands the current song to the widget at 127.0.0.1 (only this phone can reach it).
final class CarServer {
    static let shared = CarServer()

    private let q = DispatchQueue(label: "ly.dandana.car")
    private var listener: NWListener?
    private var port: NWEndpoint.Port?
    private var body = Data("{}".utf8)
    private var waiting: [() -> Void] = []
    /// The widget came and asked (called on the main queue).
    var onAsk: (() -> Void)?

    /// `done` runs once the widget can read `data` (or no port was free).
    func publish(_ data: Data, done: @escaping () -> Void) {
        q.async {
            self.body = data
            guard self.listener != nil else {
                self.waiting.append(done)
                return self.open(0)
            }
            guard let p = self.port else { return self.waiting.append(done) } // still opening
            // iOS closes sockets while the app sleeps, not always telling us
            self.answers(p) { ok in
                if ok { return done() }
                self.waiting.append(done)
                if self.port != nil { self.close() }
                if self.listener == nil { self.open(0) }
            }
        }
    }

    private func settle() {
        let w = waiting
        waiting = []
        w.forEach { $0() }
    }

    private func close() {
        listener?.stateUpdateHandler = nil
        listener?.cancel()
        listener = nil
        port = nil
    }

    private func open(_ i: Int) {
        guard i < CarLink.ports.count, let p = NWEndpoint.Port(rawValue: CarLink.ports[i]) else { return settle() }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: p)
        guard let l = try? NWListener(using: params) else { return open(i + 1) }
        l.newConnectionHandler = { [weak self] c in self?.serve(c) }
        l.stateUpdateHandler = { [weak self] s in
            guard let self = self else { return }
            switch s {
            case .ready:
                self.port = p
                self.settle()
            case .failed, .waiting:
                let opening = self.port == nil
                self.close()
                if opening { self.open(i + 1) }
            default:
                break
            }
        }
        listener = l
        l.start(queue: q)
    }

    private func answers(_ p: NWEndpoint.Port, _ done: @escaping (Bool) -> Void) {
        let c = NWConnection(host: "127.0.0.1", port: p, using: .tcp)
        var settled = false
        let finish = { (ok: Bool) in
            if settled { return }
            settled = true
            c.cancel()
            done(ok)
        }
        c.stateUpdateHandler = { s in
            switch s {
            case .ready: finish(true)
            case .failed, .waiting: finish(false)
            default: break
            }
        }
        c.start(queue: q)
        q.asyncAfter(deadline: .now() + 1) { finish(false) }
    }

    private func serve(_ c: NWConnection) {
        c.start(queue: q)
        c.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] d, _, _, _ in
            guard let self = self, let d = d, !d.isEmpty else { return c.cancel() }
            DispatchQueue.main.async { self.onAsk?() }
            var out = Data("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: \(self.body.count)\r\n\r\n".utf8)
            out.append(self.body)
            c.send(content: out, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in c.cancel() })
        }
    }
}
