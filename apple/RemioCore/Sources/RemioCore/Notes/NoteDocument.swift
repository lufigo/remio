import Foundation
import Observation
import YrsBridge

/// A note document as saved on the device: the whole Yjs state and whether it holds edits the server has not
/// acknowledged.
public struct CachedNoteDoc: Equatable, Sendable {
    public var id: String
    public var state: Data
    public var dirty: Bool
    public var openedAt: Date
    public init(id: String, state: Data, dirty: Bool, openedAt: Date) {
        self.id = id; self.state = state; self.dirty = dirty; self.openedAt = openedAt
    }
}

public struct NoteDocMeta: Equatable, Sendable {
    public var id: String
    public var dirty: Bool
    public var openedAt: Date
    public init(id: String, dirty: Bool, openedAt: Date) { self.id = id; self.dirty = dirty; self.openedAt = openedAt }
}

/// Device storage of opened notes (Android: `NotesCache.doc`).
public protocol NoteDocCache: Sendable {
    func doc(_ id: String) async -> CachedNoteDoc?
    func put(_ doc: CachedNoteDoc) async
    func metas() async -> [NoteDocMeta]
    func delete(_ ids: [String]) async
}

extension DatabaseNotesCache: NoteDocCache {
    public func doc(_ id: String) async -> CachedNoteDoc? { try? db.noteDoc(id) }
    public func put(_ doc: CachedNoteDoc) async { try? db.putNoteDoc(doc) }
    public func metas() async -> [NoteDocMeta] { (try? db.noteDocMetas()) ?? [] }
    public func delete(_ ids: [String]) async { try? db.deleteNoteDocs(ids) }
}

public enum NoteDocLimits {
    public static let maxCached = 200

    /// Which notes to forget so that at most `max` stay: the least recently opened ones, never a note with unsynced
    /// edits.
    public static func evictions(_ metas: [NoteDocMeta], max: Int = maxCached) -> [String] {
        metas.sorted { $0.openedAt > $1.openedAt }.dropFirst(max).filter { !$0.dirty }.map(\.id)
    }
}

/// Carries one session's bytes to the server and back. `NoteSocket` in the app, an in-memory server in tests.
public protocol NoteChannel: AnyObject, Sendable {
    func send(_ data: Data)
    func start(_ session: HocuspocusSession)
    func stop()
}

/// One open note (Apple stage 2, step 3): the Yjs document, its connection and its copy on the device.
/// `open` puts the saved state into the document before connecting (the handshake then sends whatever the server
/// lacks, so edits made offline arrive), every change is saved again shortly after, `close` saves at once.
/// A document is only saved once it holds server state (from the device or synced), never as an empty shell.
@MainActor @Observable
public final class NoteDocument {
    public let id: String
    public private(set) var sync = NoteSyncState()
    /// The document came from the device or the server: until then the screen shows the preview from the tree.
    public private(set) var loaded = false

    @ObservationIgnored public let session: HocuspocusSession
    @ObservationIgnored private let channel: any NoteChannel
    @ObservationIgnored private let cache: (any NoteDocCache)?
    @ObservationIgnored private let now: @Sendable () -> Date
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    @ObservationIgnored private var started = false

    public init(id: String, channel: any NoteChannel, cache: (any NoteDocCache)?, me: NotePeer? = nil, now: @escaping @Sendable () -> Date = Date.init) {
        self.id = id
        self.channel = channel
        self.cache = cache
        self.now = now
        session = HocuspocusSession(name: id, doc: YrsDoc(), me: me, now: now) { [weak channel] in channel?.send($0) }
        session.observe { [weak self] s in
            Task { @MainActor in self?.changed(s) }
        }
    }

    public var doc: YrsDoc { session.doc }

    /// The note's body as JSON (`fragmentJson` of `default`, the Tiptap schema of the web editor).
    public var fragmentJSON: String {
        _ = sync.version
        return session.edit { $0.fragmentJson(name: "default") }
    }

    public func open() async {
        guard !started else { return }
        started = true
        if let cache, let c = await cache.doc(id) {
            session.restore(c.state, dirty: c.dirty)
            loaded = true
            let drop = NoteDocLimits.evictions(await cache.metas())
            if !drop.isEmpty { await cache.delete(drop) }
        }
        channel.start(session)
    }

    private func changed(_ s: NoteSyncState) {
        let versionMoved = s.version != sync.version
        sync = s
        if s.synced { loaded = true }
        if versionMoved || s.synced { scheduleSave() }
    }

    private func scheduleSave() {
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await self?.save()
        }
    }

    /// Saves now (also after the screen is gone: the caller awaits it).
    public func save() async {
        guard let cache, loaded || session.state.synced else { return }
        loaded = true
        let state = session.edit { $0.encodeState() }
        await cache.put(CachedNoteDoc(id: id, state: state, dirty: session.state.dirty, openedAt: now()))
    }

    public func close() async {
        saveTask?.cancel()
        channel.stop()
        await save() // after stop: the dirty flag is final
        session.close()
    }
}
