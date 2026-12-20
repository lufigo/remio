import Foundation

// Sharing a calendar, its ICS link and import (D-091, D-093): the same endpoints as the web.

/// A member of a calendar as the server names them; `role` is owner, write, read or busy.
public struct CalMember: Codable, Hashable, Sendable, Identifiable {
    public var userId: String
    public var displayName: String
    public var role: String
    public var id: String { userId }
    enum CodingKeys: String, CodingKey { case userId = "user_id", displayName = "display_name", role }
    public init(userId: String, displayName: String, role: String) { self.userId = userId; self.displayName = displayName; self.role = role }
}

/// The calendar's secret ICS link: the address itself only comes back when issued (D-103), the server keeps a hash.
public struct IcsFeed: Codable, Hashable, Sendable {
    public var available: Bool
    public var enabled: Bool
    public var detail: String?
    public var createdAt: String?
    public var fetchedAt: String?
    public var url: String?
    public var webcalUrl: String?
    enum CodingKeys: String, CodingKey {
        case available, enabled, detail, createdAt = "created_at", fetchedAt = "fetched_at", url, webcalUrl = "webcal_url"
    }
}

/// What an import would do, before it does it.
public struct ImportPreview: Codable, Hashable, Sendable {
    public struct Counts: Codable, Hashable, Sendable { public var new: Int; public var changed: Int; public var same: Int }
    public struct Item: Codable, Hashable, Sendable, Identifiable {
        public var uid: String
        public var recurrenceId: String?
        public var title: String
        public var start: String
        public var startTz: String?
        public var rrule: String?
        public var status: String
        public var id: String { uid + "|" + (recurrenceId ?? "") }
        enum CodingKeys: String, CodingKey { case uid, recurrenceId = "recurrence_id", title, start, startTz = "start_tz", rrule, status }
    }
    public struct Warning: Codable, Hashable, Sendable { public var code: String; public var message: String; public var uid: String? }
    public struct Source: Codable, Hashable, Sendable { public var name: String?; public var color: String? }
    public var calendar: Source?
    public var counts: Counts
    public var items: [Item]
    public var truncated: Bool?
    public var warnings: [Warning]
}

public struct ImportResult: Codable, Hashable, Sendable {
    public var importId: String?
    public var counts: ImportPreview.Counts
    enum CodingKeys: String, CodingKey { case importId = "import_id", counts }
}

extension APIClient {
    private func checkedIds(_ ids: String...) throws(APIError) {
        for id in ids where UUID(uuidString: id) == nil { throw .server(status: 400, code: "bad_id") }
    }

    public func calendarMembers(_ calendarId: String) async throws(APIError) -> [CalMember] {
        try checkedIds(calendarId)
        return try await send("GET", "calendars/\(calendarId)/members")
    }

    /// Only the owner adds; the new member sees the calendar at their next pull.
    public func addCalendarMember(_ userId: String, role: String, to calendarId: String) async throws(APIError) {
        try checkedIds(calendarId, userId)
        let _: Empty = try await send("POST", "calendars/\(calendarId)/members", body: ["user_id": userId, "role": role])
    }

    public func setCalendarRole(_ userId: String, role: String, in calendarId: String) async throws(APIError) {
        try checkedIds(calendarId, userId)
        let _: Empty = try await send("PATCH", "calendars/\(calendarId)/members/\(userId)", body: ["role": role])
    }

    /// The owner removes anyone, a member removes themselves (leaving).
    public func removeCalendarMember(_ userId: String, from calendarId: String) async throws(APIError) {
        try checkedIds(calendarId, userId)
        let _: Empty = try await send("DELETE", "calendars/\(calendarId)/members/\(userId)")
    }

    public func icsFeed(_ calendarId: String) async throws(APIError) -> IcsFeed {
        try checkedIds(calendarId)
        return try await send("GET", "calendars/\(calendarId)/ics")
    }

    /// Issues a new link (and turns off the old one): the answer holds the address, once.
    public func issueIcs(_ calendarId: String, detail: String) async throws(APIError) -> IcsFeed {
        try checkedIds(calendarId)
        return try await send("POST", "calendars/\(calendarId)/ics", body: ["detail": detail])
    }

    public func setIcsDetail(_ calendarId: String, detail: String) async throws(APIError) -> IcsFeed {
        try checkedIds(calendarId)
        return try await send("PATCH", "calendars/\(calendarId)/ics", body: ["detail": detail])
    }

    public func stopIcs(_ calendarId: String) async throws(APIError) {
        try checkedIds(calendarId)
        let _: Empty = try await send("DELETE", "calendars/\(calendarId)/ics")
    }

    public func importPreview(_ calendarId: String, ics: String) async throws(APIError) -> ImportPreview {
        try checkedIds(calendarId)
        return try await send("POST", "calendars/\(calendarId)/import/preview", body: ["ics": ics])
    }

    public func importIcs(_ calendarId: String, ics: String) async throws(APIError) -> ImportResult {
        try checkedIds(calendarId)
        return try await send("POST", "calendars/\(calendarId)/import", body: ["ics": ics])
    }

    /// What the import created goes to the trash; updated events stay (D-093).
    public func undoImport(_ calendarId: String, importId: String) async throws(APIError) {
        try checkedIds(calendarId, importId)
        let _: Empty = try await send("POST", "calendars/\(calendarId)/import/\(importId)/undo")
    }
}
