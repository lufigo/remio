import Foundation

/// What smart entry found in a typed line.
public struct SmartParsed: Equatable, Sendable {
    public var title: String
    public var priority: Int?
    public var remindDate: Day?
    /// "HH:MM"
    public var remindTime: String?
    public var repeatRule: RepeatRule?
    public var tags: [String]

    public var isEmpty: Bool { priority == nil && remindDate == nil && remindTime == nil && repeatRule == nil && tags.isEmpty }
}

/// Smart entry (D-038, D-043): picks date, time, repeat, #tags and !priority out of a typed line, in Czech and
/// English. Anything it does not recognise stays in the title. Port of `web/src/lib/smart.ts` with its test cases.
public enum SmartEntry {
    private static let weekdays: [(Int, String)] = [
        (1, "pondělí|pondeli|monday|mon"), (2, "úterý|utery|tuesday|tue"), (3, "středa|středu|streda|stredu|wednesday|wed"),
        (4, "čtvrtek|ctvrtek|thursday|thu"), (5, "pátek|patek|friday|fri"), (6, "sobota|sobotu|saturday|sat"), (7, "neděle|nedeli|nedele|sunday|sun"),
    ]
    // order matters for the alternation: longer forms of a word before its prefixes, as the web's insertion order
    private static let units: [(String, String)] = [
        ("den", "day"), ("dní", "day"), ("dny", "day"), ("dni", "day"), ("day", "day"), ("days", "day"),
        ("týden", "week"), ("týdny", "week"), ("týdnů", "week"), ("tyden", "week"), ("week", "week"), ("weeks", "week"),
        ("měsíc", "month"), ("měsíce", "month"), ("měsíců", "month"), ("mesic", "month"), ("month", "month"), ("months", "month"),
        ("rok", "year"), ("roky", "year"), ("let", "year"), ("roku", "year"), ("year", "year"), ("years", "year"),
    ]
    private static let fixed: [(String, String)] = [
        ("denně|dennĕ|daily", "day"), ("týdně|tydne|weekly", "week"), ("měsíčně|mesicne|monthly", "month"), ("ročně|rocne|yearly|annually", "year"),
    ]
    private static func unit(_ s: String) -> String? { units.first { $0.0 == s.lowercased() }?.1 }

    /// `\b` does not know diacritics, so words are delimited by letter and digit lookarounds.
    private static func word(_ src: String) -> NSRegularExpression {
        try! NSRegularExpression(pattern: "(?<![\\p{L}\\d])(?:\(src))(?![\\p{L}\\d])", options: [.caseInsensitive])
    }
    private static func re(_ src: String) -> NSRegularExpression { try! NSRegularExpression(pattern: src) }

