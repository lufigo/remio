import CalCore
import Foundation

// The calendar module (D-089 to D-103): records to view models, wall-clock arithmetic and the occurrences cal-core
// expands. The same rules as `web/src/lib/calendar.ts` and `Calendar.kt` on Android, so the clients agree.

public enum CalRole: String, Sendable, Hashable {
    case owner, write, read, busy
    public var canEdit: Bool { self == .owner || self == .write }
    public static func of(_ s: String?) -> CalRole {
        switch s { case "owner": .owner; case "write": .write; case "busy": .busy; default: .read }
    }
}

public struct CalAlarms: Sendable, Hashable {
    public var timed: [Int]
    public var allDay: [Int]
    public init(timed: [Int], allDay: [Int]) { self.timed = timed; self.allDay = allDay }
    public static let defaults = CalAlarms(timed: [-15], allDay: [-900])
}

public let calColors = ["#0071e3", "#1b8a3d", "#c46f00", "#8e3fc8", "#0e7c86", "#c0204a", "#5e5ce6", "#6b7785"]

public struct CalendarT: Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var color: String
    public var icon: String?
    public var position: String
    public var kind: String
    public var role: CalRole
    public var hidden: Bool
    public var notifyChanges: Bool
    public var defaultAlarms: CalAlarms
    public var memberId: String?
    public var shared: Bool
    /// Events come from outside only: a subscribed address or the holiday generator (D-093, D-104).
    public var readOnly: Bool
    public var syncedAt: String?
    public var syncError: String?
    public var refreshMin: Int?

    public init(id: String, name: String, color: String, icon: String?, position: String, kind: String, role: CalRole, hidden: Bool,
                notifyChanges: Bool, defaultAlarms: CalAlarms, memberId: String?, shared: Bool,
                syncedAt: String? = nil, syncError: String? = nil, refreshMin: Int? = nil) {
        self.id = id; self.name = name; self.color = color; self.icon = icon; self.position = position; self.kind = kind; self.role = role
        self.hidden = hidden; self.notifyChanges = notifyChanges; self.defaultAlarms = defaultAlarms; self.memberId = memberId; self.shared = shared
        readOnly = Self.readOnlyKinds.contains(kind)
        self.syncedAt = syncedAt; self.syncError = syncError; self.refreshMin = refreshMin
    }

    /// Kinds whose events only the server writes.
    public static let readOnlyKinds: Set<String> = ["subscription", "holidays"]
}

/// An invited user's answer (D-091).
public enum CalResponse: String, Sendable, Hashable, CaseIterable {
    case needsAction = "needs_action", accepted, tentative, declined
    public static func of(_ s: String?) -> CalResponse { s.flatMap(CalResponse.init(rawValue:)) ?? .needsAction }
}

/// A guest invited by e-mail (D-107): only the guest's page sets the response.
public struct Guest: Sendable, Hashable, Identifiable {
    public var id: String
    public var calendarId: String
    public var eventId: String
    public var email: String
    public var name: String?
    public var response: CalResponse
    public init(id: String, calendarId: String, eventId: String, email: String, name: String?, response: CalResponse) {
        self.id = id; self.calendarId = calendarId; self.eventId = eventId; self.email = email; self.name = name; self.response = response
    }
}

/// Live guests of an event, sorted by what the list shows (the name, else the address).
public func guestsOf(_ recs: [Rec], event eventId: String) -> [Guest] {
    recs.compactMap { r -> Guest? in
        guard r.entity == Entities.eventGuest, !r.isDeleted, r.str("event_id") == eventId, let email = r.str("email") else { return nil }
        let name = r.str("name").flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 }
        return Guest(id: r.id, calendarId: r.listId, eventId: eventId, email: email, name: name, response: .of(r.str("response")))
    }
    .sorted { ($0.name ?? $0.email).localizedLowercase < ($1.name ?? $1.email).localizedLowercase }
}

/// Whether the text looks like an address worth inviting; the server checks it properly.
public func looksLikeEmail(_ s: String) -> Bool {
    s.trimmingCharacters(in: .whitespaces).wholeMatch(of: /[^\s@]+@[^\s@]+\.[^\s@]+/) != nil
}

/// My invitation to someone's event (D-091): the row lives in the organizer's calendar.
public struct Invite: Sendable, Hashable, Identifiable {
    public var id: String
    public var eventId: String
    public var calendarId: String
    public var response: CalResponse
    public var displayCalendarId: String?
    public init(id: String, eventId: String, calendarId: String, response: CalResponse, displayCalendarId: String?) {
        self.id = id; self.eventId = eventId; self.calendarId = calendarId; self.response = response; self.displayCalendarId = displayCalendarId
    }
}

