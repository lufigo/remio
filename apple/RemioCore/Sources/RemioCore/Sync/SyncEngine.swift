import Foundation

/// Offline-first sync (SYNC.md, D-014): local edits land in the local records at once and wait in the outbox;
/// `sync()` pushes the outbox and pulls from the cursor until `has_more` is false. The merge rule is the server's,
/// so a stale pull never undoes a newer local edit. A port of `SyncRepo` on Android, with the same tests.
public actor SyncEngine {
    public static let batch = 200 // the server takes 500 changes and 1 MB
    /// What this client pulls (D-098); an install that pulled less starts the cursor over once.
    public static let modules = "tasks,calendar,links"

    private let db: AppDatabase
    private let api: any SyncTransport
    private let deviceId: String
    private let clock: HlcClock
    private let newId: @Sendable () -> String
    private let onState: @Sendable (SyncState) -> Void
    private var running: Task<Void, Never>?
    private var again = false

    public private(set) var state: SyncState = .idle {
        didSet { if state != oldValue { onState(state) } }
    }

    public init(db: AppDatabase, api: any SyncTransport, deviceId: String, clock: HlcClock,
                newId: @escaping @Sendable () -> String = { Uuid7.generate() },
                onState: @escaping @Sendable (SyncState) -> Void = { _ in }) {
        self.db = db
        self.api = api
        self.deviceId = deviceId
        self.clock = clock
        self.newId = newId
        self.onState = onState
    }

    /// Restores the clock saved with the last write, so HLCs never go backwards across restarts. A clock once set far
    /// ahead must not drag every later edit past the server's 5 minute limit (`hlc_too_far_ahead`).
    public static func open(db: AppDatabase, api: any SyncTransport, deviceId: String,
                            now: @escaping @Sendable () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) },
                            onState: @escaping @Sendable (SyncState) -> Void = { _ in }) throws -> SyncEngine {
        let parts = (try db.meta(AppDatabase.MetaKey.hlc) ?? "0.0").split(separator: ".").map { Int64($0) ?? 0 }
        var wall = parts.first ?? 0
        var counter = parts.count > 1 ? Int(parts[1]) : 0
        if wall > now() + 5 * 60_000 { wall = now(); counter = 0 }
        // the HLC tag reaches every member of a shared list, so it is a random id of this install, never the server's device id
        // (knowing a device id was enough to sign that device out)
        let tag: String
        if let saved = try db.meta(AppDatabase.MetaKey.hlcTag) { tag = saved } else {
            tag = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16))
            try db.setMeta(AppDatabase.MetaKey.hlcTag, tag)
        }
        return SyncEngine(db: db, api: api, deviceId: deviceId, clock: HlcClock(tag: tag, wall: wall, counter: counter, now: now), onState: onState)
    }

    // MARK: local edits

    /// Applies the edits locally and queues them; returns once stored, the network is not needed.
    public func commit(_ edits: [Edit]) throws {
        guard !edits.isEmpty else { return }
        let changes = edits.map { e in
            let hlc = clock.tick()
            return Change(changeId: newId(), entity: e.entity, id: e.id, listId: e.listId,
                          fields: e.fields.mapValues { Field(v: $0, hlc: hlc) },
                          deleted: e.delete ? hlc : nil, restored: e.restore ? hlc : nil)
        }
        try db.commit(changes, clock: clockValue)
    }

    public func commit(_ edit: Edit) throws { try commit([edit]) }

    // MARK: sync

    /// One sync at a time: a call during a running sync waits for it and asks for one more round,
    /// so a burst of SSE hints and edits becomes at most two rounds.
    public func sync() async {
        if let running {
            again = true
            await running.value
            return
        }
        let task = Task { await self.rounds() }
        running = task
        await task.value
        running = nil
    }

    /// Waits for a running round to end and starts none: before signing out, so no write lands after the erase.
    public func finish() async {
        again = false
        await running?.value
    }

    private func rounds() async {
        repeat {
            again = false
            await round()
        } while again && !Task.isCancelled
    }

    private func round() async {
        state = .syncing
        do {
            let rejected = try await push()
            try await pull()
            state = rejected.map(SyncState.failed) ?? .idle
        } catch let e as APIError {
            switch e {
            case .network: state = .offline
            case .signedOut: state = .authRequired
            case .server(let status, let code): state = .failed(status == 429 ? "rate" : code)
            case .decoding: state = .failed("decoding")
            }
        } catch is CancellationError {
            state = .idle
        } catch { // a storage error must not leave the state on syncing
            state = .failed(String(describing: Swift.type(of: error)))
        }
    }

    /// Returns the code of the first change the server rejected, so the UI can say that an edit was dropped.
    private func push() async throws -> String? {
        var firstRejection: String?
        while true {
            let batch = try db.outbox(limit: Self.batch)
            if batch.isEmpty { return firstRejection }
            let res = try await api.push(deviceId: deviceId, changes: batch)
            if let h = res.serverHlc { clock.observe(h) }
            var rejected = false
            var drop: [(entity: String, id: String)] = []
            for (i, c) in batch.enumerated() {
                let r = i < res.results.count ? res.results[i] : nil
                if r?.error?.code == "duplicate" && c.entity == Entities.completion {
                    drop.append((c.entity, c.id)) // another device completed the same occurrence first
                } else if r?.status == "rejected" {
                    rejected = true
                    if firstRejection == nil { firstRejection = r?.error?.code ?? "rejected" }
                }
            }
            try db.finishPush(sent: batch.map(\.changeId), drop: drop)
            if rejected { try db.resetForResync() } // rolls the optimistic edit back by reloading, as web and Android do
        }
    }

    private func pull() async throws {
        if try db.meta(AppDatabase.MetaKey.modules) != Self.modules {
            // the records kept so far stay, the merge sorts out what comes again
            try db.setMeta(AppDatabase.MetaKey.cursor, "0")
            try db.setMeta(AppDatabase.MetaKey.modules, Self.modules)
        }
        var cursor = Int64(try db.meta(AppDatabase.MetaKey.cursor) ?? "0") ?? 0
        while true {
            let page: PullResponse
            do {
                page = try await api.pull(cursor: cursor, modules: Self.modules)
            } catch {
                // cursor_expired: full resync (D-037). A plain `if case` and not a `catch .server(410, _) where`
                // pattern: that form crashed the compiler of Xcode 26.6 (Swift 6.3.3, an ownership error in SIL).
                guard case .server(410, _) = error, cursor > 0 else { throw error }
                try db.resetForResync()
                cursor = 0
                continue
            }
            if let h = page.serverHlc { clock.observe(h) }
            try db.apply(page, clock: clockValue) // the clock too, so a restart does not go back behind the server
            cursor = page.nextCursor
            if !page.hasMore { return }
        }
    }

    private var clockValue: String { "\(clock.wall).\(clock.counter)" }

    // MARK: live

    /// Keeps an SSE connection while the calling task runs and syncs on every hint; reconnects after a pause.
    /// Ends when the session is gone.
    public func runLive(retry: Duration = .seconds(5)) async {
        while !Task.isCancelled {
            do {
                for try await _ in await api.liveEvents(type: "seq") { await sync() }
            } catch APIError.signedOut {
                state = .authRequired
                return
            } catch {
                // offline or refused: try again below, the loop must not die
            }
            try? await Task.sleep(for: retry)
        }
    }
}