    public static func parse(_ input: String, today: Day) -> SmartParsed {
        var s = " \(input) "
        var out = SmartParsed(title: "", tags: [])
        var kept: [String] = [] // text that looked like a date or time but is not (31.2., "v 99") goes back where it was

        /// Removes the first match; a match `ok` refuses is parked and restored in the title.
        func take(_ r: NSRegularExpression, _ ok: ([String?]) -> Bool = { _ in true }) -> [String?]? {
            let ns = s as NSString
            guard let m = r.firstMatch(in: s, range: NSRange(location: 0, length: ns.length)) else { return nil }
            let groups: [String?] = (0..<m.numberOfRanges).map { i in
                let g = m.range(at: i)
                return g.location == NSNotFound ? nil : ns.substring(with: g)
            }
            let good = ok(groups)
            let mid: String
            if good { mid = " " } else { kept.append(groups[0]!); mid = " \u{0}\(kept.count - 1)\u{0} " }
            s = ns.replacingCharacters(in: m.range, with: mid)
            return good ? groups : nil
        }

        // tags and priority
        let tagRe = re("(?<=\\s)#([\\p{L}\\d_-]{1,60})(?=\\s)")
        while let m = tagRe.firstMatch(in: s, range: NSRange(location: 0, length: (s as NSString).length)) {
            let n = (s as NSString).substring(with: m.range(at: 1))
            if !out.tags.contains(where: { $0.lowercased() == n.lowercased() }) { out.tags.append(n) }
            s = (s as NSString).replacingCharacters(in: m.range, with: " ")
        }
        if let m = take(re("(?<=\\s)(!{1,3})(?=\\s)")) { out.priority = m[1]!.count }

        // repeat
        let unitAlt = units.map(\.0).joined(separator: "|")
        var freq: String?, interval = 1
        if let m = take(word("(?:každ[ýéá]|every)\\s+(\\d{1,3})\\s*(\(unitAlt))")) { freq = unit(m[2]!); interval = Int(m[1]!)! }
        if freq == nil, let m = take(word("(?:každ[ýéá]|every)\\s+(\(unitAlt))")) { freq = unit(m[1]!) }
        if freq == nil { for (src, f) in fixed { if take(word(src)) != nil { freq = f; break } } }

        // time: "v 12", "ve 12:30", "at 5pm", "12:30"
        let okTime: ([String?]) -> Bool = { g in Int(g[1]!)! <= 23 && Int(g[2] ?? "0")! <= 59 }
        var m = take(word("(?:v|ve|at|@)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?"), okTime)
        if m == nil { m = take(re("(?<![\\d:])(\\d{1,2}):(\\d{2})(?![\\d:])"), okTime) }
        if let m {
            var h = Int(m[1]!)!
            let ap = m.count > 3 ? m[3]?.lowercased() : nil
            if ap == "pm", h < 12 { h += 12 } else if ap == "am", h == 12 { h = 0 }
            out.remindTime = String(format: "%02d:%02d", h, Int(m[2] ?? "0")!)
        }

        // date
        var date: Day?
        if take(word("pozítří|pozitri|day after tomorrow")) != nil { date = today.adding(days: 2) }
        if date == nil, take(word("zítra|zitra|tomorrow")) != nil { date = today.adding(days: 1) }
        if date == nil, take(word("dnes|dneska|today")) != nil { date = today }
        if date == nil, let m = take(word("za\\s+(\\d{1,3})\\s*(dní|dny|dni|den|týdny|týdnů|týden|tyden|in\\s+\\d+)|in\\s+(\\d{1,3})\\s*(days?|weeks?)")) {
            let n = Int(m[1] ?? m[3] ?? "0") ?? 0
            let u = (m[2] ?? m[4] ?? "").lowercased()
            let weeks = ["týd", "tyd", "week"].contains { u.hasPrefix($0) }
            date = today.adding(days: weeks ? n * 7 : n)
        }
        if date == nil, let m = take(re("(?<![\\d.])(\\d{4})-(\\d{2})-(\\d{2})(?![\\d])"), { Day($0[0]!) != nil }) { date = Day(m[0]!) }
        if date == nil {
            let real: ([String?]) -> Bool = { g in Day(year: Int(g[3] ?? "") ?? today.year, month: Int(g[2]!)!, day: Int(g[1]!)!) != nil }
            if let m = take(re("(?<![\\d.])(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?:\\s?(\\d{4}))?(?![\\d])"), real) {
                let d = Int(m[1]!)!, mo = Int(m[2]!)!
                if let y = Int(m[3] ?? "") { date = Day(year: y, month: mo, day: d) } else {
                    let here = Day(year: today.year, month: mo, day: d)!
                    // 29. 2. that has passed rolls into a year without it: the day after the 28th, as JavaScript dates do
                    date = here < today ? (Day(year: today.year + 1, month: mo, day: d) ?? Day(year: today.year + 1, month: mo, day: d - 1)!.adding(days: 1)) : here
                }
            }
        }
        if date == nil {
            for (n, src) in weekdays where take(word("(?:v|ve|o|on|next)\\s+(?:\(src))|(?:\(src))")) != nil {
                date = today.adding(days: ((n - today.weekday + 6) % 7) + 1) // strictly after today
                break
            }
        }

        if freq != nil || out.remindTime != nil, date == nil { date = today } // a reminder time or a repeat needs a date
        out.remindDate = date
        if let freq {
            out.repeatRule = RepeatRule(freq: freq, interval: interval, monthday: freq == "month" ? date!.day : nil)
        }

        var title = s
        for (i, k) in kept.enumerated() { title = title.replacingOccurrences(of: "\u{0}\(i)\u{0}", with: k) }
        title = title.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "\\s+([,.;:])", with: "$1", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        out.title = title.isEmpty ? input.trimmingCharacters(in: .whitespacesAndNewlines) : title
        return out
    }
}
