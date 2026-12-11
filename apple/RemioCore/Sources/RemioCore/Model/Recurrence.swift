import Foundation

public enum RepeatEnd: Hashable, Sendable {
    case never
    case onDate(String)
    /// Occurrences still to come INCLUDING the current one: completing the last one (count 1) finishes the task.
    case count(Int)
}

/// `repeat_rule` (DATA-MODEL.md). `weekdays` are ISO numbers (1 = Monday … 7 = Sunday). Port of
/// `web/src/lib/recurrence.ts` through Android `Recurrence.kt`, with the same test cases.
public struct RepeatRule: Hashable, Sendable {
    public var freq: String
    public var interval: Int
    public var weekdays: [Int]?
    public var monthday: Int?
    public var completionMode: Bool
    public var end: RepeatEnd

    public init(freq: String, interval: Int = 1, weekdays: [Int]? = nil, monthday: Int? = nil, completionMode: Bool = false, end: RepeatEnd = .never) {
        self.freq = freq; self.interval = interval; self.weekdays = weekdays; self.monthday = monthday
        self.completionMode = completionMode; self.end = end
    }

    public var json: JSONValue {
        var o: [String: JSONValue] = ["freq": .string(freq), "interval": .number(Double(interval)), "mode": .string(completionMode ? "completion" : "schedule")]
        if let weekdays { o["weekdays"] = .array(weekdays.map { .number(Double($0)) }) }
        if let monthday { o["monthday"] = .number(Double(monthday)) }
        switch end {
        case .never: o["end"] = .object(["type": .string("never")])
        case .onDate(let d): o["end"] = .object(["type": .string("date"), "date": .string(d)])
        case .count(let c): o["end"] = .object(["type": .string("count"), "count": .number(Double(c))])
        }
        return .object(o)
    }

    private static func int(_ v: JSONValue?, _ range: ClosedRange<Int>) -> Int? {
        guard case .number(let n)? = v, n.rounded() == n, range.contains(Int(n)) else { return nil }
        return Int(n)
    }

    /// Reads a rule written by any client; anything unusable gives nil (the task then counts as "recurring, unsupported").
    public static func parse(_ v: JSONValue?) -> RepeatRule? {
        guard case .object(let r)? = v, let freq = r["freq"]?.string, ["day", "week", "month", "year"].contains(freq) else { return nil }
        var interval = 1
        if r["interval"] != nil { guard let i = int(r["interval"], 1...999) else { return nil }; interval = i }
        var weekdays: [Int]?
        if case .array(let arr)? = r["weekdays"] {
            var w: [Int] = []
            for x in arr { guard let d = int(x, 1...7) else { return nil }; w.append(d) }
            let sorted = Array(Set(w)).sorted()
            if !sorted.isEmpty { weekdays = sorted }
        }
        var monthday: Int?
        if let m = r["monthday"], m != .null { guard let d = int(m, 1...31) else { return nil }; monthday = d }
        var end = RepeatEnd.never
        if case .object(let e)? = r["end"] {
            switch e["type"]?.string {
            case "date":
                guard let d = e["date"]?.string, Day(d) != nil else { return nil }
                end = .onDate(d)
            case "count":
                guard let c = int(e["count"], 1...9999) else { return nil }
                end = .count(c)
            default: break
            }
        }
        return RepeatRule(freq: freq, interval: interval, weekdays: weekdays, monthday: monthday,
                          completionMode: r["mode"]?.string == "completion", end: end)
    }
}

private func weekNo(_ d: Day) -> Int { Int((Double(d.epochDay + 3) / 7).rounded(.down)) } // weeks start on Monday

