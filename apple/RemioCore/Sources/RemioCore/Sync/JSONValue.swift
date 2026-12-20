import Foundation

/// Any JSON value, for field values whose type depends on the entity and field (SYNC.md).
public enum JSONValue: Codable, Hashable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n):
            if n.rounded() == n, abs(n) < 1e15 { try c.encode(Int64(n)) } else { try c.encode(n) }
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    public var string: String? { if case .string(let s) = self { s } else { nil } }
    public var bool: Bool? { if case .bool(let b) = self { b } else { nil } }
    public var int: Int? { if case .number(let n) = self { Int(n) } else { nil } }
}

/// One field value with its own HLC (D-005).
public struct Field: Codable, Hashable, Sendable {
    public var v: JSONValue
    public var hlc: String
    public init(v: JSONValue, hlc: String) { self.v = v; self.hlc = hlc }
}

/// A synced record as the server sends it.
public struct Rec: Codable, Hashable, Sendable {
    public var entity: String
    public var id: String
    public var listId: String
    public var seq: Int64
    public var fields: [String: Field]
    public var deleted: String?
    public var restored: String?
    /// An event seen only as busy time, without its content (D-091).
    public var busy: Bool

    enum CodingKeys: String, CodingKey { case entity, id, listId = "list_id", calendarId = "calendar_id", seq, fields, deleted, restored, busy }

    public init(entity: String, id: String, listId: String, seq: Int64 = 0, fields: [String: Field] = [:], deleted: String? = nil, restored: String? = nil, busy: Bool = false) {
        self.entity = entity; self.id = id; self.listId = listId; self.seq = seq; self.fields = fields; self.deleted = deleted; self.restored = restored; self.busy = busy
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(entity, forKey: .entity)
        try c.encode(id, forKey: .id)
        try c.encode(listId, forKey: .listId)
        try c.encode(seq, forKey: .seq)
        try c.encode(fields, forKey: .fields)
        try c.encodeIfPresent(deleted, forKey: .deleted)
        try c.encodeIfPresent(restored, forKey: .restored)
        if busy { try c.encode(busy, forKey: .busy) }
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        entity = try c.decode(String.self, forKey: .entity)
        id = try c.decode(String.self, forKey: .id)
        // calendar records name their calendar, a link has no container: it is its own (D-098, D-101)
        listId = try c.decodeIfPresent(String.self, forKey: .listId) ?? c.decodeIfPresent(String.self, forKey: .calendarId) ?? id
        seq = try c.decodeIfPresent(Int64.self, forKey: .seq) ?? 0
        fields = try c.decodeIfPresent([String: Field].self, forKey: .fields) ?? [:]
        deleted = try c.decodeIfPresent(String.self, forKey: .deleted)
        restored = try c.decodeIfPresent(String.self, forKey: .restored)
        busy = try c.decodeIfPresent(Bool.self, forKey: .busy) ?? false
        if Entities.calendarEntities.contains(entity), let cal = try c.decodeIfPresent(String.self, forKey: .calendarId) { listId = cal }
    }

    /// D-042: in the trash while the delete is newer than the last restore.
    public var isDeleted: Bool {
        guard let deleted else { return false }
        guard let restored else { return true }
        return Hlc.compare(deleted, restored) > 0
    }
}
