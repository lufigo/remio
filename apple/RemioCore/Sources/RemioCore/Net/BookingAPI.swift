import Foundation

// Free time and booking pages (D-108): the user's working hours, meeting types with a public link, requests to approve,
// and other people's busy time for "Find a Time". All REST, like the web; nothing here is synced.

/// Working ranges by ISO weekday ("1" Monday … "7" Sunday), each `["09:00", "17:00"]`.
public typealias WeekHours = [String: [[String]]]

public struct Availability: Codable, Hashable, Sendable {
    public var enabled: Bool
    /// `nobody` or `instance` (people on this server see when I am busy).
    public var visibility: String
    public var calendarIds: [String]
    public var hours: WeekHours
    /// Nil until the user saved free time once.
    public var timezone: String?
    /// Whether the admin lets people share busy time at all.
    public var freeBusyAllowed: Bool
    enum CodingKeys: String, CodingKey {
        case enabled, visibility, hours, timezone
        case calendarIds = "calendar_ids", freeBusyAllowed = "free_busy_allowed"
    }
    public init(enabled: Bool, visibility: String, calendarIds: [String], hours: WeekHours, timezone: String?, freeBusyAllowed: Bool) {
        self.enabled = enabled; self.visibility = visibility; self.calendarIds = calendarIds; self.hours = hours
        self.timezone = timezone; self.freeBusyAllowed = freeBusyAllowed
    }
}

private struct AvailabilityBody: Encodable {
    var enabled: Bool, visibility: String, calendarIds: [String], hours: WeekHours, timezone: String
    enum CodingKeys: String, CodingKey { case enabled, visibility, hours, timezone, calendarIds = "calendar_ids" }
}

public struct BookingInfo: Codable, Hashable, Sendable {
    public var available: Bool
    public var typesMax: Int
    public var hostsMax: Int
    enum CodingKeys: String, CodingKey { case available, typesMax = "types_max", hostsMax = "hosts_max" }
}

public struct BookingQuestion: Codable, Hashable, Sendable, Identifiable {
    /// Nil for a new question: the server gives it one and keeps it, so earlier answers stay matched.
    public var id: String?
    public var label: String
    public var required: Bool
    public var long: Bool
    public init(id: String? = nil, label: String, required: Bool = false, long: Bool = false) {
        self.id = id; self.label = label; self.required = required; self.long = long
    }
}

public struct BookingHost: Codable, Hashable, Sendable, Identifiable {
    public var userId: String
    public var name: String
    /// `pending`, `accepted` or `declined`.
    public var status: String
    /// Only for my own row: the calendar the meetings go to.
    public var calendarId: String?
    public var id: String { userId }
    enum CodingKeys: String, CodingKey { case name, status, userId = "user_id", calendarId = "calendar_id" }
    public init(userId: String, name: String, status: String = "pending", calendarId: String? = nil) {
        self.userId = userId; self.name = name; self.status = status; self.calendarId = calendarId
    }
}

public struct BookingType: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var ownerId: String
    public var ownerName: String
    public var mine: Bool
    public var code: String
    /// The public page; relative (`/b/…`) when the server has no public address set.
    public var url: String
    public var title: String
    public var description: String
    public var durationMin: Int
    /// Only for the owner.
    public var calendarId: String?
    /// `none`, `video`, `place` or `phone`.
    public var locationKind: String
    public var location: String?
    /// `solo`, `collective` or `round_robin`.
    public var hostsMode: String
    /// Own hours of the type; nil follows the free time.
    public var hours: WeekHours?
    public var bufferMin: Int
    public var noticeMin: Int
    public var horizonDays: Int
    public var maxPerDay: Int?
    public var approval: Bool
    public var guestChanges: Bool
    public var changeNoticeMin: Int
    public var questions: [BookingQuestion]
    public var enabled: Bool
    public var hosts: [BookingHost]
    /// Whether guests can book now (a calendar to write to, hours, hosts that agreed).
    public var usable: Bool
    enum CodingKeys: String, CodingKey {
        case id, mine, code, url, title, description, location, hours, approval, questions, enabled, hosts, usable
        case ownerId = "owner_id", ownerName = "owner_name", durationMin = "duration_min", calendarId = "calendar_id"
        case locationKind = "location_kind", hostsMode = "hosts_mode", bufferMin = "buffer_min", noticeMin = "notice_min"
        case horizonDays = "horizon_days", maxPerDay = "max_per_day", guestChanges = "guest_changes", changeNoticeMin = "change_notice_min"
    }
}

