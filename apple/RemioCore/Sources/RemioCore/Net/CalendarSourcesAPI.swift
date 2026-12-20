import Foundation

// Calendars from outside (D-093, D-104) and attendees (D-091): subscriptions by address, holidays, CalDAV accounts and
// the names of an event's attendees. The same endpoints as the web.

/// A subscribed address as the server keeps it; `url` only for the owner.
public struct CalSubscription: Codable, Hashable, Sendable {
    public var url: String?
    public var refreshMin: Int
    public var refreshMinMin: Int?
    public var fetchedAt: String?
    public var nextFetchAt: String?
    public var error: String?
    enum CodingKeys: String, CodingKey {
        case url, refreshMin = "refresh_min", refreshMinMin = "refresh_min_min", fetchedAt = "fetched_at", nextFetchAt = "next_fetch_at", error
    }
}

public struct HolidayRegion: Codable, Hashable, Sendable, Identifiable {
    public var code: String
    public var name: String
    public var id: String { code }
}

/// A calendar of a CalDAV account on its server; `connected` when it is in remio already.
public struct CalDavRemote: Codable, Hashable, Sendable, Identifiable {
    public var url: String
    public var name: String
    public var color: String?
    public var readOnly: Bool?
    public var connected: Bool?
    public var id: String { url }
    enum CodingKeys: String, CodingKey { case url, name, color, readOnly = "read_only", connected }
}

/// A CalDAV account of the user, never with its password.
public struct CalDavAccount: Codable, Hashable, Sendable, Identifiable {
    public struct Linked: Codable, Hashable, Sendable {
        public var calendarId: String
        public var name: String
        enum CodingKeys: String, CodingKey { case calendarId = "calendar_id", name }
    }
    public var id: String
    public var url: String?
    public var host: String
    public var username: String
    public var error: String?
    public var calendars: [Linked]?
    /// Only in the answer of a sign-in: the account's calendars on its server.
    public var remote: [CalDavRemote]?
}

/// The state of a connected CalDAV calendar for its members.
public struct CalDavState: Codable, Hashable, Sendable {
    public var host: String
    public var accountId: String?
    public var pending: Int?
    public var error: String?
    public var syncedAt: String?
    enum CodingKeys: String, CodingKey { case host, accountId = "account_id", pending, error, syncedAt = "synced_at" }
}

/// The organizer and the invited of an event, with names and answers.
/// Invitations by e-mail (D-107): whether the server can send them, the limits and today's count.
public struct Invitations: Codable, Hashable, Sendable {
    public var enabled: Bool
    public var guestsMax: Int
    public var dailyMax: Int
    public var usedToday: Int
    enum CodingKeys: String, CodingKey { case enabled, guestsMax = "guests_max", dailyMax = "daily_max", usedToday = "used_today" }
}

public struct EventAttendees: Codable, Hashable, Sendable {
    public struct Person: Codable, Hashable, Sendable, Identifiable {
        public var userId: String
        public var displayName: String
        public var response: String?
        public var id: String { userId }
        enum CodingKeys: String, CodingKey { case userId = "user_id", displayName = "display_name", response }
    }
    public var organizer: Person?
    public var canEdit: Bool?
    public var attendees: [Person]
    enum CodingKeys: String, CodingKey { case organizer, canEdit = "can_edit", attendees }
}

private struct CreatedCalendar: Decodable {
    var calendarId: String
    enum CodingKeys: String, CodingKey { case calendarId = "calendar_id" }
}

extension APIClient {
    private func checked(_ ids: String...) throws(APIError) {
        for id in ids where UUID(uuidString: id) == nil { throw .server(status: 400, code: "bad_id") }
    }

    // MARK: subscriptions

    /// Subscribes to an address (https or webcal); the server fetches it at once. Returns the new calendar's id.
    public func subscribeCalendar(url: String, name: String?) async throws(APIError) -> String {
        struct Body: Encodable { var url: String; var name: String? }
        let r: CreatedCalendar = try await send("POST", "calendars/subscriptions", body: Body(url: url, name: name))
        return r.calendarId
    }