/// Where an invited event shows: the attendee's chosen calendar (colour, hiding) and the invitation itself.
public struct InvitedAt: Sendable, Hashable {
    public var cal: CalendarT
    public var invite: Invite
    public init(cal: CalendarT, invite: Invite) { self.cal = cal; self.invite = invite }
}

public struct EventT: Sendable, Hashable, Identifiable {
    public var id: String
    public var calendarId: String
    public var uid: String
    public var seriesId: String?
    public var recurrenceId: String?
    public var splitFrom: String?
    public var title: String
    public var location: String?
    public var notes: String
    public var url: String?
    public var conferenceUrl: String?
    public var start: String
    public var startTz: String?
    public var end: String
    public var endTz: String?
    public var rrule: String?
    public var rdates: [String]
    public var exdates: [String]
    public var status: String
    public var transparency: String
    public var color: String?
    public var isPrivate: Bool
    public var travelMin: Int?
    public var busy: Bool
    /// Invited users may change the event (the series' setting, D-091).
    public var attendeesEdit: Bool
}

/// One occurrence on screen: instants as dates, all-day ones also as local dates in `start` and `end`.
public struct Occ: Sendable, Hashable, Identifiable {
    public var key: String
    public var ev: EventT
    public var master: EventT
    public var recurrenceId: String?
    public var recurring: Bool
    public var start: String
    public var startTz: String?
    public var end: String
    public var endTz: String?
    public var allDay: Bool
    public var startAt: Date
    public var endAt: Date
    public var cal: CalendarT
    /// Set when I am invited to this event.
    public var invite: Invite?
    public var id: String { key }
}

public struct EventAlarm: Sendable, Hashable, Identifiable {
    public var id: String
    public var calendarId: String
    public var eventId: String
    public var offsetMin: Int?
    public var at: String?
    public var urgent: Bool
}

extension Rec {
    func v(_ n: String) -> JSONValue? { if let x = fields[n]?.v, x != .null { x } else { nil } }
    func str(_ n: String) -> String? { v(n)?.string }
    func flag(_ n: String) -> Bool { v(n)?.bool == true }
    func strs(_ n: String) -> [String] { if case .array(let a) = v(n) { a.compactMap(\.string) } else { [] } }
}

private func ints(_ v: JSONValue?) -> [Int] { if case .array(let a) = v { a.compactMap(\.int) } else { [] } }

public func toCalendar(_ r: Rec, mine: Rec?, members: Int) -> CalendarT {
    var alarms = CalAlarms.defaults
    if case .object(let o) = mine?.v("default_alarms") { alarms = CalAlarms(timed: ints(o["timed"]), allDay: ints(o["all_day"])) }
    let color = [mine?.str("color"), r.str("color")].compactMap { $0 }.first { !$0.isEmpty } ?? calColors[0]
    return CalendarT(
        id: r.id, name: r.str("name") ?? "", color: color, icon: r.str("icon"), position: r.str("position") ?? "", kind: r.str("kind") ?? "local",
        role: .of(mine?.str("role")), hidden: mine?.flag("hidden") == true, notifyChanges: mine?.flag("notify_changes") == true,
        defaultAlarms: alarms, memberId: mine?.id, shared: members > 1,
        syncedAt: r.str("synced_at"), syncError: r.str("sync_error"), refreshMin: r.v("refresh_min")?.int)
}

/// An override has only the fields it changed (D-101): the rest comes from its master.
private let seriesOnly: Set<String> = ["uid", "series_id", "recurrence_id", "split_from", "rrule", "rdates", "exdates"]

public func toEvent(_ r: Rec, master: Rec? = nil) -> EventT {
    var m = r
    if let master { m.fields = master.fields.filter { !seriesOnly.contains($0.key) }.merging(r.fields) { _, b in b } }
    let status = m.str("status")
    return EventT(
        id: r.id, calendarId: r.listId, uid: m.str("uid") ?? "", seriesId: m.str("series_id"), recurrenceId: m.str("recurrence_id"),
        splitFrom: m.str("split_from"), title: m.str("title") ?? "", location: m.str("location"), notes: m.str("notes") ?? "",
        url: m.str("url"), conferenceUrl: m.str("conference_url"),
        start: m.str("start") ?? "", startTz: m.str("start_tz"), end: m.str("end") ?? "", endTz: m.str("end_tz"),
        rrule: m.str("rrule"), rdates: m.strs("rdates"), exdates: m.strs("exdates"),
        status: status == "tentative" || status == "cancelled" ? status! : "confirmed",
        transparency: m.str("transparency") == "free" ? "free" : "busy", color: m.str("color"), isPrivate: m.flag("private"),
        travelMin: m.v("travel_min")?.int, busy: r.busy || master?.busy == true,
        attendeesEdit: (master ?? r).flag("attendees_can_edit"))
}

