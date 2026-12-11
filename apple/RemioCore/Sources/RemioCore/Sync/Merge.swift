import Foundation

public enum Entities {
    public static let list = "list"
    public static let listMember = "list_member"
    public static let tag = "tag"
    public static let task = "task"
    public static let taskTag = "task_tag"
    public static let completion = "completion"
    public static let attachment = "attachment"
}

private func newer(_ a: String?, _ b: String?) -> String? {
    guard let a else { return b }
    guard let b else { return a }
    return Hlc.compare(a, b) > 0 ? a : b
}

/// Per-field last-write-wins, delete and restore as two newest-wins registers: the server's rule (D-005, D-042),
/// so a stale pull never undoes a newer local change. The same as `mergeRec` on Android.
public func mergeRec(_ existing: Rec?, _ incoming: Rec) -> Rec {
    guard var out = existing else { return incoming }
    for (name, f) in incoming.fields {
        if let cur = out.fields[name], Hlc.compare(f.hlc, cur.hlc) <= 0 { continue }
        out.fields[name] = f
    }
    out.deleted = newer(out.deleted, incoming.deleted)
    out.restored = newer(out.restored, incoming.restored)
    out.seq = max(out.seq, incoming.seq)
    return out
}

/// A local change waiting for push (outbox), idempotent through `changeId` (D-029).
public struct Change: Codable, Hashable, Sendable {
    public var changeId: String
    public var entity: String
    public var id: String
    public var listId: String
    public var fields: [String: Field]
    public var deleted: String?
    public var restored: String?

    enum CodingKeys: String, CodingKey { case changeId = "change_id", entity, id, listId = "list_id", fields, deleted, restored }

    public init(changeId: String, entity: String, id: String, listId: String, fields: [String: Field] = [:], deleted: String? = nil, restored: String? = nil) {
        self.changeId = changeId; self.entity = entity; self.id = id; self.listId = listId
        self.fields = fields; self.deleted = deleted; self.restored = restored
    }

    public var asRec: Rec { Rec(entity: entity, id: id, listId: listId, seq: 0, fields: fields, deleted: deleted, restored: restored) }
}

/// A write to one record: the fields to set, or a delete (to the trash, D-042), or a restore.
public struct Edit: Sendable, Hashable {
    public var entity: String
    public var id: String
    public var listId: String
    public var fields: [String: JSONValue]
    public var delete: Bool
    public var restore: Bool

    public init(entity: String, id: String, listId: String, fields: [String: JSONValue] = [:], delete: Bool = false, restore: Bool = false) {
        self.entity = entity; self.id = id; self.listId = listId; self.fields = fields; self.delete = delete; self.restore = restore
    }
}

public enum SyncState: Equatable, Sendable {
    case idle
    case syncing
    case offline
    case authRequired
    /// The server refused something (`code`, e.g. `forbidden` or `hlc_too_far_ahead`), or the sync broke locally.
    case failed(String)
}
