import Foundation
import GRDB

/// The local database (D-066): synced records as the server sends them, the outbox of unsent changes and small
/// key-value state (cursor, HLC). The same shape as Room on Android, so the sync logic ports one to one.
public final class AppDatabase: Sendable {
    public let writer: any DatabaseWriter

    public init(_ writer: any DatabaseWriter) throws {
        self.writer = writer
        try Self.migrator.migrate(writer)
    }

    /// The database file in Application Support (later the App Group container for widgets).
    public static func onDisk(at url: URL) throws -> AppDatabase {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        var config = Configuration()
        config.foreignKeysEnabled = true
        return try AppDatabase(DatabasePool(path: url.path, configuration: config))
    }

    public static func inMemory() throws -> AppDatabase { try AppDatabase(DatabaseQueue()) }

    static var migrator: DatabaseMigrator {
        var m = DatabaseMigrator()
        #if DEBUG
        m.eraseDatabaseOnSchemaChange = true
        #endif
        m.registerMigration("v1") { db in
            try db.create(table: "records") { t in
                t.column("entity", .text).notNull()
                t.column("id", .text).notNull()
                t.column("list_id", .text).notNull().indexed()
                t.column("seq", .integer).notNull().defaults(to: 0)
                t.column("fields", .jsonText).notNull()
                t.column("deleted", .text)
                t.column("restored", .text)
                t.primaryKey(["entity", "id"])
            }
            try db.create(table: "outbox") { t in
                t.autoIncrementedPrimaryKey("n")
                t.column("change_id", .text).notNull().unique()
                t.column("json", .jsonText).notNull()
            }
            try db.create(table: "meta") { t in
                t.primaryKey("k", .text)
                t.column("v", .text).notNull()
            }
        }
        // Notes (Apple stage 2, step 3): the Yjs state of every opened note, like `note_docs` on Android.
        m.registerMigration("v2") { db in
            try db.create(table: "note_docs") { t in
                t.primaryKey("id", .text)
                t.column("state", .blob).notNull()
                t.column("dirty", .boolean).notNull()
                t.column("opened_at", .double).notNull()
            }
        }
        // Calendar (D-091): an event of a calendar shared as busy time only comes without its content.
        m.registerMigration("v3") { db in
            try db.alter(table: "records") { t in t.add(column: "busy", .boolean).notNull().defaults(to: false) }
        }
        return m
    }

    // MARK: note documents

    public func noteDoc(_ id: String) throws -> CachedNoteDoc? {
        try writer.read { db in
            try Row.fetchOne(db, sql: "SELECT * FROM note_docs WHERE id = ?", arguments: [id]).map {
                CachedNoteDoc(id: $0["id"], state: $0["state"], dirty: $0["dirty"], openedAt: Date(timeIntervalSince1970: $0["opened_at"]))
            }
        }
    }

    public func putNoteDoc(_ d: CachedNoteDoc) throws {
        try writer.write { db in
            try db.execute(sql: "INSERT OR REPLACE INTO note_docs (id, state, dirty, opened_at) VALUES (?, ?, ?, ?)",
                           arguments: [d.id, d.state, d.dirty, d.openedAt.timeIntervalSince1970])
        }
    }

    public func noteDocMetas() throws -> [NoteDocMeta] {
        try writer.read { db in
            try Row.fetchAll(db, sql: "SELECT id, dirty, opened_at FROM note_docs").map {
                NoteDocMeta(id: $0["id"], dirty: $0["dirty"], openedAt: Date(timeIntervalSince1970: $0["opened_at"]))
            }
        }
    }

    public func deleteNoteDocs(_ ids: [String]) throws {
        try writer.write { db in
            for id in ids { try db.execute(sql: "DELETE FROM note_docs WHERE id = ?", arguments: [id]) }
        }
    }

    // MARK: meta

    public func meta(_ key: String) throws -> String? {
        try writer.read { db in try String.fetchOne(db, sql: "SELECT v FROM meta WHERE k = ?", arguments: [key]) }
    }

