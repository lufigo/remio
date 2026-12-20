import Foundation

// Calendar step 2 (D-092, D-094, D-095): search, tasks as a layer, moving by dragging and the personal alarms of events.
// The same rules as `web/src/lib/calendar.ts` and the web's search, so the clients agree.

// MARK: search

/// An event found by the search: every series once, never busy time (D-091).
public struct EventHit: Sendable, Hashable, Identifiable {
    public var id: String
    public var title: String
    public var location: String
    public var start: String
    public var startTz: String?
    public var calendarId: String
    public var calendarName: String
    public var recurring: Bool
}

/// Events whose title, place or notes hold every word of `query`, upcoming from the nearest first, then the past from
/// the latest. Overrides are found through their series.
public func searchEvents(_ cal: CalData, query: String, today: String, limit: Int = 50) -> [EventHit] {
    let words = SearchText.words(query)
    guard !words.isEmpty else { return [] }
    var out: [EventHit] = []
    for r in cal.events where !r.isDeleted && !r.busy && r.str("series_id") == nil {
        guard let c = cal.calMap[r.listId] else { continue }
        let title = r.str("title") ?? "", place = r.str("location") ?? "", notes = r.str("notes") ?? ""
        guard SearchText.matches(words, title + "\n" + place + "\n" + notes) else { continue }
        out.append(EventHit(id: r.id, title: title, location: place, start: r.str("start") ?? "", startTz: r.str("start_tz"),
                            calendarId: c.id, calendarName: c.name, recurring: !(r.str("rrule") ?? "").isEmpty || !r.strs("rdates").isEmpty))
    }
    out.sort { a, b in
        let fa = String(a.start.prefix(10)) >= today, fb = String(b.start.prefix(10)) >= today
        if fa != fb { return fa }
        if a.start != b.start { return fa ? a.start < b.start : a.start > b.start }
        return a.id < b.id
    }
    return Array(out.prefix(limit))
}

// MARK: tasks as a layer (D-094)

/// A dated task shown in the calendar: untimed ones in the all-day lane, timed ones as a narrow row.
public struct TaskOcc: Sendable, Hashable, Identifiable {
    public var task: TaskItem
    public var date: String
    public var time: String?
    public var startAt: Date
    public var color: String
    public var listName: String
    public var id: String { "t:" + task.id }
}

/// The length a timed task takes in the grid.
public let taskRowMinutes = 30

