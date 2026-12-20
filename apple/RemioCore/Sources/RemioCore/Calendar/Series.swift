import CalCore
import Foundation

// Edits of recurring events (D-101, D-103), as `web/src/lib/series.ts` and `Series.kt` on Android: "this one" makes an
// override with only the changed fields, "this and following" splits the series on the client, "all" changes the master
// and moves the overrides by the same delta. Every function returns plain edits, committed in one batch and in order.

public typealias Patch = [String: JSONValue]

public enum SeriesScope: Sendable, Hashable { case this, following, all }

private func same(_ a: String, _ b: String) -> Bool { wallDiff(a, b) == 0 }
/// a at or after b
private func after(_ a: String, _ b: String) -> Bool { wallDiff(b, a) >= 0 }
private let timeKeys: Set<String> = ["start", "start_tz", "end", "end_tz"]
private func ev(_ id: String, _ cal: String, _ f: Patch = [:], delete: Bool = false) -> Edit {
    Edit(entity: Entities.event, id: id, listId: cal, fields: f, delete: delete)
}
private func strings(_ xs: [String]) -> JSONValue { .array(xs.map(JSONValue.string)) }
private func fieldsOf(_ r: Rec) -> Patch { r.fields.mapValues(\.v) }

/// Live overrides of a master.
public func overridesOf(_ recs: [Rec], _ masterId: String) -> [Rec] {
    recs.filter { $0.entity == Entities.event && !$0.isDeleted && $0.str("series_id") == masterId }
}

public func editOccurrence(_ recs: [Rec], _ o: Occ, scope: SeriesScope, patch: Patch, newId: () -> String = { Uuid7.generate() }) -> [Edit] {
    let m = o.master, cal = m.calendarId
    if !o.recurring { return [ev(o.ev.id, cal, patch)] }
    if scope == .this {
        if o.ev.id != m.id { return [ev(o.ev.id, cal, patch)] } // already an override
        var f: Patch = ["uid": .string(m.uid), "series_id": .string(m.id), "recurrence_id": .string(o.recurrenceId ?? o.start),
                        "start": .string(o.start), "start_tz": o.startTz.map(JSONValue.string) ?? .null,
                        "end": .string(o.end), "end_tz": o.endTz.map(JSONValue.string) ?? .null]
        f.merge(patch) { _, b in b }
        return [ev(newId(), cal, f)]
    }
    if scope == .following, let rid = o.recurrenceId, !same(rid, m.start) { return split(recs, o, patch, newId) }
    return editAll(recs, o, patch, newId)
}

/// Moves the master by the change of this occurrence, and every override with it, so they still line up (D-101).
private func editAll(_ recs: [Rec], _ o: Occ, _ patch: Patch, _ newId: () -> String) -> [Edit] {
    let m = o.master, cal = m.calendarId
    let dStart = patch["start"]?.string.map { wallDiff(o.start, $0) } ?? 0
    let dEnd = patch["end"]?.string.map { wallDiff(o.end, $0) } ?? 0
    let allDayNow = patch["start"]?.string.map { isAllDay($0) != isAllDay(m.start) } == true
    var fields = patch.filter { !timeKeys.contains($0.key) }
    if allDayNow {
        fields["start"] = patch["start"]; fields["end"] = patch["end"]
        fields["start_tz"] = patch["start_tz"] ?? .null; fields["end_tz"] = patch["end_tz"] ?? .null
    } else if dStart != 0 || dEnd != 0 {
        fields["start"] = .string(shiftWall(m.start, dStart)); fields["end"] = .string(shiftWall(m.end, dEnd))
        if dStart != 0 {
            fields["exdates"] = strings(m.exdates.map { shiftWall($0, dStart) })
            fields["rdates"] = strings(m.rdates.map { shiftWall($0, dStart) })
        }
    }
    var out = [ev(m.id, cal, fields)]
    if dStart == 0 && !allDayNow { return out }
    // recurrence_id is immutable: an override of a moved series is replaced by one at the new place
    for ov in overridesOf(recs, m.id) {
        out.append(ev(ov.id, cal, delete: true))
        if allDayNow { continue } // the old times no longer fit an all-day series
        var f = fieldsOf(ov)
        if let r = ov.str("recurrence_id") { f["recurrence_id"] = .string(shiftWall(r, dStart)) }
        if let s = f["start"]?.string { f["start"] = .string(shiftWall(s, dStart)) }
        if let e = f["end"]?.string { f["end"] = .string(shiftWall(e, dEnd)) }
        out.append(ev(newId(), cal, f))
    }
    return out
}