public func toAlarm(_ r: Rec) -> EventAlarm {
    EventAlarm(id: r.id, calendarId: r.listId, eventId: r.str("event_id") ?? "", offsetMin: r.v("offset_min")?.int, at: r.str("at"), urgent: r.flag("urgent"))
}

// MARK: wall-clock arithmetic on wire values ("YYYY-MM-DD" or "YYYY-MM-DDTHH:MM[:SS]"), zone-free

private let gregorianUTC: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "UTC")!
    return c
}()

public func isAllDay(_ w: String) -> Bool { w.count == 10 }

/// The parts of a wall time (seconds dropped above the minute when missing).
public func wallParts(_ w: String) -> DateComponents {
    let s = Array(w.utf8)
    func n(_ a: Int, _ b: Int) -> Int { b <= s.count ? Int(String(decoding: s[a..<b], as: UTF8.self)) ?? 0 : 0 }
    var c = DateComponents(year: n(0, 4), month: n(5, 7), day: n(8, 10))
    if s.count >= 16 { c.hour = n(11, 13); c.minute = n(14, 16); c.second = s.count >= 19 ? n(17, 19) : 0 }
    else { c.hour = 0; c.minute = 0; c.second = 0 }
    return c
}

/// A wall time as a date on a zone-free (UTC) axis, for differences and shifts only.
private func naive(_ w: String) -> Date { gregorianUTC.date(from: wallParts(w)) ?? Date(timeIntervalSince1970: 0) }

public func formatWall(_ d: Date, dateOnly: Bool) -> String {
    let c = gregorianUTC.dateComponents([.year, .month, .day, .hour, .minute], from: d)
    let day = String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    return dateOnly ? day : day + String(format: "T%02d:%02d", c.hour!, c.minute!)
}

/// Minutes between two wall times (b - a).
public func wallDiff(_ a: String, _ b: String) -> Int { Int((naive(b).timeIntervalSince(naive(a)) / 60).rounded(.down)) }
public func shiftWall(_ w: String, _ minutes: Int) -> String { formatWall(naive(w).addingTimeInterval(TimeInterval(minutes * 60)), dateOnly: isAllDay(w)) }
public func addDays(_ d: String, _ n: Int) -> String { shiftWall(String(d.prefix(10)), n * 1440) }
public func daysBetween(_ a: String, _ b: String) -> Int { wallDiff(String(a.prefix(10)), String(b.prefix(10))) / 1440 }

/// The local date of an instant in a zone.
public func localDate(_ d: Date, _ zone: TimeZone = .current) -> String {
    var c = Calendar(identifier: .gregorian); c.timeZone = zone
    let x = c.dateComponents([.year, .month, .day], from: d)
    return String(format: "%04d-%02d-%02d", x.year!, x.month!, x.day!)
}

/// The wall time of an instant in a zone (nil: the device's, for floating times).
public func wallIn(_ d: Date, _ tz: String?, device: TimeZone = .current) -> String {
    var c = Calendar(identifier: .gregorian); c.timeZone = tz.flatMap(TimeZone.init(identifier:)) ?? device
    let x = c.dateComponents([.year, .month, .day, .hour, .minute], from: d)
    return String(format: "%04d-%02d-%02dT%02d:%02d", x.year!, x.month!, x.day!, x.hour!, x.minute!)
}

/// The instant of a wall time in a zone, or in the device's for floating times and dates.
public func instantOf(_ w: String, _ tz: String?, device: TimeZone = .current) -> Date {
    var c = Calendar(identifier: .gregorian); c.timeZone = tz.flatMap(TimeZone.init(identifier:)) ?? device
    return c.date(from: wallParts(w)) ?? Date(timeIntervalSince1970: 0)
}

/// ISO weekday 1 (Monday) to 7.
public func weekday(_ d: String) -> Int { let w = gregorianUTC.component(.weekday, from: naive(String(d.prefix(10)))); return w == 1 ? 7 : w - 1 }
public func weekStart(_ d: String, first: Int) -> String { addDays(d, -((weekday(d) - first + 7) % 7)) }

