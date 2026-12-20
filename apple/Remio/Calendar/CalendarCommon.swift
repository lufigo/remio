import RemioCore
import SwiftUI

/// The calendar module's colour (D-089): red, as the web and Android.
let calendarColor = Color(hex: "#E5243B")

/// One occurrence picked on screen: the event (master) and, in a series, its recurrence.
struct OccRef: Hashable, Identifiable {
    let id: String
    let rid: String?
    init(_ o: Occ) { id = o.master.id; rid = o.recurrenceId }
    init(id: String, rid: String?) { self.id = id; self.rid = rid }
}

enum CalTab: String, CaseIterable, Identifiable {
    case agenda, day, week, month
    var id: String { rawValue }
    var title: LocalizedStringResource {
        switch self {
        case .agenda: "Agenda"
        case .day: "Day"
        case .week: "Week"
        case .month: "Month"
        }
    }
}

extension CalendarT {
    var tint: Color { Color(hex: color) }
}

/// Days as wire dates ("YYYY-MM-DD") in the device's zone, the way the views count them.
enum CalDay {
    static func today() -> String { localDate(Date()) }
    static func date(_ d: String) -> Date { instantOf(d, nil) }
    /// The week starts on the region's first day (D-101), as an ISO weekday.
    static var firstWeekday: Int { let f = Calendar.current.firstWeekday; return f == 1 ? 7 : f - 1 }
    static func monthStart(_ d: String) -> String { String(d.prefix(8)) + "01" }
    static func addMonths(_ d: String, _ n: Int) -> String {
        let c = Calendar(identifier: .gregorian)
        return localDate(c.date(byAdding: .month, value: n, to: date(monthStart(d))) ?? date(d))
    }
    /// The 42 days of a month's grid, from the week that holds its first day.
    static func monthGrid(_ d: String) -> [String] {
        let first = weekStart(monthStart(d), first: firstWeekday)
        return (0..<42).map { addDays(first, $0) }
    }
    static func week(_ d: String) -> [String] { let s = weekStart(d, first: firstWeekday); return (0..<7).map { addDays(s, $0) } }
}

/// Dates and times as the region writes them.
enum CalFormat {
    static func dayHeader(_ d: String) -> String { CalDay.date(d).formatted(.dateTime.weekday(.wide).day().month(.wide)) }
    static func shortDay(_ d: String) -> String { CalDay.date(d).formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated)) }
    static func month(_ d: String) -> String { CalDay.date(d).formatted(.dateTime.month(.wide).year()) }
    static func weekday(_ d: String) -> String { CalDay.date(d).formatted(.dateTime.weekday(.abbreviated)) }
    static func dayNumber(_ d: String) -> String { String(Int(d.suffix(2)) ?? 0) }
    static func time(_ t: Date) -> String { t.formatted(date: .omitted, time: .shortened) }

    /// "Mon 21 Dec, 9:00 – 9:30", or the days of an all-day event.
    static func when(_ o: Occ) -> String {
        if o.allDay {
            let last = addDays(o.end, -1)
            return last <= o.start ? dayHeader(o.start) : "\(shortDay(o.start)) – \(shortDay(last))"
        }
        let (a, b) = daysOf(o)
        if a == b { return "\(dayHeader(a)), \(time(o.startAt)) – \(time(o.endAt))" }
        return "\(shortDay(a)) \(time(o.startAt)) – \(shortDay(b)) \(time(o.endAt))"
    }

    /// An alarm as the editor offers it: "At time of event", "15 minutes before", "1 day before at 9:00". All-day
    /// events count from midnight of their day, as Android and the web.
    static func alarm(_ offset: Int, allDay: Bool) -> String {
        if allDay {
            let days = offset >= 0 ? 0 : (-offset + 1439) / 1440
            let m = days * 1440 + offset
            let at = String(format: "%d:%02d", m / 60, m % 60)
            return days == 0 ? String(localized: "On the day at \(at)") : String(localized: "\(days) days before at \(at)")
        }
        let m = -offset
        if m == 0 { return String(localized: "At time of event") }
        if m < 0 { return String(localized: "\(-m) minutes after") }
        if m % 1440 == 0 { return String(localized: "\(m / 1440) days before") }
        if m % 60 == 0 { return String(localized: "\(m / 60) hours before") }
        return String(localized: "\(m) minutes before")
    }

    /// A length such as travel time: "15 minutes", "1 hour, 30 minutes", in the region's language.
    static func duration(_ minutes: Int) -> String {
        Duration.seconds(minutes * 60).formatted(.units(allowed: [.hours, .minutes], width: .wide))
    }

    static func preset(_ p: EventRepeat) -> LocalizedStringResource {
        switch p {
        case .none: "Never"
        case .daily: "Every Day"
        case .weekdays: "Every Weekday"
        case .weekly: "Every Week"
        case .biweekly: "Every 2 Weeks"
        case .monthly: "Every Month"
        case .yearly: "Every Year"
        case .custom: "Custom"
        }
    }

    static func repeatLabel(_ e: EventT) -> String? {
        guard let rule = e.rrule, !rule.isEmpty else { return nil }
        let lang = Locale.current.language.languageCode?.identifier == "cs" ? "cs" : "en"
        return describeRule(rule, start: e.start, startTz: e.startTz, lang: lang) ?? rule
    }
}

