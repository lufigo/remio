import Foundation
import YrsBridge

/// lib0 varint framing, the wire format of Yjs and Hocuspocus.
final class Lib0Writer {
    private(set) var data = Data()

    @discardableResult func uint(_ value: Int) -> Lib0Writer {
        var v = UInt(value)
        while v > 0x7f { data.append(UInt8(v & 0x7f) | 0x80); v >>= 7 }
        data.append(UInt8(v))
        return self
    }

    @discardableResult func bytes(_ b: Data) -> Lib0Writer { uint(b.count); data.append(b); return self }
    @discardableResult func string(_ s: String) -> Lib0Writer { bytes(Data(s.utf8)) }
}

/// Reads what the server sent; a short or malformed message throws instead of crashing.
final class Lib0Reader {
    struct Malformed: Error {}
    private let b: [UInt8]
    private var i = 0

    init(_ data: Data) { b = Array(data) }

    private func byte() throws -> UInt8 {
        guard i < b.count else { throw Malformed() }
        defer { i += 1 }
        return b[i]
    }

    func uint() throws -> Int {
        var result = 0, shift = 0
        while true {
            let x = try byte()
            guard shift < 63 else { throw Malformed() }
            result |= Int(x & 0x7f) << shift
            if x < 0x80 { return result }
            shift += 7
        }
    }

    /// lib0 signed varint: bit 6 of the first byte is the sign.
    func int() throws -> Int {
        var x = try byte()
        var result = Int(x & 0x3f)
        let negative = x & 0x40 != 0
        var shift = 6
        while x & 0x80 != 0 {
            x = try byte()
            guard shift < 63 else { throw Malformed() }
            result |= Int(x & 0x7f) << shift
            shift += 7
        }
        return negative ? -result : result
    }

    func bytes() throws -> Data {
        let n = try uint()
        guard n <= b.count - i else { throw Malformed() }
        defer { i += n }
        return Data(b[i..<i + n])
    }

    func string() throws -> String { String(decoding: try bytes(), as: UTF8.self) }
}

/// Someone with a note open: their display name and the cursor colour they announce.
public struct NotePeer: Hashable, Sendable {
    public let name: String
    public let color: String
    public init(name: String, color: String = "") { self.name = name; self.color = color }
}

/// Where someone else's caret is: Yjs relative positions as JSON (`cursor.anchor` and `cursor.head` of their
/// awareness state, written by the web editor or by `HocuspocusSession.setCursor`), resolved through the bridge.
public struct NoteCursor: Hashable, Sendable {
    public let client: Int
    public let name: String
    public let color: String
    public let anchor: String
    public let head: String
}

/// What the note screen shows of the connection.
public struct NoteSyncState: Equatable, Sendable {
    /// The server's state has arrived (sync step 2).
    public var synced = false
    /// Local changes are not acknowledged yet ("Saving…").
    public var saving = false
    /// Local edits may not be on the server yet, also offline: the device keeps such a note until it is clean.
    public var dirty = false
    /// The server's reason when it refused access; reconnecting is pointless then.
    public var denied: String?
    /// Other people who have the note open right now (one entry per name).
    public var peers: [NotePeer] = []
    /// Carets of the others that are in the note's text right now.
    public var cursors: [NoteCursor] = []
    /// Counts every change of the document, local or remote: the view draws again when it moves.
    public var version = 0
    public init() {}
}

/// One note document over the Hocuspocus protocol (server/src/modules/notes/ws.ts), a port of `HocuspocusSession`
/// on Android. Transport-free: bytes in through `receive`, bytes out through `send`. Frame: varString document name,
/// varUint message type, payload. Awareness (presence): who else has the note open, from their `user` state.
public final class HocuspocusSession: @unchecked Sendable {
    public let doc: YrsDoc
    private let name: String
    private let me: NotePeer?
    private let now: @Sendable () -> Date
    private let send: @Sendable (Data) -> Void

    /// Guards everything below. Recursive: applying a remote update calls the update listener on the same thread.
    private let lock = NSRecursiveLock()
    private var current = NoteSyncState()
    private var unsynced = 0
    private var remote = false
    private var open = false
    private let clientId = Int.random(in: 1...Int(Int32.max))
    private var clock = 0
    private var seen: [Int: (peer: NotePeer, cursor: NoteCursor?, at: Date)] = [:]
    /// Our own caret as JSON objects, sent with our state.
    private var cursor: (anchor: Any, head: Any)?
    private var subscription: Subscription?
    private var observer: (@Sendable (NoteSyncState) -> Void)?