/// What the type editor sends, every field; `timezone` only when creating (the server makes free time with it when
/// the user has none). Nil location, hours and limit are sent as null, so an edit can clear them.
public struct BookingTypeBody: Encodable, Hashable, Sendable {
    public var title: String
    public var description: String
    public var durationMin: Int
    public var calendarId: String
    public var locationKind: String
    public var location: String?
    public var hostsMode: String
    public var hosts: [String]
    public var hours: WeekHours?
    public var bufferMin: Int
    public var noticeMin: Int
    public var horizonDays: Int
    public var maxPerDay: Int?
    public var approval: Bool
    public var guestChanges: Bool
    public var changeNoticeMin: Int
    public var questions: [BookingQuestion]
    public var enabled: Bool
    public var timezone: String?

    public init(title: String, description: String = "", durationMin: Int = 30, calendarId: String, locationKind: String = "none",
                location: String? = nil, hostsMode: String = "solo", hosts: [String] = [], hours: WeekHours? = nil, bufferMin: Int = 0,
                noticeMin: Int = 1440, horizonDays: Int = 60, maxPerDay: Int? = nil, approval: Bool = false, guestChanges: Bool = true,
                changeNoticeMin: Int = 1440, questions: [BookingQuestion] = [], enabled: Bool = true, timezone: String? = nil) {
        self.title = title; self.description = description; self.durationMin = durationMin; self.calendarId = calendarId
        self.locationKind = locationKind; self.location = location; self.hostsMode = hostsMode; self.hosts = hosts; self.hours = hours
        self.bufferMin = bufferMin; self.noticeMin = noticeMin; self.horizonDays = horizonDays; self.maxPerDay = maxPerDay
        self.approval = approval; self.guestChanges = guestChanges; self.changeNoticeMin = changeNoticeMin; self.questions = questions
        self.enabled = enabled; self.timezone = timezone
    }

    /// The editor's copy of a type of mine.
    public init(_ t: BookingType) {
        self.init(title: t.title, description: t.description, durationMin: t.durationMin, calendarId: t.calendarId ?? "",
                  locationKind: t.locationKind, location: t.location, hostsMode: t.hostsMode, hosts: t.hosts.map(\.userId), hours: t.hours,
                  bufferMin: t.bufferMin, noticeMin: t.noticeMin, horizonDays: t.horizonDays, maxPerDay: t.maxPerDay, approval: t.approval,
                  guestChanges: t.guestChanges, changeNoticeMin: t.changeNoticeMin, questions: t.questions, enabled: t.enabled)
    }

    enum CodingKeys: String, CodingKey {
        case title, description, location, hosts, hours, approval, questions, enabled, timezone
        case durationMin = "duration_min", calendarId = "calendar_id", locationKind = "location_kind", hostsMode = "hosts_mode"
        case bufferMin = "buffer_min", noticeMin = "notice_min", horizonDays = "horizon_days", maxPerDay = "max_per_day"
        case guestChanges = "guest_changes", changeNoticeMin = "change_notice_min"
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(title, forKey: .title)
        try c.encode(description, forKey: .description)
        try c.encode(durationMin, forKey: .durationMin)
        try c.encode(calendarId, forKey: .calendarId)
        try c.encode(locationKind, forKey: .locationKind)
        try c.encode(location, forKey: .location) // null clears
        try c.encode(hostsMode, forKey: .hostsMode)
        try c.encode(hosts, forKey: .hosts)
        try c.encode(hours, forKey: .hours)
        try c.encode(bufferMin, forKey: .bufferMin)
        try c.encode(noticeMin, forKey: .noticeMin)
        try c.encode(horizonDays, forKey: .horizonDays)
        try c.encode(maxPerDay, forKey: .maxPerDay)
        try c.encode(approval, forKey: .approval)
        try c.encode(guestChanges, forKey: .guestChanges)
        try c.encode(changeNoticeMin, forKey: .changeNoticeMin)
        try c.encode(questions, forKey: .questions)
        try c.encode(enabled, forKey: .enabled)
        try c.encodeIfPresent(timezone, forKey: .timezone)
    }
}

public struct BookingAnswer: Codable, Hashable, Sendable {
    public var label: String
    public var answer: String
}

