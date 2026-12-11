import RemioCore
import SwiftUI

extension Color {
    /// `#rrggbb` as lists store it; anything else falls back to the accent colour.
    init(hex: String?) {
        guard let hex, hex.hasPrefix("#"), hex.count == 7, let v = UInt32(hex.dropFirst(), radix: 16) else {
            self = .accentColor
            return
        }
        self = Color(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

extension Smart {
    var title: LocalizedStringResource {
        switch self {
        case .today: "Today"
        case .scheduled: "Scheduled"
        case .all: "All"
        case .urgent: "Urgent"
        case .done: "Completed"
        }
    }

    var symbol: String {
        switch self {
        case .today: "calendar"
        case .scheduled: "calendar.badge.clock"
        case .all: "tray.fill"
        case .urgent: "bell.badge.fill"
        case .done: "checkmark"
        }
    }

    /// The same colours as the web tiles (`SMART_COLOR`).
    var color: Color {
        switch self {
        case .today: Color(hex: "#0071e3")
        case .scheduled: Color(hex: "#b3261e")
        case .all: Color(hex: "#3a3a3c")
        case .urgent: Color(hex: "#d92b50")
        case .done: Color(hex: "#6b7785")
        }
    }
}

/// Where the middle column points: a smart list or one of the user's lists.
enum Destination: Hashable {
    case smart(Smart)
    case list(String)
    case trash
}

enum DateText {
    /// "Today", "Tomorrow", "Yesterday", else a short date; the year only when it is not this year.
    static func day(_ s: String, today: String) -> String {
        guard let d = Day(s), let t = Day(today) else { return s }
        switch d.epochDay - t.epochDay {
        case 0: return String(localized: "Today")
        case 1: return String(localized: "Tomorrow")
        case -1: return String(localized: "Yesterday")
        default:
            let style = d.year == t.year ? Date.FormatStyle().day().month(.abbreviated).weekday(.abbreviated)
                : Date.FormatStyle().day().month(.abbreviated).year()
            return d.date().formatted(style)
        }
    }

    /// `HH:MM` in the user's clock style.
    static func time(_ s: String) -> String {
        guard let date = timeDate(s) else { return s }
        return date.formatted(date: .omitted, time: .shortened)
    }

    static func timeDate(_ s: String) -> Date? {
        let p = s.split(separator: ":").compactMap { Int($0) }
        guard p.count == 2 else { return nil }
        return Calendar.current.date(from: DateComponents(year: 2000, month: 1, day: 1, hour: p[0], minute: p[1]))
    }

    static func hhmm(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    static func rule(_ r: RepeatRule?) -> String {
        guard let r else { return String(localized: "Never") }
        switch (r.freq, r.interval) {
        case ("day", 1): return String(localized: "Every day")
        case ("week", 1): return String(localized: "Every week")
        case ("month", 1): return String(localized: "Every month")
        case ("year", 1): return String(localized: "Every year")
        case ("day", let n): return String(localized: "Every \(n) days")
        case ("week", let n): return String(localized: "Every \(n) weeks")
        case ("month", let n): return String(localized: "Every \(n) months")
        default: return String(localized: "Every \(r.interval) years")
        }
    }
}