    public init(name: String, doc: YrsDoc, me: NotePeer? = nil, now: @escaping @Sendable () -> Date = Date.init, send: @escaping @Sendable (Data) -> Void) {
        self.name = name
        self.doc = doc
        self.me = me
        self.now = now
        self.send = send
        let listener = Listener()
        subscription = doc.observeUpdates(listener: listener)
        listener.session = self
    }

    public var state: NoteSyncState { lock.withLock { current } }

    /// Every local edit goes through here: it takes the session lock before the document's own, the order `receive`
    /// uses too, so an edit and a remote update can never wait on each other.
    public func edit<T>(_ f: (YrsDoc) throws -> T) rethrows -> T { try lock.withLock { try f(doc) } }

    /// Called on every change of `state`, on whatever thread changed it.
    public func observe(_ f: @escaping @Sendable (NoteSyncState) -> Void) { lock.withLock { observer = f } }

    private func change(_ f: (inout NoteSyncState) -> Void) {
        var s = current
        f(&s)
        guard s != current else { return }
        current = s
        observer?(s)
    }

    private final class Listener: UpdateListener, @unchecked Sendable {
        weak var session: HocuspocusSession?
        func onUpdate(update: Data) { session?.local(update) }
    }

    private func local(_ update: Data) {
        lock.withLock {
            change {
                $0.version += 1
                if !remote { $0.dirty = true }
            }
            if remote || !open { return } // remote updates are not echoed, and edits made offline travel in the handshake
            unsynced += 1
            publish()
            send(frame(Self.msgSync).uint(Self.syncUpdate).bytes(update).data)
        }
    }

    private func frame(_ type: Int) -> Lib0Writer { Lib0Writer().string(name).uint(type) }

    private func publish() {
        change {
            $0.saving = unsynced > 0
            if open && $0.synced && unsynced == 0 { $0.dirty = false }
        }
    }

    /// Puts a state saved earlier into the document before connecting; `dirty` says whether it held edits the server
    /// never acknowledged.
    public func restore(_ state: Data, dirty: Bool) {
        lock.withLock {
            if open { try? doc.applyUpdate(update: state) } // already connected: the saved edits go out as an ordinary update
            else { applyRemote(state); change { $0.dirty = dirty } }
        }
    }

    /// The socket opened: authenticate (the server takes the identity from the HTTP upgrade, the token field stays
    /// empty) and start the sync.
    public func onOpen() {
        lock.withLock {
            open = true
            change { $0.synced = false; $0.denied = nil }
            unsynced = 1
            publish()
            send(frame(Self.msgAuth).uint(Self.authToken).string("").data)
            send(frame(Self.msgSync).uint(Self.syncStep1).bytes(doc.encodeStateVector()).data)
            announce()
        }
    }

    private func awareness(_ state: String) -> Data {
        clock += 1
        return frame(Self.msgAwareness).bytes(Lib0Writer().uint(1).uint(clientId).uint(clock).string(state).data).data
    }

    private func announce() {
        guard let me, open else { return }
        var state: [String: Any] = ["user": ["name": me.name, "color": me.color]]
        state["cursor"] = cursor.map { ["anchor": $0.anchor, "head": $0.head] } ?? NSNull()
        guard let json = try? JSONSerialization.data(withJSONObject: state) else { return }
        send(awareness(String(decoding: json, as: UTF8.self)))
    }

    /// Our caret as two relative positions (JSON from `YrsDoc.stickyIndex`), nil when the editor is not focused.
    /// Sent at once; the caller throttles.
    public func setCursor(anchor: String?, head: String?) {
        lock.withLock {
            let parse = { (s: String) in try? JSONSerialization.jsonObject(with: Data(s.utf8)) }
            let next: (anchor: Any, head: Any)? = if let anchor, let head, let a = parse(anchor), let h = parse(head) { (a, h) } else { nil }
            if next == nil && cursor == nil { return }
            cursor = next
            announce()
        }
    }

