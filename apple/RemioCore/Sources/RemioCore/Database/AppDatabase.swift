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
        return m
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
        let enc = JSONEncoder()
        enc.outputFormatting = .sortedKeys
        try writer.write { db in
            for r in recs {
                let fields = String(decoding: try enc.encode(r.fields), as: UTF8.self)
                try db.execute(
                    sql: "INSERT OR REPLACE INTO records (entity, id, list_id, seq, fields, deleted, restored) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    arguments: [r.entity, r.id, r.listId, r.seq, fields, r.deleted, r.restored])
            }
        }
    }

    public func records(entity: String? = nil) throws -> [Rec] {
        let dec = JSONDecoder()
        return try writer.read { db in
            let rows = try entity.map { try Row.fetchAll(db, sql: "SELECT * FROM records WHERE entity = ?", arguments: [$0]) }
                ?? Row.fetchAll(db, sql: "SELECT * FROM records")
            return try rows.map { row in
                let fields: String = row["fields"]
                return Rec(entity: row["entity"], id: row["id"], listId: row["list_id"], seq: row["seq"],
                           fields: try dec.decode([String: Field].self, from: Data(fields.utf8)), deleted: row["deleted"], restored: row["restored"])
            }
        }
    }

    /// Signing out forgets everything of the account, unsent changes too.
    public func eraseAll() throws {
        try writer.write { db in
            try db.execute(sql: "DELETE FROM records; DELETE FROM outbox; DELETE FROM meta")
        }
    }
}