// MARK: occurrences

private final class ExpandCache: @unchecked Sendable {
    private let lock = NSLock()
    private var map: [String: (sig: String, occ: [OccurrenceOut])] = [:]
    func get(_ k: String, _ sig: String) -> [OccurrenceOut]? { lock.withLock { map[k].flatMap { $0.sig == sig ? $0.occ : nil } } }
    func put(_ k: String, _ sig: String, _ occ: [OccurrenceOut]) {
        lock.withLock {
            if map.count > 5000 { map.removeAll(keepingCapacity: true) }
            map[k] = (sig, occ)
        }
    }
}
private let cache = ExpandCache()

private func sig(_ rs: [Rec]) -> String {
    rs.map { r in "\(r.id):\(r.fields.keys.sorted().map { r.fields[$0]!.hlc }.joined(separator: ",")):\(r.deleted ?? ""):\(r.restored ?? "")" }.joined(separator: "|")
}

private func utc(_ d: Date) -> String {
    let c = gregorianUTC.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date(timeIntervalSince1970: d.timeIntervalSince1970.rounded(.down)))
    return String(format: "%04d-%02d-%02dT%02d:%02d:%02dZ", c.year!, c.month!, c.day!, c.hour!, c.minute!, c.second!)
}
/// cal-core's instants: `YYYY-MM-DDTHH:MM:SSZ`.
private func parseUTC(_ s: String) -> Date { gregorianUTC.date(from: wallParts(String(s.prefix(19)))) ?? Date(timeIntervalSince1970: 0) }

/// Every visible occurrence between two instants. Masters expand in cal-core with their live overrides; an override
/// whose master is gone shows on its own. Cancelled occurrences and calendars hidden by the member are left out.
/// `invited` adds events of calendars I am not a member of, by event (series) id: they show in the calendar given.
public func occurrences(_ events: [Rec], cals: [String: CalendarT], from: Date, to: Date, device: TimeZone = .current,
                        invited: [String: InvitedAt] = [:]) -> [Occ] {
    func inv(_ r: Rec) -> InvitedAt? { invited.isEmpty ? nil : invited[r.str("series_id") ?? r.id] }
    let live = events.filter { $0.entity == Entities.event && !$0.isDeleted && (cals[$0.listId] != nil || inv($0) != nil) }
    var byId: [String: Rec] = [:]
    for e in events where e.entity == Entities.event { byId[e.id] = e }
    var overrides: [String: [Rec]] = [:]
    for r in live { if let s = r.str("series_id") { overrides[s, default: []].append(r) } }
    let f = utc(from), t = utc(to), tz = device.identifier
    var out: [Occ] = []
    for r in live {
        let sid = r.str("series_id")
        if let sid, byId[sid] != nil { continue } // expanded with its master, or in the trash with it
        let at = inv(r)
        guard let cal = cals[r.listId] ?? at?.cal, !cal.hidden else { continue }
        let ovs = sid != nil ? [] : overrides[r.id] ?? []
        let key = "\(r.id)@\(f)@\(t)@\(tz)", sg = sig([r] + ovs)
        let m = toEvent(r)
        let got: [OccurrenceOut]
        if let hit = cache.get(key, sg) { got = hit } else {
            let input = ExpandIn(
                series: SeriesIn(start: m.start, startTz: m.startTz, end: m.end, endTz: m.endTz,
                                 rrule: sid != nil ? nil : m.rrule, rdates: sid != nil ? [] : m.rdates, exdates: sid != nil ? [] : m.exdates),
                overrides: ovs.map { o in
                    OverrideIn(id: o.id, recurrenceId: o.str("recurrence_id") ?? "", start: o.str("start") ?? m.start,
                               startTz: o.fields["start_tz"] != nil ? o.str("start_tz") : m.startTz,
                               end: o.str("end") ?? m.end, endTz: o.fields["end_tz"] != nil ? o.str("end_tz") : m.endTz)
                },
                from: f, to: t, viewerTz: tz, limit: 2000)
            // a record cal-core cannot read stays out of the view instead of breaking it
            got = (try? expand(input: input).occurrences) ?? []
            cache.put(key, sg, got)
        }
        let recurring = sid == nil && (m.rrule != nil || !m.rdates.isEmpty)
        for o in got {
            let ev = o.overrideId.flatMap { id in ovs.first { $0.id == id } }.map { toEvent($0, master: r) } ?? m
            if ev.status == "cancelled" { continue }
            out.append(Occ(key: "\(r.id)/\(o.recurrenceId)", ev: ev, master: m, recurrenceId: recurring ? o.recurrenceId : nil, recurring: recurring,
                           start: o.start, startTz: o.startTz, end: o.end, endTz: o.endTz, allDay: isAllDay(o.start),
                           startAt: parseUTC(o.startUtc), endAt: parseUTC(o.endUtc), cal: cal, invite: at?.invite))
        }
    }
    return out.sorted { a, b in
        if a.startAt != b.startAt { return a.startAt < b.startAt }
        if a.endAt != b.endAt { return a.endAt > b.endAt }
        return a.key < b.key
    }
}