/// "This and following": the old series ends before this occurrence, a new one (new UID, split_from) carries on.
private func split(_ recs: [Rec], _ o: Occ, _ patch: Patch, _ newId: () -> String) -> [Edit] {
    let m = o.master, cal = m.calendarId, rid = o.recurrenceId!
    let dStart = patch["start"]?.string.map { wallDiff(o.start, $0) } ?? 0
    let dEnd = patch["end"]?.string.map { wallDiff(o.end, $0) } ?? 0
    let (oldRule, newRule) = splitRule(m, rid)
    let nid = newId()
    func keep(_ xs: [String]) -> JSONValue { strings(xs.filter { !after($0, rid) }) }
    func move(_ xs: [String]) -> JSONValue { strings(xs.filter { after($0, rid) }.map { shiftWall($0, dStart) }) }
    var masterFields = recs.first { $0.entity == Entities.event && $0.id == m.id }.map(fieldsOf) ?? [:]
    masterFields["raw_ical"] = nil // write-only, never pulled anyway
    let rest = patch.filter { !timeKeys.contains($0.key) }
    let len = wallDiff(m.start, m.end)
    let ridWall = String(rid.prefix(isAllDay(rid) ? 10 : 16))
    let uid = UUID().uuidString.lowercased() + "@remio"
    var newMaster = masterFields.merging(rest) { _, b in b }
    newMaster.merge([
        "uid": .string(uid), "split_from": .string(m.id), "rrule": newRule.map(JSONValue.string) ?? .null,
        "start": .string(shiftWall(ridWall, dStart)), "end": .string(shiftWall(shiftWall(ridWall, len), dEnd)),
        "exdates": move(m.exdates), "rdates": move(m.rdates),
    ]) { _, b in b }
    var out = [
        ev(m.id, cal, ["rrule": oldRule.map(JSONValue.string) ?? .null, "exdates": keep(m.exdates), "rdates": keep(m.rdates)]),
        ev(nid, cal, newMaster),
    ]
    for ov in overridesOf(recs, m.id) {
        guard let r = ov.str("recurrence_id"), after(r, rid) else { continue }
        out.append(ev(ov.id, cal, delete: true))
        var f = fieldsOf(ov)
        f["series_id"] = .string(nid); f["uid"] = .string(uid); f["recurrence_id"] = .string(shiftWall(r, dStart))
        if same(r, rid) { f.merge(rest) { _, b in b } } // the occurrence being edited
        if let s = f["start"]?.string { f["start"] = .string(shiftWall(s, dStart)) }
        if let e = f["end"]?.string { f["end"] = .string(shiftWall(e, dEnd)) }
        out.append(ev(newId(), cal, f))
    }
    return out
}