public struct Booking: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var typeId: String
    public var typeTitle: String
    public var hostId: String
    public var eventId: String?
    /// `pending`, `confirmed`, `declined`, `cancelled` or `proposed`.
    public var status: String
    public var start: String
    public var end: String
    public var guestName: String
    public var guestEmail: String
    public var guestTz: String
    public var answers: [BookingAnswer]
    enum CodingKeys: String, CodingKey {
        case id, status, start, end, answers
        case typeId = "type_id", typeTitle = "type_title", hostId = "host_id", eventId = "event_id"
        case guestName = "guest_name", guestEmail = "guest_email", guestTz = "guest_tz"
    }
    public var startAt: Date { isoDate(start) }
    public var endAt: Date { isoDate(end) }
}

public struct BusyBlock: Codable, Hashable, Sendable {
    public var start: String
    public var end: String
}

public struct FreeBusyUser: Codable, Hashable, Sendable {
    public var userId: String
    /// False when the person does not share busy time: they are left out of the suggestions.
    public var known: Bool
    public var busy: [BusyBlock]
    enum CodingKeys: String, CodingKey { case known, busy, userId = "user_id" }
}

public struct FreeBusy: Codable, Hashable, Sendable { public var users: [FreeBusyUser] }

private struct FreeBusyBody: Encodable {
    var userIds: [String], from: String, to: String, excludeEventId: String?
    enum CodingKeys: String, CodingKey { case from, to, userIds = "user_ids", excludeEventId = "exclude_event_id" }
}

private struct HostAnswerBody: Encodable {
    var accept: Bool, calendarId: String?
    enum CodingKeys: String, CodingKey { case accept, calendarId = "calendar_id" }
}

/// An ISO 8601 instant from the server, with or without fractions.
public func isoDate(_ s: String) -> Date {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f.date(from: s) ?? ISO8601DateFormatter().date(from: s) ?? Date(timeIntervalSince1970: 0)
}

/// An instant as the server takes it.
public func isoString(_ d: Date) -> String { ISO8601DateFormatter().string(from: d) }

/// The actions on a booking, one path each.
public enum BookingAction: String, Sendable { case approve, decline, propose, cancel }

extension APIClient {
    private func uuid(_ ids: String...) throws(APIError) {
        // never put an id that is not a UUID into a request path
        for id in ids where UUID(uuidString: id) == nil { throw .server(status: 400, code: "bad_id") }
    }

    public func availability() async throws(APIError) -> Availability { try await send("GET", "calendar/availability") }

    public func setAvailability(enabled: Bool, visibility: String, calendarIds: [String], hours: WeekHours, timezone: String) async throws(APIError) -> Availability {
        try await send("PUT", "calendar/availability",
                       body: AvailabilityBody(enabled: enabled, visibility: visibility, calendarIds: calendarIds, hours: hours, timezone: timezone))
    }

    public func freeBusy(userIds: [String], from: Date, to: Date, excludeEventId: String? = nil) async throws(APIError) -> FreeBusy {
        try await send("POST", "calendar/freebusy",
                       body: FreeBusyBody(userIds: userIds, from: isoString(from), to: isoString(to), excludeEventId: excludeEventId))
    }

    public func bookingInfo() async throws(APIError) -> BookingInfo { try await send("GET", "booking") }

    public func bookingTypes() async throws(APIError) -> [BookingType] { try await send("GET", "booking/types") }

    public func createBookingType(_ body: BookingTypeBody) async throws(APIError) -> BookingType {
        try await send("POST", "booking/types", body: body)
    }

    public func updateBookingType(_ id: String, _ body: BookingTypeBody) async throws(APIError) -> BookingType {
        try uuid(id)
        var b = body
        b.timezone = nil // only when creating
        return try await send("PATCH", "booking/types/\(id)", body: b)
    }

    public func deleteBookingType(_ id: String) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("DELETE", "booking/types/\(id)")
    }

    /// A new link; the old one stops working at once.
    public func newBookingCode(_ id: String) async throws(APIError) -> BookingType {
        try uuid(id)
        return try await send("POST", "booking/types/\(id)/code")
    }

    /// My answer to hosting another user's type; meetings go to `calendarId`.
    public func answerHost(_ id: String, accept: Bool, calendarId: String?) async throws(APIError) -> BookingType {
        try uuid(id)
        if let calendarId { try uuid(calendarId) }
        return try await send("POST", "booking/types/\(id)/answer", body: HostAnswerBody(accept: accept, calendarId: calendarId))
    }

    /// `pending`, `upcoming` or `past` (the last 90 days).
    public func bookings(scope: String) async throws(APIError) -> [Booking] {
        try await send("GET", "bookings", query: [URLQueryItem(name: "scope", value: scope)])
    }

    public func decideBooking(_ id: String, _ action: BookingAction) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("POST", "bookings/\(id)/\(action.rawValue)")
    }
}
