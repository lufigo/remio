import Foundation
import os

extension APIClient {
    /// The upgrade request of `/notes/ws` with the bearer token: with an `Authorization` header the server needs no
    /// `Origin`. Same scheme rule as REST (D-022): `wss`, `ws` only where the server URL is plain HTTP (Debug localhost).
    func notesSocketRequest() -> URLRequest? {
        guard let t = tokens.load() else { return nil }
        var c = URLComponents(url: endpoint("notes/ws"), resolvingAgainstBaseURL: false)!
        c.scheme = c.scheme == "http" ? "ws" : "wss"
        var req = URLRequest(url: c.url!)
        req.setValue("Bearer \(t.access)", forHTTPHeaderField: "Authorization")
        return req
    }
}

/// Keeps one note connected to `/notes/ws` over `URLSessionWebSocketTask` and reconnects with a growing pause
/// (Android: `NoteSocket`). A 401 refreshes the token once, 403 and 404 end it: retrying cannot help.
/// Everything that reaches the session runs on the main actor, where the editor changes the document too.
public final class NoteSocket: NSObject, NoteChannel, @unchecked Sendable {
    private let api: APIClient
    private let urlSession: URLSession
    private let retry: Duration
    private let lock = NSLock()
    private var task: URLSessionWebSocketTask?
    private var loop: Task<Void, Never>?
    private static let log = Logger(subsystem: "cz.remio.app", category: "notes")

    public init(api: APIClient, urlSession: URLSession = .shared, retry: Duration = .seconds(1)) {
        self.api = api
        self.urlSession = urlSession
        self.retry = retry
    }

    public func send(_ data: Data) {
        lock.withLock { task }?.send(.data(data)) { _ in } // a failed send ends the receive loop as well
    }

    public func start(_ session: HocuspocusSession) {
        lock.withLock {
            guard loop == nil else { return }
            loop = Task { [weak self] in await self?.run(session) }
        }
    }

    public func stop() {
        let (l, t) = lock.withLock { (loop, task) }
        l?.cancel()
        t?.cancel(with: .goingAway, reason: nil)
    }

    private final class Opened: NSObject, URLSessionWebSocketDelegate, @unchecked Sendable {
        let session: HocuspocusSession
        init(_ session: HocuspocusSession) { self.session = session }
        func urlSession(_ s: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
            Task { @MainActor in self.session.onOpen() }
        }
    }

    private func run(_ session: HocuspocusSession) async {
        var pause = retry
        var refreshed = false
        while !Task.isCancelled && session.state.denied == nil {
            guard let req = await api.notesSocketRequest() else { Self.log.error("note socket: signed out"); return }
            let ws = urlSession.webSocketTask(with: req)
            ws.maximumMessageSize = 64 << 20
            ws.delegate = Opened(session)
            lock.withLock { task = ws }
            ws.resume()
            let heartbeat = Task { @MainActor in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(15))
                    session.heartbeat()
                }
            }
            do {
                while true {
                    let data: Data
                    switch try await ws.receive() {
                    case .data(let d): data = d
                    case .string(let s): data = Data(s.utf8)
                    @unknown default: continue
                    }
                    await MainActor.run { session.receive(data) }
                }
            } catch {}
            heartbeat.cancel()
            let status = (ws.response as? HTTPURLResponse)?.statusCode ?? 0
            Self.log.debug("note socket: closed, status \(status), close code \(ws.closeCode.rawValue)")
            let synced = session.state.synced
            lock.withLock { task = nil }
            ws.cancel(with: .goingAway, reason: nil)
            await MainActor.run { session.onClosed() }
            if Task.isCancelled || status == 403 || status == 404 { return }
            if status == 401 && !refreshed {
                refreshed = true
                guard await api.refresh() else { return } // signed out: the app shows the login
                continue
            }
            if synced { pause = retry; refreshed = false }
            try? await Task.sleep(for: pause)
            pause = min(pause * 2, .seconds(30))
        }
    }
}