/// The local dates an occurrence covers (all-day: start to the exclusive end; timed: every day it touches).
public func daysOf(_ o: Occ, device: TimeZone = .current) -> (String, String) {
    if o.allDay { let last = addDays(o.end, -1); return (o.start, last < o.start ? o.start : last) }
    return (localDate(o.startAt, device), localDate(max(o.startAt, o.endAt.addingTimeInterval(-0.001)), device))
}

public struct Placed<T> {
    public var item: T
    public var col: Int
    public var cols: Int
}

/// Side-by-side columns for overlapping timed events of one day: each gets its column and the cluster's width.
public func layoutDay<T>(_ items: [T], start: (T) -> Date, end: (T) -> Date) -> [Placed<T>] {
    let sorted = items.sorted { start($0) != start($1) ? start($0) < start($1) : end($0) > end($1) }
    var out: [Placed<T>] = [], cluster: [Placed<T>] = [], ends: [Date] = []
    var clusterEnd = Date.distantPast
    func flush() { for i in cluster.indices { cluster[i].cols = ends.count }; out += cluster; cluster = []; ends = [] }
    for item in sorted {
        let e = max(end(item), start(item).addingTimeInterval(15 * 60)) // a zero-length event still takes room
        if start(item) >= clusterEnd { flush(); clusterEnd = .distantPast }
        var col = ends.firstIndex { $0 <= start(item) } ?? -1
        if col < 0 { col = ends.count; ends.append(e) } else { ends[col] = e }
        cluster.append(Placed(item: item, col: col, cols: 0))
        clusterEnd = max(clusterEnd, e)
    }
    flush()
    return out
}

// MARK: repeat rules: the presets the editor offers; anything else shows as its cal-core description

public enum EventRepeat: String, CaseIterable, Sendable { case none, daily, weekdays, weekly, biweekly, monthly, yearly, custom }
private let byday = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
private func ruleParts(_ rrule: String) -> [String: String] {
    var out: [String: String] = [:]
    for p in rrule.split(separator: ";") where p.contains("=") {
        let kv = p.split(separator: "=", maxSplits: 1)
        out[String(kv[0])] = String(kv[1])
    }
    return out
}

public func rulePreset(_ rrule: String?) -> EventRepeat {
    guard let rrule, !rrule.isEmpty else { return .none }
    let p = ruleParts(rrule)
    let known: Set<String> = ["FREQ", "INTERVAL", "BYDAY", "UNTIL", "COUNT", "WKST", "BYMONTHDAY", "BYMONTH"]
    if p.keys.contains(where: { !known.contains($0) }) { return .custom }
    let iv = p["INTERVAL"] ?? "1", by = p["BYDAY"]
    switch p["FREQ"] {
    case "DAILY" where iv == "1" && by == nil: return .daily
    case "WEEKLY" where iv == "1" && by == "MO,TU,WE,TH,FR": return .weekdays
    case "WEEKLY" where by == nil || !by!.contains(","): return iv == "1" ? .weekly : iv == "2" ? .biweekly : .custom
    case "MONTHLY" where iv == "1" && by == nil: return .monthly
    case "YEARLY" where iv == "1" && by == nil: return .yearly
    default: return .custom
    }
}

/// The rule for a preset, keeping the end (UNTIL or COUNT) of the old rule.
public func presetRule(_ p: EventRepeat, start: String, old: String?) -> String? {
    if p == .custom { return old }
    let end = (old ?? "").split(separator: ";").map(String.init).filter { $0.hasPrefix("UNTIL=") || $0.hasPrefix("COUNT=") }
    let day = byday[weekday(start) - 1]
    let base: String
    switch p {
    case .daily: base = "FREQ=DAILY"
    case .weekdays: base = "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
    case .weekly: base = "FREQ=WEEKLY;BYDAY=\(day)"
    case .biweekly: base = "FREQ=WEEKLY;INTERVAL=2;BYDAY=\(day)"
    case .monthly: base = "FREQ=MONTHLY"
    case .yearly: base = "FREQ=YEARLY"
    default: return nil
    }
    return ([base] + end).joined(separator: ";")
}