/// Dated tasks of the lists not turned off, between two dates (`to` exclusive), completed ones too (they stay struck
/// through). Times are floating (D-009): read in the device's zone.
public func taskItems(_ tasks: [TaskItem], lists: [TaskList], off: Set<String>, from: String, to: String, device: TimeZone = .current) -> [TaskOcc] {
    let byId = Dictionary(lists.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    var out: [TaskOcc] = []
    for t in tasks {
        guard let d = t.remindDate, d.count == 10, let l = byId[t.listId], !off.contains(t.listId), d >= from, d < to else { continue }
        var time: String?
        if let rt = t.remindTime, rt.count >= 5 {
            let p = rt.prefix(5).split(separator: ":").compactMap { Int($0) }
            if p.count == 2, (0...23).contains(p[0]), (0...59).contains(p[1]) { time = String(rt.prefix(5)) }
        }
        let at = instantOf(time.map { "\(d)T\($0)" } ?? d, nil, device: device)
        out.append(TaskOcc(task: t, date: d, time: time, startAt: at, color: l.color ?? "#8e8e93", listName: l.name))
    }
    return out.sorted { a, b in
        if a.startAt != b.startAt { return a.startAt < b.startAt }
        if a.task.isDone != b.task.isDone { return !a.task.isDone }
        return (a.task.title, a.task.id) < (b.task.title, b.task.id)
    }
}

/// Where a task dropped in the calendar lands: a date, and a time in the grid (kept as it was in the all-day lane and
/// the month).
public func taskMoveFields(_ t: TaskItem, date: String, time: String?, keepTime: Bool) -> [String: JSONValue]? {
    let newTime = keepTime ? t.remindTime.map { String($0.prefix(5)) } : time
    let oldTime = t.remindTime.map { String($0.prefix(5)) }
    if t.remindDate == date && oldTime == newTime { return nil }
    return ["remind_date": .string(date), "remind_time": newTime.map(JSONValue.string) ?? .null]
}

// MARK: moving by dragging (D-094, D-102)

/// Dragging snaps to 15 minutes.
public let dragStepMinutes = 15

/// A vertical drag in points as minutes, rounded to the step.
public func snappedMinutes(points: Double, hourHeight: Double, step: Int = dragStepMinutes) -> Int {
    guard hourHeight > 0 else { return 0 }
    let m = points / hourHeight * 60
    return Int((m / Double(step)).rounded()) * step
}

/// A timed occurrence moved by days and minutes: the same length, the wall times in its own zones (floating stays
/// floating), as the web does. An all-day one moves by whole days. Nil when it does not move.
public func movePatch(_ o: Occ, days: Int, minutes: Int, device: TimeZone = .current) -> Patch? {
    if o.allDay {
        guard days != 0 else { return nil }
        return ["start": .string(addDays(o.start, days)), "end": .string(addDays(o.end, days))]
    }
    let shift = TimeInterval(days * 86_400 + minutes * 60)
    guard shift != 0 else { return nil }
    // a day across a DST change keeps the wall time: shift by calendar days in the device zone, then by minutes
    var c = Calendar(identifier: .gregorian); c.timeZone = device
    let s = (c.date(byAdding: .day, value: days, to: o.startAt) ?? o.startAt).addingTimeInterval(TimeInterval(minutes * 60))
    let len = o.endAt.timeIntervalSince(o.startAt)
    let e = s.addingTimeInterval(len)
    return ["start": .string(wallIn(s, o.startTz, device: device)), "end": .string(wallIn(e, o.endTz ?? o.startTz, device: device))]
}

/// Whether an occurrence may be dragged: a calendar the user writes to, and not busy time.
public func canDrag(_ o: Occ, cal: CalData) -> Bool { cal.canEdit(o.cal.id) && !o.ev.busy }

// MARK: personal alarms of events (D-092)

/// The instant an alarm rings for an occurrence: timed ones count from the start, all-day ones from midnight of their
/// first day in the device's zone (so 540 is 9:00 that day), a fixed time rings once at that time.
public func alarmInstant(_ a: EventAlarm, _ o: Occ, device: TimeZone = .current) -> Date? {
    if let off = a.offsetMin {
        let base = o.allDay ? instantOf(o.start, nil, device: device) : o.startAt
        return base.addingTimeInterval(TimeInterval(off * 60))
    }
    guard let at = a.at else { return nil }
    return parseInstant(at)
}

/// An ISO instant as the server writes it ("2026-12-20T08:00:00.000Z" or with an offset).
public func parseInstant(_ s: String) -> Date? {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let d = f.date(from: s) { return d }
    f.formatOptions = [.withInternetDateTime]
    return f.date(from: s)
}

extension Reminders {
    /// The alarms of upcoming occurrences, next to the tasks' reminders in the same 64 slots (D-092). An alarm of the
    /// series rings for every occurrence, an override's own only for it; a fixed time only once. Hidden calendars,
    /// cancelled occurrences and busy time stay quiet.
    public static func planEvents(_ cal: CalData, now: Date, horizon: TimeInterval = 14 * 86_400, device: TimeZone = .current,
                                  ringing: TimeInterval = Double(urgentRepeats) * urgentRepeatInterval + 60) -> [Reminder] {
        guard !cal.alarms.isEmpty else { return [] }
        var byEvent: [String: [EventAlarm]] = [:]
        for a in cal.alarms { byEvent[a.eventId, default: []].append(a) }
        // an alarm can ring days before its occurrence: look that far ahead
        let ahead = cal.alarms.compactMap(\.offsetMin).map { max(0, -$0) }.max() ?? 0
        let from = now.addingTimeInterval(-ringing - 2 * 86_400)
        let to = now.addingTimeInterval(horizon + TimeInterval(ahead * 60) + 86_400)
        var out: [Reminder] = []
        var seenFixed = Set<String>()
        for o in occurrences(cal.events, cals: cal.calMap, from: from, to: to, device: device) where !o.ev.busy {
            let alarms = (byEvent[o.master.id] ?? []) + (o.ev.id != o.master.id ? byEvent[o.ev.id] ?? [] : [])
            for a in alarms {
                if a.offsetMin == nil {
                    guard !seenFixed.contains(a.id) else { continue }
                    seenFixed.insert(a.id)
                }
                guard let at = alarmInstant(a, o, device: device) else { continue }
                let live = at > now || (a.urgent && at > now.addingTimeInterval(-ringing))
                guard live, at <= now.addingTimeInterval(horizon) else { continue }
                let key = a.offsetMin == nil ? "ev:\(a.id)" : "ev:\(a.id):\(o.recurrenceId ?? "")"
                out.append(Reminder(key: key, taskId: "", kind: .event, at: at, urgent: a.urgent,
                                    title: o.ev.title.isEmpty ? "" : o.ev.title, eventId: o.master.id,
                                    recurrenceId: o.recurrenceId, startsAt: o.startAt, allDay: o.allDay))
            }
        }
        return out.sorted { ($0.at, $0.key) < ($1.at, $1.key) }
    }

    /// Tasks and events in one plan, nearest first, for the shared notification slots.
    public static func merge(_ a: [Reminder], _ b: [Reminder]) -> [Reminder] { (a + b).sorted { ($0.at, $0.key) < ($1.at, $1.key) } }
}

// MARK: converting between a task and an event (D-095): the original stays, a `converted` link joins them

/// An event from a task: its time for an hour, its date as an all-day event, no date as today. The task's floating
/// time is read in `tz` (the device's zone).
public func eventFromTask(_ t: TaskItem, today: String, tz: String = TimeZone.current.identifier) -> Patch {
    let date = t.remindDate ?? today
    var p: Patch
    if let time = t.remindTime.map({ String($0.prefix(5)) }) {
        let s = "\(date)T\(time)"
        p = newEventFields(title: t.title, start: s, end: shiftWall(s, 60), allDay: false, tz: tz)
    } else {
        p = newEventFields(title: t.title, start: date, end: addDays(date, 1), allDay: true, tz: tz)
    }
    p["notes"] = .string(t.notes)
    return p
}

/// A task from an occurrence: dated on its day, with its start time unless it is all-day, in the viewer's wall time
/// (task time floats, D-009); the place goes to the notes.
public func taskFromEvent(_ o: Occ, device: TimeZone = .current) -> [String: JSONValue] {
    let wall = o.allDay ? String(o.start.prefix(10)) : wallIn(o.startAt, device.identifier, device: device)
    let notes = [o.ev.notes, o.ev.location ?? ""].filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.joined(separator: "\n")
    return [
        "notes": .string(notes),
        "remind_date": .string(String(wall.prefix(10))),
        "remind_time": o.allDay ? .null : .string(String(wall.dropFirst(11).prefix(5))),
    ]
}

/// One end of a link seen from the other: what it points at and why.
public struct LinkEnd: Sendable, Hashable, Identifiable {
    public var linkId: String
    public var type: String
    public var id: String
    public var kind: String
    public init(linkId: String, type: String, id: String, kind: String) { self.linkId = linkId; self.type = type; self.id = id; self.kind = kind }
}

/// Live links that join this record to another one, either way round.
public func linksOf(_ recs: [Rec], type: String, id: String) -> [LinkEnd] {
    recs.compactMap { r in
        guard r.entity == Entities.link, !r.isDeleted else { return nil }
        let f = { (n: String) in r.str(n) ?? "" }
        if f("source_type") == type && f("source_id") == id { return LinkEnd(linkId: r.id, type: f("target_type"), id: f("target_id"), kind: f("kind")) }
        if f("target_type") == type && f("target_id") == id { return LinkEnd(linkId: r.id, type: f("source_type"), id: f("source_id"), kind: f("kind")) }
        return nil
    }
}

/// The fields of a `converted` link; a link has no container, its own id stands in (D-101).
public func convertedLink(from: (type: String, id: String), to: (type: String, id: String)) -> [String: JSONValue] {
    ["source_type": .string(from.type), "source_id": .string(from.id), "target_type": .string(to.type), "target_id": .string(to.id),
     "kind": .string("converted")]
}