    public func setMeta(_ key: String, _ value: String?) throws {
        try writer.write { db in
            if let value { try db.execute(sql: "INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", arguments: [key, value]) }
            else { try db.execute(sql: "DELETE FROM meta WHERE k = ?", arguments: [key]) }
        }
    }

    // MARK: records

    public func put(_ recs: [Rec]) throws {
        try writer.write { db in for r in recs { try Self.put(r, db) } }
    }

    public func records(entity: String? = nil) throws -> [Rec] {
        try writer.read { db in
            let rows = try entity.map { try Row.fetchAll(db, sql: "SELECT * FROM records WHERE entity = ?", arguments: [$0]) }
                ?? Row.fetchAll(db, sql: "SELECT * FROM records")
            return try rows.map(Self.rec)
        }
    }

    public func record(_ entity: String, _ id: String) throws -> Rec? {
        try writer.read { db in try Self.record(entity, id, db) }
    }

    // MARK: sync

    /// Stores local edits: queued first, then merged into the records, and the clock, in one transaction.
    public func commit(_ changes: [Change], clock: String) throws {
        try writer.write { db in
            for c in changes {
                try db.execute(sql: "INSERT INTO outbox (change_id, json) VALUES (?, ?)", arguments: [c.changeId, try Self.json(c)])
                try Self.put(mergeRec(try Self.record(c.entity, c.id, db), c.asRec), db)
            }
            try Self.setMeta(MetaKey.hlc, clock, db)
        }
    }

    public func outbox(limit: Int) throws -> [Change] {
        try writer.read { db in
            try String.fetchAll(db, sql: "SELECT json FROM outbox ORDER BY n LIMIT ?", arguments: [limit])
                .map { try JSONDecoder().decode(Change.self, from: Data($0.utf8)) }
        }
    }