public enum RuleEnd: Hashable, Sendable { case never, until(String), count(Int) }

public func ruleEnd(_ rrule: String?) -> RuleEnd {
    let p = ruleParts(rrule ?? "")
    if let u = p["UNTIL"], u.count >= 8 {
        let s = Array(u)
        return .until("\(String(s[0..<4]))-\(String(s[4..<6]))-\(String(s[6..<8]))")
    }
    if let c = p["COUNT"].flatMap(Int.init) { return .count(c) }
    return .never
}

/// The rule with a new end. UNTIL follows RFC 5545: a date for all-day series, UTC for zoned ones (the end of that day
/// in the series' zone), local time for floating ones.
public func withEnd(_ rrule: String, _ end: RuleEnd, start: String, startTz: String?) -> String {
    var ps = rrule.split(separator: ";").map(String.init).filter { !$0.hasPrefix("UNTIL=") && !$0.hasPrefix("COUNT=") }
    switch end {
    case .count(let n): ps.append("COUNT=\(max(1, n))")
    case .until(let d): ps.append("UNTIL=\(untilValue("\(d)T23:59:59", start: start, startTz: startTz))")
    case .never: break
    }
    return ps.joined(separator: ";")
}

/// UNTIL for the last moment that may still start an occurrence, given as a wall time in the series' zone.
public func untilValue(_ wall: String, start: String, startTz: String?) -> String {
    func compact(_ w: String) -> String { w.replacingOccurrences(of: "-", with: "").replacingOccurrences(of: ":", with: "") }
    if isAllDay(start) { return compact(String(wall.prefix(10))) }
    let w = wall.count == 16 ? wall + ":00" : wall
    guard let startTz else { return compact(w) }
    let at = instantOf(w, startTz)
    let c = gregorianUTC.dateComponents([.year, .month, .day, .hour, .minute, .second], from: at)
    return String(format: "%04d%02d%02dT%02d%02d%02dZ", c.year!, c.month!, c.day!, c.hour!, c.minute!, c.second!)
}

/// The record fields of a new event, with the times in the device's zone (or as dates when all-day).
public func newEventFields(title: String, start: String, end: String, allDay: Bool, tz: String = TimeZone.current.identifier) -> Patch {
    let zone: JSONValue = allDay ? .null : .string(tz)
    return [
        "uid": .string(UUID().uuidString.lowercased() + "@remio"), "title": .string(title), "notes": .string(""),
        "start": .string(start), "start_tz": zone, "end": .string(end), "end_tz": zone, "rdates": .array([]), "exdates": .array([]),
        "status": .string("confirmed"), "transparency": .string(allDay ? "free" : "busy"), "private": .bool(false),
    ]
}

/// The occurrence a selection points at: the event (master) id and, in a series, the recurrence id.
public func findOcc(_ events: [Rec], cals: [String: CalendarT], id: String, rid: String?, device: TimeZone = .current,
                    invited: [String: InvitedAt] = [:]) -> Occ? {
    guard let m = events.first(where: { $0.entity == Entities.event && $0.id == id }), !m.isDeleted else { return nil }
    let ov = rid.flatMap { r in events.first { !$0.isDeleted && $0.str("series_id") == id && $0.str("recurrence_id").map { wallDiff($0, r) == 0 } == true } }
    guard let at = ov?.str("start") ?? rid ?? m.str("start") else { return nil }
    let c = instantOf(at, nil, device: device), day: TimeInterval = 86_400
    let len = TimeInterval(max(0, wallDiff(m.str("start") ?? at, m.str("end") ?? at)) * 60)
    let visible = cals.mapValues { var x = $0; x.hidden = false; return x }
    let shown = invited.mapValues { var x = $0; x.cal.hidden = false; return x }
    let found = occurrences([m] + (ov.map { [$0] } ?? []), cals: visible, from: c.addingTimeInterval(-3 * day), to: c.addingTimeInterval(3 * day + len),
                            device: device, invited: shown)
    return found.first { o in
        guard let rid else { return true }
        return o.recurrenceId.map { wallDiff($0, rid) == 0 } == true
    }
}

// MARK: what the calendar screens read