/// First occurrence strictly after `from`. Month ends clamp (31st -> 28th/30th) without drifting, the day comes from the rule.
public func step(_ rule: RepeatRule, from: String) -> String {
    guard let d = Day(from) else { return from }
    switch rule.freq {
    case "day":
        return d.adding(days: rule.interval).description
    case "week":
        guard let wd = rule.weekdays, !wd.isEmpty else { return d.adding(days: 7 * rule.interval).description }
        for i in 1...(7 * rule.interval + 7) {
            let n = d.adding(days: i)
            if wd.contains(n.weekday) && (weekNo(n) - weekNo(d)) % rule.interval == 0 { return n.description }
        }
        return d.adding(days: 7 * rule.interval).description
    case "month":
        return d.adding(months: rule.interval, dayOfMonth: rule.monthday ?? d.day).description
    default:
        return d.adding(months: 12 * rule.interval).description
    }
}

public struct Advanced: Hashable, Sendable {
    public var date: String
    public var rule: RepeatRule
}

/// What completing an occurrence does. `due` is the task's current date (nil: today is the occurrence).
/// "schedule" keeps the rhythm and skips occurrences already past, "completion" counts from today.
/// Nil when the series is over: then the task is completed for real.
public func advance(_ rule: RepeatRule, due: String?, today: String) -> Advanced? {
    var next = step(rule, from: rule.completionMode ? today : (due ?? today))
    if !rule.completionMode {
        var i = 0
        while next <= today && i < 1000 { next = step(rule, from: next); i += 1 }
    }
    switch rule.end {
    case .onDate(let end) where next > end: return nil
    case .count(let c):
        if c <= 1 { return nil }
        var r = rule
        r.end = .count(c - 1)
        return Advanced(date: next, rule: r)
    default: return Advanced(date: next, rule: rule)
    }
}

// MARK: editing (same choices as web/src/components/Repeat.svelte)

public enum RepeatPreset: String, CaseIterable, Sendable {
    case none, day, week, biweek, month, year, custom
}

extension RepeatRule {
    /// The preset a rule shows as. A rule this client cannot read still counts as custom, so it is not shown as "Never".
    public static func preset(of rule: RepeatRule?, recurring: Bool) -> RepeatPreset {
        guard let r = rule else { return recurring ? .custom : .none }
        if r.weekdays?.isEmpty == false { return .custom }
        if r.freq == "week" && r.interval == 2 { return .biweek }
        guard r.interval == 1 else { return .custom }
        return RepeatPreset(rawValue: r.freq) ?? .custom
    }

    /// The rule for a chosen preset. Keeps the completion mode and end of the current rule; a monthly rule takes the day of
    /// the task's date. Custom starts from the current rule (or weekly). Nil for `.none`.
    public static func from(_ preset: RepeatPreset, current: RepeatRule?, dayOfMonth: Int) -> RepeatRule? {
        let mode = current?.completionMode ?? false, end = current?.end ?? .never
        switch preset {
        case .none: return nil
        case .custom:
            return RepeatRule(freq: current?.freq ?? "week", interval: current?.interval ?? 1, weekdays: current?.weekdays,
                              monthday: current?.monthday, completionMode: mode, end: end).normalized
        case .biweek: return RepeatRule(freq: "week", interval: 2, completionMode: mode, end: end)
        case .day, .week, .month, .year:
            return RepeatRule(freq: preset.rawValue, monthday: preset == .month ? dayOfMonth : nil, completionMode: mode, end: end)
        }
    }

    /// Weekdays only for a weekly rule, the day of the month only for a monthly one (like `patch` on the web).
    public var normalized: RepeatRule {
        var r = self
        if r.freq != "week" || r.weekdays?.isEmpty == true { r.weekdays = nil }
        if r.freq != "month" { r.monthday = nil }
        return r
    }
}

extension Edits {
    /// Sets or clears the repeat rule. A repeating task needs a date, so a task without one gets today.
    public static func setRepeat(_ t: TaskItem, _ rule: RepeatRule?, today: String) -> Edit {
        guard let rule else { return set(t, ["repeat_rule": .null]) }
        var f: [String: JSONValue] = ["repeat_rule": rule.normalized.json]
        if t.remindDate == nil { f["remind_date"] = .string(today) }
        return set(t, f)
    }
}