/// UNTIL just before `rid` for the old series; COUNT is shared between the two by the occurrences already past.
public func splitRule(_ m: EventT, _ rid: String) -> (String?, String?) {
    guard let rule = m.rrule else { return (nil, nil) }
    let ps = rule.split(separator: ";").map(String.init)
    let base = ps.filter { !$0.hasPrefix("UNTIL=") && !$0.hasPrefix("COUNT=") }
    let count = ps.first { $0.hasPrefix("COUNT=") }.flatMap { Int($0.dropFirst(6)) }
    let until = ps.first { $0.hasPrefix("UNTIL=") }
    if let count {
        let all = (try? expand(input: ExpandIn(
            series: SeriesIn(start: m.start, startTz: m.startTz, end: m.end, endTz: m.endTz, rrule: rule, rdates: [], exdates: []),
            overrides: [], from: "1900-01-01T00:00:00Z", to: "2200-01-01T00:00:00Z", viewerTz: m.startTz ?? "UTC", limit: UInt32(max(1, count)))).occurrences) ?? []
        let before = all.filter { !after($0.recurrenceId, rid) }.count
        return ((base + ["COUNT=\(max(1, before))"]).joined(separator: ";"), (base + ["COUNT=\(max(1, count - before))"]).joined(separator: ";"))
    }
    let prev = isAllDay(rid) ? shiftWall(rid, -1440) : shiftWall(String(rid.prefix(16)), -1)
    let oldUntil = untilValue(isAllDay(prev) ? prev : prev + ":59", start: m.start, startTz: m.startTz)
    return ((base + ["UNTIL=\(oldUntil)"]).joined(separator: ";"), (until.map { base + [$0] } ?? base).joined(separator: ";"))
}

/// Deletes go to the trash (D-042); a single occurrence becomes an EXDATE of its series.
public func deleteOccurrence(_ recs: [Rec], _ o: Occ, scope: SeriesScope) -> [Edit] {
    let m = o.master, cal = m.calendarId
    if !o.recurring { return [ev(o.ev.id, cal, delete: true)] }
    let ovs = overridesOf(recs, m.id)
    let rid = o.recurrenceId ?? o.start
    if scope == .this {
        var out = [ev(m.id, cal, ["exdates": strings(m.exdates + [rid])])]
        if o.ev.id != m.id { out.append(ev(o.ev.id, cal, delete: true)) }
        return out
    }
    if scope == .following && !same(rid, m.start) {
        return [ev(m.id, cal, ["rrule": splitRule(m, rid).0.map(JSONValue.string) ?? .null,
                               "exdates": strings(m.exdates.filter { !after($0, rid) }), "rdates": strings(m.rdates.filter { !after($0, rid) })])]
            + ovs.filter { $0.str("recurrence_id").map { after($0, rid) } == true }.map { ev($0.id, cal, delete: true) }
    }
    return ([m.id] + ovs.map(\.id)).map { ev($0, cal, delete: true) }
}

/// Moves an event (with its overrides and the member's alarms) to another calendar: copies there and the old ones to
/// the trash, since a record cannot change its container. Returns the edits and the new id of the master.
public func moveEvent(_ recs: [Rec], masterId: String, calendarId: String, newId: () -> String = { Uuid7.generate() }) -> ([Edit], String)? {
    guard let r = recs.first(where: { $0.entity == Entities.event && $0.id == masterId && !$0.isDeleted }), r.listId != calendarId else { return nil }
    let ids = [r.id] + overridesOf(recs, r.id).map(\.id)
    var map: [String: String] = [:]
    for id in ids { map[id] = newId() }
    var out: [Edit] = []
    for id in ids {
        guard let src = recs.first(where: { $0.entity == Entities.event && $0.id == id }) else { continue }
        var f = fieldsOf(src)
        if let s = f["series_id"]?.string, let n = map[s] { f["series_id"] = .string(n) }
        out.append(ev(map[id]!, calendarId, f))
    }
    for a in recs where a.entity == Entities.eventAlarm && !a.isDeleted {
        guard let e = a.str("event_id"), let n = map[e] else { continue }
        var f = fieldsOf(a); f["event_id"] = .string(n)
        out.append(Edit(entity: Entities.eventAlarm, id: newId(), listId: calendarId, fields: f))
    }
    for id in ids.reversed() { out.append(ev(id, r.listId, delete: true)) }
    return (out, map[r.id]!)
}
