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
    /// Light mode as in the design, dark mode brighter so the icons stand out on the dark panel.
    var color: Color {
        switch self {
        case .today: .adaptive(light: "#0071e3", dark: "#0a84ff")
        case .scheduled: .adaptive(light: "#b3261e", dark: "#ff453a")
        case .all: .adaptive(light: "#3a3a3c", dark: "#8e8e93")
        case .urgent: .adaptive(light: "#d92b50", dark: "#ff375f")
        case .done: .adaptive(light: "#6b7785", dark: "#98a2ae")
        }
    }
}

/// Where the middle column points: a smart list or one of the user's lists.
enum Destination: Hashable {
    case smart(Smart)
    case list(String)
    /// Open tasks with a tag of this name in any list (the Mac sidebar's tags, MacUkoly).
    case tag(String)
    case trash
}

extension Destination {
    /// A string for restoring a window (Mac): "smart:today", "list:<id>", "trash".
    var key: String {
        switch self {
        case .smart(let s): "smart:\(s.rawValue)"
        case .list(let id): "list:\(id)"
        case .tag(let name): "tag:\(name)"
        case .trash: "trash"
        }
    }

    init?(key: String) {
        let parts = key.split(separator: ":", maxSplits: 1).map(String.init)
        switch parts.first {
        case "smart": guard parts.count == 2, let s = Smart(rawValue: parts[1]) else { return nil }; self = .smart(s)
        case "list": guard parts.count == 2 else { return nil }; self = .list(parts[1])
        case "tag": guard parts.count == 2 else { return nil }; self = .tag(parts[1])
        case "trash": self = .trash
        default: return nil
        }
    }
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