    /// Called every ~15 s while connected: repeats our state (peers drop it after 30 s of silence) and forgets peers
    /// that went quiet.
    public func heartbeat() {
        lock.withLock {
            announce()
            let before = seen.count
            seen = seen.filter { now().timeIntervalSince($0.value.at) <= Self.awarenessTimeout }
            if seen.count != before { publishPeers() }
        }
    }

    private func publishPeers() {
        var byName: [String: NotePeer] = [:]
        for p in seen.values.map(\.peer) where byName[p.name] == nil { byName[p.name] = p }
        let peers = byName.values.sorted { $0.name < $1.name }
        let cursors = seen.values.compactMap(\.cursor).sorted { $0.client < $1.client }
        change { $0.peers = peers; $0.cursors = cursors }
    }

    private func readAwareness(_ payload: Data) throws {
        let r = Lib0Reader(payload)
        for _ in 0..<(try r.uint()) {
            let id = try r.uint()
            _ = try r.uint()
            let state = try r.string()
            if id == clientId { continue }
            let object = try? JSONSerialization.jsonObject(with: Data(state.utf8)) as? [String: Any]
            let user = object?["user"] as? [String: Any]
            if let name = user?["name"] as? String {
                let color = user?["color"] as? String ?? ""
                var caret: NoteCursor?
                if let c = object?["cursor"] as? [String: Any], let a = c["anchor"], let h = c["head"],
                   let aj = try? JSONSerialization.data(withJSONObject: a), let hj = try? JSONSerialization.data(withJSONObject: h) {
                    caret = NoteCursor(client: id, name: name, color: color, anchor: String(decoding: aj, as: UTF8.self), head: String(decoding: hj, as: UTF8.self))
                }
                seen[id] = (NotePeer(name: name, color: color), caret, now())
            } else {
                seen[id] = nil
            }
        }
        publishPeers()
    }

    public func onClosed() {
        lock.withLock {
            open = false
            seen = [:]
            publishPeers()
            change { $0.synced = false }
            unsynced = 0
            publish()
        }
    }

    /// The note is closed: tells the others at once and stops listening to the document.
    public func close() {
        lock.withLock {
            if open && me != nil { send(awareness("null")) }
            subscription?.cancel()
            subscription = nil
        }
        onClosed()
    }

    public func receive(_ msg: Data) {
        lock.withLock {
            if msg == Data([UInt8(Self.msgPing)]) { send(Data([UInt8(Self.msgPong)])); return }
            do { try handle(msg) } catch {} // a malformed message is dropped
        }
    }

    private func handle(_ msg: Data) throws {
        let r = Lib0Reader(msg)
        guard try r.string().split(separator: "\u{0}", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) == name else { return }
        switch try r.uint() {
        case Self.msgSync:
            switch try r.uint() {
            case Self.syncStep1:
                let diff = try doc.encodeDiff(stateVector: try r.bytes())
                send(frame(Self.msgSync).uint(Self.syncStep2).bytes(diff).data)
            case Self.syncStep2:
                applyRemote(try r.bytes())
                change { $0.synced = true }
                publish()
            case Self.syncUpdate:
                applyRemote(try r.bytes())
            default: break
            }
        case Self.msgAuth:
            switch try r.uint() {
            case Self.authDenied: let reason = try r.string(); change { $0.denied = reason }
            case Self.authToken: send(frame(Self.msgAuth).uint(Self.authToken).string("").data)
            default: break
            }
        case Self.msgSyncStatus:
            if try r.int() == 1 { unsynced = max(0, unsynced - 1) }
            publish()
        case Self.msgClose:
            let reason = try r.string()
            change { $0.denied = reason }
        case Self.msgAwareness:
            try readAwareness(try r.bytes())
        case Self.msgQueryAwareness:
            announce()
        default: break
        }
    }

    private func applyRemote(_ update: Data) {
        remote = true
        defer { remote = false }
        try? doc.applyUpdate(update: update)
    }

    static let msgSync = 0, msgAwareness = 1, msgAuth = 2, msgQueryAwareness = 3, msgClose = 7, msgSyncStatus = 8
    static let msgPing = 9, msgPong = 10
    static let syncStep1 = 0, syncStep2 = 1, syncUpdate = 2
    static let authToken = 0, authDenied = 1
    static let awarenessTimeout: TimeInterval = 30
}