/// Calendars in their order, the event and alarm records, who I am. Rebuilt after every local write.
public struct CalData: Sendable, Equatable {
    public var userId: String
    public var calendars: [CalendarT]
    /// Event records of live calendars and of events I am invited to, trashed ones too (an override needs its master's state).
    public var events: [Rec]
    public var alarms: [EventAlarm]
    /// Live links (D-101): `converted` between a task and an event, shown in both details.
    public var links: [Rec]
    /// Attendee rows (D-091), trashed ones too: inviting again restores the old row.
    public var attendees: [Rec]
    /// Guests by e-mail of the events here (D-107).
    public var guestRecs: [Rec]
    public var calMap: [String: CalendarT]
    /// My invitations by event id.
    public var invites: [String: Invite]
    /// Where invited events show, declined ones left out (the views).
    public var invited: [String: InvitedAt]
    /// The same with declined ones too (the detail, opened from the list of invitations).
    public var invitedAll: [String: InvitedAt]

    public static let empty = CalData(userId: "", calendars: [], events: [], alarms: [])

    public init(userId: String, calendars: [CalendarT], events: [Rec], alarms: [EventAlarm], links: [Rec] = [], attendees: [Rec] = [], guests: [Rec] = []) {
        self.userId = userId; self.calendars = calendars; self.events = events; self.alarms = alarms; self.links = links; self.attendees = attendees
        self.guestRecs = guests
        calMap = Dictionary(calendars.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        invites = myInvites(attendees, userId: userId)
        invitedAll = [:]; invited = [:]
        let fallback = defaultCalendar ?? calendars.first
        for inv in invites.values {
            guard let c = inv.displayCalendarId.flatMap({ calMap[$0] }) ?? fallback else { continue }
            invitedAll[inv.eventId] = InvitedAt(cal: c, invite: inv)
            if inv.response != .declined { invited[inv.eventId] = InvitedAt(cal: c, invite: inv) }
        }
    }

    /// Where a new event goes: the first visible calendar the user may write to.
    public var defaultCalendar: CalendarT? { calendars.first { !$0.hidden && canEdit($0.id) } ?? calendars.first { canEdit($0.id) } }
    /// Events of a subscription or of holidays come only from outside (D-093, D-104), whatever the role.
    public func canEdit(_ calendarId: String) -> Bool { calMap[calendarId].map { !$0.readOnly && $0.role.canEdit } == true }
    /// Calendars a new or copied event may go to.
    public var writable: [CalendarT] { calendars.filter { canEdit($0.id) } }
    /// An occurrence: as a member by the calendar, as an invited guest only when the organizer lets attendees edit (D-091).
    public func canEditOcc(_ o: Occ) -> Bool {
        if o.ev.busy { return false }
        if calMap[o.master.calendarId] != nil { return canEdit(o.master.calendarId) }
        return o.invite != nil && o.master.attendeesEdit
    }
    /// A member of the event's calendar, not only an invited guest.
    public func isMember(_ o: Occ) -> Bool { calMap[o.master.calendarId] != nil }
    public func linked(_ type: String, _ id: String) -> [LinkEnd] { linksOf(links, type: type, id: id) }
    public func alarmsOf(_ eventId: String) -> [EventAlarm] { alarms.filter { $0.eventId == eventId }.sorted { ($0.offsetMin ?? 0) < ($1.offsetMin ?? 0) } }

    /// Occurrences of visible calendars and of accepted or open invitations.
    public func occurrences(from: Date, to: Date, device: TimeZone = .current) -> [Occ] {
        RemioCore.occurrences(events, cals: calMap, from: from, to: to, device: device, invited: invited)
    }
    /// The occurrence a selection points at, in hidden calendars and declined invitations too.
    public func find(id: String, rid: String?, device: TimeZone = .current) -> Occ? {
        findOcc(events, cals: calMap, id: id, rid: rid, device: device, invited: invitedAll)
    }
    /// Invitations still waiting for an answer, with their event, soonest first.
    public var pendingInvites: [(invite: Invite, event: EventT)] {
        var byId: [String: Rec] = [:]
        for e in events { byId[e.id] = e }
        return invites.values.filter { $0.response == .needsAction }
            .compactMap { i in byId[i.eventId].flatMap { $0.isDeleted ? nil : (i, toEvent($0)) } }
            .sorted { $0.1.start != $1.1.start ? $0.1.start < $1.1.start : $0.0.id < $1.0.id }
    }
    /// The attendee row of a user for an event (a trashed one too).
    public func attendeeRow(event eventId: String, user: String) -> Rec? {
        attendees.first { $0.str("event_id") == eventId && $0.str("user_id") == user && !$0.isDeleted }
            ?? attendees.first { $0.str("event_id") == eventId && $0.str("user_id") == user }
    }

    /// A signature of an event's attendee rows: it changes when someone is invited, removed or answers.
    public func guests(of eventId: String) -> [Guest] { guestsOf(guestRecs, event: eventId) }
    /// The guest row of an address, live or in the trash, to invite again.
    public func guestRow(event eventId: String, email: String) -> Rec? {
        guestRecs.first { $0.str("event_id") == eventId && $0.str("email") == email }
    }

    public func attendeesSignature(event eventId: String) -> String {
        attendees.filter { $0.str("event_id") == eventId }
            .map { "\($0.id)\($0.isDeleted)\($0.str("response") ?? "")" }.sorted().joined(separator: ",")
    }

    public static func == (a: CalData, b: CalData) -> Bool {
        a.userId == b.userId && a.calendars == b.calendars && a.events == b.events && a.alarms == b.alarms && a.links == b.links && a.attendees == b.attendees
    }

    public init(records recs: [Rec], userId: String) {
        let members = recs.filter { $0.entity == Entities.calendarMember && !$0.isDeleted }
        var mine: [String: Rec] = [:], counts: [String: Int] = [:]
        for m in members {
            counts[m.listId, default: 0] += 1
            if m.str("user_id") == userId { mine[m.listId] = m }
        }
        let cals = recs.filter { $0.entity == Entities.calendar && !$0.isDeleted }.map { toCalendar($0, mine: mine[$0.id], members: counts[$0.id] ?? 1) }
        func pos(_ c: CalendarT) -> String { mine[c.id]?.str("position") ?? c.position }
        let sorted = cals.sorted { a, b in
            if (a.role == .owner) != (b.role == .owner) { return a.role == .owner }
            if pos(a) != pos(b) { return pos(a) < pos(b) }
            return a.id < b.id
        }
        let live = Set(sorted.map(\.id))
        let attendees = recs.filter { $0.entity == Entities.eventAttendee }
        let invitedIds = Set(myInvites(attendees, userId: userId).keys)
        func keep(_ r: Rec) -> Bool { live.contains(r.listId) || invitedIds.contains(r.id) || r.str("series_id").map(invitedIds.contains) == true }
        self.init(userId: userId, calendars: sorted,
                  events: recs.filter { $0.entity == Entities.event && keep($0) },
                  alarms: recs.filter { $0.entity == Entities.eventAlarm && !$0.isDeleted && (live.contains($0.listId) || $0.str("event_id").map(invitedIds.contains) == true) }.map(toAlarm),
                  links: recs.filter { $0.entity == Entities.link && !$0.isDeleted },
                  attendees: attendees,
                  guests: recs.filter { $0.entity == Entities.eventGuest && (live.contains($0.listId) || $0.str("event_id").map(invitedIds.contains) == true) })
    }
}

/// My invitations: the live attendee rows with my user id, by event.
func myInvites(_ attendees: [Rec], userId: String) -> [String: Invite] {
    var out: [String: Invite] = [:]
    guard !userId.isEmpty else { return out }
    for r in attendees where !r.isDeleted && r.str("user_id") == userId {
        guard let ev = r.str("event_id") else { continue }
        out[ev] = Invite(id: r.id, eventId: ev, calendarId: r.listId, response: .of(r.str("response")), displayCalendarId: r.str("display_calendar_id"))
    }
    return out
}

/// Where the edited occurrence is now: a split moves it to the new series, a moved series moves its recurrence id.
public func followEdit(_ o: Occ, patch: Patch, edits: [Edit], scope: SeriesScope?) -> (id: String, rid: String?) {
    if let split = edits.first(where: { $0.fields["split_from"]?.string == o.master.id }) { return (split.id, split.fields["start"]?.string) }
    let d = patch["start"]?.string.map { wallDiff(o.start, $0) } ?? 0
    if o.recurring, scope == .all, d != 0, let rid = o.recurrenceId { return (o.master.id, shiftWall(rid, d)) }
    return (o.master.id, o.recurrenceId)
}

/// A rule in words (cal-core), for rules the editor's presets do not cover; nil when cal-core cannot read it.
public func describeRule(_ rule: String, start: String, startTz: String?, lang: String) -> String? {
    try? describe(rule: rule, start: start, startTz: startTz, lang: lang)
}