    public func outboxCount() throws -> Int {
        try writer.read { db in try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM outbox") ?? 0 }
    }

    /// After a push: drops the sent changes, and records the server already has from another device (a duplicate completion).
    public func finishPush(sent: [String], drop: [(entity: String, id: String)]) throws {
        try writer.write { db in
            for id in sent { try db.execute(sql: "DELETE FROM outbox WHERE change_id = ?", arguments: [id]) }
            for r in drop { try db.execute(sql: "DELETE FROM records WHERE entity = ? AND id = ?", arguments: [r.entity, r.id]) }
        }
    }

    /// One pull page in one transaction, with its cursor. Records and list removals interleave by `seq`,
    /// so a re-added list is not wiped by an older removal.
    public func apply(_ page: PullResponse, clock: String) throws {
        try writer.write { db in
            enum Item { case rec(Rec), removed(String) }
            let items = (page.records.map { ($0.seq, Item.rec($0)) } + page.listRemoved.map { ($0.seq, Item.removed($0.listId)) }
                + page.calendarRemoved.map { ($0.seq, Item.removed($0.calendarId)) })
                .enumerated().sorted { ($0.element.0, $0.offset) < ($1.element.0, $1.offset) }.map(\.element.1)
            for item in items {
                switch item {
                case .rec(let r): try Self.put(mergeRec(try Self.record(r.entity, r.id, db), r), db)
                case .removed(let listId): try db.execute(sql: "DELETE FROM records WHERE list_id = ?", arguments: [listId])
                }
            }
            try Self.setMeta(MetaKey.cursor, String(page.nextCursor), db)
            try Self.setMeta(MetaKey.hlc, clock, db)
        }
    }

    /// Forgets the records and the cursor, then lays still-queued edits back on top of what the server will send (D-037).
    public func resetForResync() throws {
        try writer.write { db in
            try db.execute(sql: "DELETE FROM records")
            try Self.setMeta(MetaKey.cursor, "0", db)
            var queued: [String: Rec] = [:]
            for json in try String.fetchAll(db, sql: "SELECT json FROM outbox ORDER BY n") {
                let c = try JSONDecoder().decode(Change.self, from: Data(json.utf8))
                let key = c.entity + "/" + c.id
                queued[key] = mergeRec(queued[key], c.asRec)
            }
            for r in queued.values { try Self.put(r, db) }
        }
    }

    /// Live counts for the sync status: changes it re-reads after every write (GRDB ValueObservation).
    public func summaries() -> AsyncThrowingStream<SyncSummary, any Error> {
        let values = ValueObservation.tracking { db in try Self.summary(db) }.removeDuplicates().values(in: writer)
        return AsyncThrowingStream { cont in
            let task = Task {
                do {
                    for try await v in values { cont.yield(v) }
                    cont.finish()
                } catch {
                    cont.finish(throwing: error)
                }
            }
            cont.onTermination = { _ in task.cancel() }
        }
    }

    /// Every record once, for work outside the screens (a notification action, a background sync).
    public func allRecords() async throws -> [Rec] {
        try await writer.read { db in try Row.fetchAll(db, sql: "SELECT * FROM records").map(Self.rec) }
    }

    /// Every record, again after each write: the task screens build their `Library` from it.
    public func recordChanges() -> AsyncThrowingStream<[Rec], any Error> {
        let values = ValueObservation.tracking { db in try Row.fetchAll(db, sql: "SELECT * FROM records").map(Self.rec) }.values(in: writer)
        return AsyncThrowingStream { cont in
            let task = Task {
                do {
                    for try await v in values { cont.yield(v) }
                    cont.finish()
                } catch {
                    cont.finish(throwing: error)
                }
            }
            cont.onTermination = { _ in task.cancel() }
        }
    }

    static func summary(_ db: Database) throws -> SyncSummary {
        var s = SyncSummary()
        let rows = try Row.fetchAll(db, sql: "SELECT entity, deleted, restored FROM records WHERE entity IN ('list', 'task')")
        for row in rows {
            let r = Rec(entity: row["entity"], id: "", listId: "", deleted: row["deleted"], restored: row["restored"])
            if r.isDeleted { continue }
            if r.entity == Entities.list { s.lists += 1 } else { s.tasks += 1 }
        }
        s.pending = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM outbox") ?? 0
        return s
    }

    public enum MetaKey {
        public static let cursor = "cursor"
        public static let hlc = "hlc"
        public static let hlcTag = "hlc_tag"
        public static let modules = "modules"
    }

    // MARK: helpers

    private static func json(_ value: some Encodable) throws -> String {
        let enc = JSONEncoder()
        enc.outputFormatting = .sortedKeys
        return String(decoding: try enc.encode(value), as: UTF8.self)
    }

    private static func put(_ r: Rec, _ db: Database) throws {
        try db.execute(
            sql: "INSERT OR REPLACE INTO records (entity, id, list_id, seq, fields, deleted, restored, busy) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            arguments: [r.entity, r.id, r.listId, r.seq, try json(r.fields), r.deleted, r.restored, r.busy])
    }

    private static func record(_ entity: String, _ id: String, _ db: Database) throws -> Rec? {
        try Row.fetchOne(db, sql: "SELECT * FROM records WHERE entity = ? AND id = ?", arguments: [entity, id]).map(rec)
    }

    private static func rec(_ row: Row) throws -> Rec {
        let fields: String = row["fields"]
        return Rec(entity: row["entity"], id: row["id"], listId: row["list_id"], seq: row["seq"],
                   fields: try JSONDecoder().decode([String: Field].self, from: Data(fields.utf8)), deleted: row["deleted"], restored: row["restored"],
                   busy: row["busy"] ?? false)
    }

    private static func setMeta(_ key: String, _ value: String, _ db: Database) throws {
        try db.execute(sql: "INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", arguments: [key, value])
    }

    /// Signing out forgets everything of the account, unsent changes too (of notes as well).
    public func eraseAll() throws {
        try writer.write { db in
            try db.execute(sql: "DELETE FROM records; DELETE FROM outbox; DELETE FROM meta; DELETE FROM note_docs")
        }
    }
}

/// What the sync status shows until the task screens arrive: live lists and tasks, unsent changes.
public struct SyncSummary: Equatable, Sendable {
    public var lists = 0
    public var tasks = 0
    public var pending = 0
    public init() {}
}