    public func calendarSubscription(_ calendarId: String) async throws(APIError) -> CalSubscription {
        try checked(calendarId)
        return try await send("GET", "calendars/\(calendarId)/subscription")
    }

    public func setSubscriptionRefresh(_ calendarId: String, minutes: Int) async throws(APIError) -> CalSubscription {
        try checked(calendarId)
        return try await send("PATCH", "calendars/\(calendarId)/subscription", body: ["refresh_min": minutes])
    }

    public func refreshSubscription(_ calendarId: String) async throws(APIError) -> CalSubscription {
        try checked(calendarId)
        return try await send("POST", "calendars/\(calendarId)/subscription/refresh")
    }

    // MARK: holidays

    public func holidayRegions() async throws(APIError) -> [HolidayRegion] { try await send("GET", "calendars/holidays/regions") }

    public func addHolidays(region: String) async throws(APIError) -> String {
        let r: CreatedCalendar = try await send("POST", "calendars/holidays", body: ["region": region])
        return r.calendarId
    }

    // MARK: CalDAV

    /// Signs in to a CalDAV account; the password goes in this request only and is never kept here.
    public func caldavSignIn(url: String, username: String, password: String) async throws(APIError) -> CalDavAccount {
        try await send("POST", "calendars/caldav/accounts", body: ["url": url, "username": username, "password": password])
    }

    public func caldavAccounts() async throws(APIError) -> [CalDavAccount] { try await send("GET", "calendars/caldav/accounts") }

    public func caldavRemote(_ accountId: String) async throws(APIError) -> [CalDavRemote] {
        try checked(accountId)
        return try await send("GET", "calendars/caldav/accounts/\(accountId)/remote")
    }

    /// Connects one calendar of the account; returns the new calendar's id.
    public func caldavConnect(_ accountId: String, remote: CalDavRemote) async throws(APIError) -> String {
        try checked(accountId)
        struct Body: Encodable { var url: String; var name: String?; var color: String? }
        let r: CreatedCalendar = try await send("POST", "calendars/caldav/accounts/\(accountId)/calendars",
                                                body: Body(url: remote.url, name: remote.name, color: remote.color))
        return r.calendarId
    }

    public func caldavSetPassword(_ accountId: String, password: String) async throws(APIError) {
        try checked(accountId)
        let _: Empty = try await send("PATCH", "calendars/caldav/accounts/\(accountId)", body: ["password": password])
    }

    /// Its calendars go to the trash in remio; nothing is deleted on the CalDAV server.
    public func caldavDisconnect(_ accountId: String) async throws(APIError) {
        try checked(accountId)
        let _: Empty = try await send("DELETE", "calendars/caldav/accounts/\(accountId)")
    }

    public func caldavState(_ calendarId: String) async throws(APIError) -> CalDavState {
        try checked(calendarId)
        return try await send("GET", "calendars/\(calendarId)/caldav")
    }

    public func caldavSync(_ calendarId: String) async throws(APIError) {
        try checked(calendarId)
        let _: Empty = try await send("POST", "calendars/\(calendarId)/caldav/sync")
    }

    // MARK: attendees

    public func invitations() async throws(APIError) -> Invitations {
        try await send("GET", "calendar/invitations")
    }

    public func eventAttendees(_ calendarId: String, eventId: String) async throws(APIError) -> EventAttendees {
        try checked(calendarId, eventId)
        return try await send("GET", "calendars/\(calendarId)/events/\(eventId)/attendees")
    }
}

/// The text key of an error code of these endpoints: the server prefixes some (`feed_timeout`, `caldav_auth`).
public func calSourceErrorKey(_ code: String) -> String {
    for p in ["feed_", "caldav_"] where code.hasPrefix(p) { return String(code.dropFirst(p.count)) }
    return code
}
