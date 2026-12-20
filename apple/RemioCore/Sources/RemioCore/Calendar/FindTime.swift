import Foundation

/// "Find a Time" (D-108): times when everyone whose busy time is known is free. People who do not share it are left
/// out of the check, the screen says so. The same rules as the web (`FindTime.svelte`) and Android.
public enum FindTime {
    /// A half-open busy block.
    public struct Block: Sendable, Hashable {
        public var start: Date
        public var end: Date
        public init(start: Date, end: Date) { self.start = start; self.end = end }
        public init(_ b: BusyBlock) { self.init(start: isoDate(b.start), end: isoDate(b.end)) }
    }

    /// Free for everyone known between `a` and `b`.
    public static func free(_ known: [[Block]], _ a: Date, _ b: Date) -> Bool {
        known.allSatisfy { bs in !bs.contains { $0.start < b && $0.end > a } }
    }

    /// Minutes of the day of "HH:MM", nil for anything else.
    static func minutes(_ s: String) -> Int? {
        let p = s.split(separator: ":", omittingEmptySubsequences: false)
        guard p.count == 2, p[0].count == 2, p[1].count == 2, let h = Int(p[0]), let m = Int(p[1]), (0..<24).contains(h), (0..<60).contains(m) else { return nil }
        return h * 60 + m
    }

    /// The ISO weekday of a "YYYY-MM-DD" date, 1 Monday … 7 Sunday.
    public static func isoWeekday(_ day: String) -> Int {
        let p = wallParts(day)
        var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "UTC")!
        let w = c.component(.weekday, from: c.date(from: p) ?? Date(timeIntervalSince1970: 0)) // 1 is Sunday
        return (w + 5) % 7 + 1
    }

    /// The working ranges of a day in minutes; nil hours or a missing day is a day off.
    public static func ranges(_ hours: WeekHours?, day: String) -> [(start: Int, end: Int)] {
        (hours?[String(isoWeekday(day))] ?? []).compactMap { r in
            guard r.count >= 2, let a = minutes(r[0]), let b = minutes(r[1]), a < b else { return nil }
            return (a, b)
        }
    }

    /// Up to `max` starts in the `days` days from `from` ("YYYY-MM-DD"), every 30 minutes, after `now`. With `workOnly`
    /// only inside the working `hours` (8:00–18:00 when they are not known), otherwise 8:00–20:00.
    public static func suggestions(known: [[Block]], from: String, zone: TimeZone, durationMin: Int, hours: WeekHours?, hoursKnown: Bool,
                                   workOnly: Bool, now: Date, max: Int = 3, days: Int = 8) -> [Date] {
        var out: [Date] = []
        let len = TimeInterval(durationMin * 60)
        for i in 0..<days {
            let d = addDays(String(from.prefix(10)), i)
            let rs: [(start: Int, end: Int)] = !workOnly ? [(480, 1200)] : hoursKnown ? ranges(hours, day: d) : [(480, 1080)]
            for r in rs {
                let end = instantOf(wall(d, r.end), zone.identifier)
                var m = instantOf(wall(d, r.start), zone.identifier)
                while m.addingTimeInterval(len) <= end {
                    if m > now && free(known, m, m.addingTimeInterval(len)) {
                        out.append(m)
                        if out.count >= max { return out }
                    }
                    m = m.addingTimeInterval(1800)
                }
            }
        }
        return out
    }

    private static func wall(_ day: String, _ min: Int) -> String { day + String(format: "T%02d:%02d", min / 60, min % 60) }
}
