import Foundation

public enum Entities {
    public static let list = "list"
    public static let listMember = "list_member"
    public static let tag = "tag"
    public static let task = "task"
    public static let taskTag = "task_tag"
    public static let completion = "completion"
    public static let attachment = "attachment"
    public static let calendar = "calendar"
    public static let calendarMember = "calendar_member"
    public static let event = "event"
    public static let eventAlarm = "event_alarm"
    /// An invitation of a remio user to an event (D-091); its container is the organizer's calendar.
    public static let eventAttendee = "event_attendee"
    /// A guest outside remio invited by e-mail (D-107); the server mails them, they answer on a remio page.
    public static let eventGuest = "event_guest"
    public static let link = "link"
    /// Records of these travel with `calendar_id` instead of `list_id` (D-098); locally the calendar is their container.
    public static let calendarEntities: Set<String> = [calendar, calendarMember, event, eventAlarm, eventAttendee, eventGuest]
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
    // a role lowered to Busy (or an event made private): what the user could read before must not stay on the device
    if incoming.busy && !out.busy && incoming.seq >= out.seq { out.fields = [:] }
    for (name, f) in incoming.fields {
        if let cur = out.fields[name], Hlc.compare(f.hlc, cur.hlc) <= 0 { continue }
        out.fields[name] = f
    }
    out.deleted = newer(out.deleted, incoming.deleted)
    out.restored = newer(out.restored, incoming.restored)
    if incoming.seq > 0 && incoming.seq >= out.seq { out.busy = incoming.busy } // only the server says what this user may see, its newest page wins (D-091)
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

    private enum ExtraKeys: String, CodingKey { case calendarId = "calendar_id" }

    /// Calendar records go out with `calendar_id` as well: the server takes their container from there (D-098).
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(changeId, forKey: .changeId)
        try c.encode(entity, forKey: .entity)
        try c.encode(id, forKey: .id)
        try c.encode(listId, forKey: .listId)
        try c.encode(fields, forKey: .fields)
        try c.encodeIfPresent(deleted, forKey: .deleted)
        try c.encodeIfPresent(restored, forKey: .restored)
        if Entities.calendarEntities.contains(entity) {
            var x = encoder.container(keyedBy: ExtraKeys.self)
            try x.encode(listId, forKey: .calendarId)
        }
    }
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