let timedAlarms = [0, -5, -10, -15, -30, -60, -120, -1440, -2880]
let allDayAlarms = [540, -900, -2340, -9540]
let travelTimes = [5, 15, 30, 60, 90, 120]

/// A link the event carries, opened only as http or https with a host: a calendar shared or subscribed from someone else
/// may say anything there (D-091).
func safeWebURL(_ s: String?) -> URL? {
    guard let s = s?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty, s.count <= 2048,
          let c = URLComponents(string: s), let scheme = c.scheme?.lowercased(), scheme == "https" || scheme == "http",
          let host = c.host, !host.isEmpty, c.user == nil, c.password == nil else { return nil }
    return c.url
}

/// The place in Apple Maps.
func mapsURL(_ place: String) -> URL? {
    var c = URLComponents(string: "https://maps.apple.com/")
    c?.queryItems = [URLQueryItem(name: "q", value: place)]
    return c?.url
}

/// A calendar's colour as a small round mark; the name stays next to it, so nothing is told by colour alone (D-103).
struct CalDot: View {
    let color: Color
    var size: CGFloat = 10
    var body: some View { Circle().fill(color).frame(width: size, height: size).accessibilityHidden(true) }
}

extension Occ {
    var displayTitle: String {
        if ev.busy { return String(localized: "Busy") }
        return ev.title.isEmpty ? String(localized: "New Event") : ev.title
    }
    var tint: Color { ev.color.map { Color(hex: $0) } ?? cal.tint }
}

/// The occurrences of visible calendars that touch the days given (device zone).
func occurrences(_ cal: CalData, days: [String]) -> [Occ] {
    guard let first = days.first, let last = days.last else { return [] }
    return occurrences(cal.events, cals: cal.calMap, from: CalDay.date(first), to: CalDay.date(addDays(last, 1)))
}

/// Occurrences by the local days they cover.
func byDay(_ occs: [Occ], days: [String]) -> [String: [Occ]] {
    var out: [String: [Occ]] = [:]
    let set = Set(days)
    for o in occs {
        let (a, b) = daysOf(o)
        var d = a
        var guardCount = 0
        while d <= b && guardCount < 400 {
            if set.contains(d) { out[d, default: []].append(o) }
            d = addDays(d, 1); guardCount += 1
        }
    }
    return out
}

/// An event another screen asks the calendar to show: a search hit or an alarm opened.
typealias EventTarget = OccRef
