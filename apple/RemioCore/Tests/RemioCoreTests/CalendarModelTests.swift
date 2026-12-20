import Foundation
import Testing
import CalCore
@testable import RemioCore

/// The calendar model and series edits, the same cases as `web/test/calendar.test.ts` and `CalendarModelTest` on Android (D-101).
struct CalendarModelTests {
    let h = "1000.0000.aaaa"
    let prg = TimeZone(identifier: "Europe/Prague")!

    func j(_ v: Any?) -> JSONValue {
        switch v {
        case nil: .null
        case let s as String: .string(s)
        case let b as Bool: .bool(b)
        case let i as Int: .number(Double(i))
        case let a as [String]: .array(a.map(JSONValue.string))
        case let x as JSONValue: x
        default: fatalError("unsupported \(String(describing: v))")
        }
    }
    func rec(_ id: String, _ f: [String: Any?], deleted: String? = nil) -> Rec {
        Rec(entity: "event", id: id, listId: "C1", seq: 1, fields: f.mapValues { Field(v: j($0), hlc: h) }, deleted: deleted)
    }
    func calT(hidden: Bool = false) -> CalendarT {
        CalendarT(id: "C1", name: "Práce", color: "#1b8a3d", icon: nil, position: "a", kind: "local", role: .owner, hidden: hidden,
                  notifyChanges: false, defaultAlarms: .defaults, memberId: "M1", shared: false)
    }
    var cals: [String: CalendarT] { ["C1": calT()] }
    func standup(_ extra: [String: Any?] = [:]) -> Rec {
        var f: [String: Any?] = [
            "uid": "standup@x", "title": "Stand-up", "notes": "", "location": "Zasedačka", "start": "2026-12-14T09:00", "start_tz": "Europe/Prague",
            "end": "2026-12-14T09:30", "end_tz": "Europe/Prague", "rrule": "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "rdates": [String](),
            "exdates": [String](), "status": "confirmed", "transparency": "busy", "private": false,
        ]
        for (k, v) in extra { f[k] = v }
        return rec("S", f)
    }
    func ov(_ id: String, _ f: [String: Any?]) -> Rec {
        var all: [String: Any?] = ["uid": "standup@x", "series_id": "S"]
        for (k, v) in f { all[k] = v }
        return rec(id, all)
    }
    func utc(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }
    func occ(_ recs: [Rec], _ from: String, _ to: String, _ c: [String: CalendarT]? = nil) -> [Occ] {
        occurrences(recs, cals: c ?? cals, from: utc(from), to: utc(to), device: prg)
    }
    func occOf(_ recs: [Rec], _ day: String) -> Occ { occ(recs, "\(day)T00:00:00Z", "\(day)T23:00:00Z").first { $0.start.hasPrefix(day) }! }
    func ids() -> () -> String { var n = 0; return { defer { n += 1 }; return "N\(n)" } }
    let moved: [String: Any?] = ["start": "2026-12-16T10:00", "start_tz": "Europe/Prague", "end": "2026-12-16T10:30", "end_tz": "Europe/Prague"]

    @Test func expandsASeriesWithAMovedAndACancelledOverrideAndAnExdate() {
        var o1 = moved; o1["recurrence_id"] = "2026-12-16T09:00:00"; o1["title"] = "Stand-up (later)"
        let recs = [
            standup(["exdates": ["2026-12-15T09:00"]]), ov("O1", o1),
            ov("O2", ["recurrence_id": "2026-12-17T09:00", "start": "2026-12-17T09:00", "start_tz": "Europe/Prague", "end": "2026-12-17T09:30", "end_tz": "Europe/Prague", "status": "cancelled"]),
        ]
        let o = occ(recs, "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z")
        #expect(o.map(\.start) == ["2026-12-14T09:00:00", "2026-12-16T10:00:00", "2026-12-18T09:00:00"])
        let m = o[1]
        #expect(m.ev.title == "Stand-up (later)")
        #expect(m.ev.location == "Zasedačka") // inherited from the master (D-101)
        #expect(m.ev.id == "O1" && m.recurrenceId == "2026-12-16T09:00:00" && m.recurring)
        #expect(m.startAt == utc("2026-12-16T09:00:00Z")) // 10:00 in Prague
    }

    @Test func leavesOutHiddenCalendarsAndOverridesOfADeletedSeries() {
        var s = standup(); s.deleted = "5.0000.a"
        var o1 = moved; o1["recurrence_id"] = "2026-12-16T09:00"
        #expect(occ([s, ov("O1", o1)], "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z").isEmpty)
        #expect(occ([standup()], "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z", ["C1": calT(hidden: true)]).isEmpty)
    }

    @Test func coversTheDaysOfAMultiDayAllDayEvent() throws {
        let o = try #require(occ([rec("A", ["uid": "a", "title": "Chata", "start": "2026-12-19", "end": "2026-12-21"])], "2026-12-14T00:00:00Z", "2026-12-28T00:00:00Z").first)
        #expect(o.allDay)
        #expect(daysOf(o, device: prg) == ("2026-12-19", "2026-12-20"))
    }

    @Test func findsTheSelectedOccurrenceAlsoWhenItsOverrideMovedFarAway() {
        let recs = [standup(), ov("O1", ["recurrence_id": "2026-12-16T09:00", "start": "2026-12-30T15:00", "start_tz": "Europe/Prague", "end": "2026-12-30T16:00", "end_tz": "Europe/Prague"])]
        #expect(findOcc(recs, cals: ["C1": calT(hidden: true)], id: "S", rid: "2026-12-16T09:00:00", device: prg)?.start == "2026-12-30T15:00:00")
        #expect(findOcc(recs, cals: cals, id: "S", rid: "2026-12-17T09:00", device: prg)?.start == "2026-12-17T09:00:00")
        #expect(findOcc(recs, cals: cals, id: "nope", rid: nil, device: prg) == nil)
    }

    @Test func overlappingEventsGoSideBySide() {
        let e = [(9.0, 11.0), (10.0, 12.0), (10.5, 11.0), (13.0, 14.0)].map { (Date(timeIntervalSince1970: $0.0 * 3600), Date(timeIntervalSince1970: $0.1 * 3600)) }
        let placed = layoutDay(e, start: { $0.0 }, end: { $0.1 })
        #expect(placed.map(\.col) == [0, 1, 2, 0])
        #expect(placed.map(\.cols) == [3, 3, 3, 1])
    }

    @Test func wallClockArithmeticAndInstantsAcrossDst() {
        #expect(shiftWall("2026-03-28T23:30", 60) == "2026-03-29T00:30")
        #expect(wallDiff("2026-12-14T09:00:00", "2026-12-14T10:15") == 75)
        #expect(instantOf("2026-03-29T03:30", "Europe/Prague") == utc("2026-03-29T01:30:00Z"))
        #expect(instantOf("2026-03-29T02:30", "Europe/Prague") == utc("2026-03-29T01:30:00Z")) // in the gap: moved past it, as cal-core
        #expect(wallIn(utc("2026-07-01T10:00:00Z"), "Europe/Prague") == "2026-07-01T12:00")
        #expect(weekStart("2026-12-19", first: 1) == "2026-12-14")
        #expect(weekStart("2026-12-19", first: 7) == "2026-12-13")
        #expect(addDays("2026-12-19", 1) == "2026-12-20")
        #expect(addDays("2026-12-31", 1) == "2027-01-01")
        #expect(weekday("2026-12-20") == 7)
    }

    @Test func recognisesPresetsAndKeepsTheEnd() {
        #expect(rulePreset("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR") == .weekdays)
        #expect(rulePreset("FREQ=WEEKLY;INTERVAL=2;BYDAY=WE") == .biweekly)
        #expect(rulePreset("FREQ=MONTHLY;BYDAY=2TU") == .custom)
        #expect(presetRule(.weekly, start: "2026-12-16T10:00", old: "FREQ=DAILY;COUNT=5") == "FREQ=WEEKLY;BYDAY=WE;COUNT=5")
        #expect(presetRule(.none, start: "2026-12-16", old: "FREQ=DAILY") == nil)
    }

    @Test func writesUntilAsRfc5545Wants() throws {
        #expect(withEnd("FREQ=DAILY;COUNT=3", .until("2026-12-31"), start: "2026-12-14T09:00", startTz: "Europe/Prague") == "FREQ=DAILY;UNTIL=20261231T225959Z")
        #expect(withEnd("FREQ=DAILY", .until("2026-12-31"), start: "2026-12-14", startTz: nil) == "FREQ=DAILY;UNTIL=20261231")
        #expect(withEnd("FREQ=DAILY", .until("2026-12-31"), start: "2026-12-14T09:00", startTz: nil) == "FREQ=DAILY;UNTIL=20261231T235959")
        #expect(ruleEnd("FREQ=DAILY;UNTIL=20261231T225959Z") == .until("2026-12-31"))
        #expect(ruleEnd("FREQ=DAILY;COUNT=4") == .count(4))
        try validate(series: SeriesIn(start: "2026-12-14T09:00", startTz: "Europe/Prague", end: "2026-12-14T10:00", endTz: "Europe/Prague",
                                      rrule: "FREQ=DAILY;UNTIL=20261231T225959Z", rdates: [], exdates: []))
    }

    @Test func thisOneMakesAnOverrideWithOnlyTheChangedFields() throws {
        let recs = [standup()]
        let ch = editOccurrence(recs, occOf(recs, "2026-12-16"), scope: .this, patch: ["title": .string("Demo")], newId: ids())
        let e = try #require(ch.count == 1 ? ch[0] : nil)
        #expect(e.fields["series_id"]?.string == "S")
        #expect(e.fields["recurrence_id"]?.string == "2026-12-16T09:00:00")
        #expect(e.fields["title"]?.string == "Demo" && e.fields["uid"]?.string == "standup@x")
        #expect(e.fields["location"] == nil && e.id != "S")
    }

    @Test func thisAndFollowingSplitsTheSeries() {
        let m = standup(["exdates": ["2026-12-15T09:00", "2026-12-21T09:00"]])
        let recs = [m, ov("O1", ["recurrence_id": "2026-12-22T09:00", "start": "2026-12-22T11:00", "start_tz": "Europe/Prague", "end": "2026-12-22T11:30", "end_tz": "Europe/Prague"])]
        let ch = editOccurrence(recs, occOf(recs, "2026-12-17"), scope: .following,
                                patch: ["start": .string("2026-12-17T10:00"), "end": .string("2026-12-17T10:30")], newId: ids())
        let (old, neu, delOv, newOv) = (ch[0], ch[1], ch[2], ch[3])
        #expect(old.id == "S")
        #expect(old.fields["rrule"]?.string == "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261217T075959Z")
        #expect(old.fields["exdates"] == .array([.string("2026-12-15T09:00")]))
        #expect(neu.fields["split_from"]?.string == "S")
        #expect(neu.fields["start"]?.string == "2026-12-17T10:00" && neu.fields["end"]?.string == "2026-12-17T10:30")
        #expect(neu.fields["rrule"]?.string == "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR")
        #expect(neu.fields["exdates"] == .array([.string("2026-12-21T10:00")]))
        #expect(neu.fields["title"]?.string == "Stand-up" && neu.fields["uid"]?.string != "standup@x")
        #expect(delOv.id == "O1" && delOv.delete)
        #expect(newOv.fields["series_id"]?.string == neu.id && newOv.fields["uid"] == neu.fields["uid"])
        #expect(newOv.fields["recurrence_id"]?.string == "2026-12-22T10:00" && newOv.fields["start"]?.string == "2026-12-22T12:00")
        // the two series together still give one stand-up a day, the new ones an hour later
        var s = m
        for (k, v) in old.fields { s.fields[k] = Field(v: v, hlc: "2000.0000.a") }
        let after = [s, Rec(entity: "event", id: neu.id, listId: "C1", seq: 1, fields: neu.fields.mapValues { Field(v: $0, hlc: h) })]
        #expect(occ(after, "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z").map(\.start)
                == ["2026-12-14T09:00:00", "2026-12-16T09:00:00", "2026-12-17T10:00:00", "2026-12-18T10:00:00"])
    }

    @Test func thisAndFollowingSharesCount() {
        let recs = [standup(["rrule": "FREQ=DAILY;COUNT=10"])]
        let ch = editOccurrence(recs, occOf(recs, "2026-12-17"), scope: .following, patch: ["title": .string("Later")], newId: ids())
        #expect(ch[0].fields["rrule"]?.string == "FREQ=DAILY;COUNT=3")
        #expect(ch[1].fields["rrule"]?.string == "FREQ=DAILY;COUNT=7")
    }

    @Test func allMovesTheMasterTheExdatesAndEveryOverride() {
        let recs = [standup(["exdates": ["2026-12-15T09:00"]]), ov("O1", ["recurrence_id": "2026-12-16T09:00", "title": "Demo"])]
        let ch = editOccurrence(recs, occOf(recs, "2026-12-17"), scope: .all, patch: ["start": .string("2026-12-17T09:30"), "end": .string("2026-12-17T10:00")], newId: ids())
        #expect(ch[0].id == "S" && ch[0].fields["start"]?.string == "2026-12-14T09:30" && ch[0].fields["end"]?.string == "2026-12-14T10:00")
        #expect(ch[0].fields["exdates"] == .array([.string("2026-12-15T09:30")]))
        #expect(ch[1].id == "O1" && ch[1].delete)
        #expect(ch[2].fields["recurrence_id"]?.string == "2026-12-16T09:30" && ch[2].fields["title"]?.string == "Demo")
    }

    @Test func allWithoutATimeChangeTouchesOnlyTheMasterAndFollowingOnTheFirstIsAll() {
        let recs = [standup(), ov("O1", ["recurrence_id": "2026-12-16T09:00", "title": "Demo"])]
        #expect(editOccurrence(recs, occOf(recs, "2026-12-17"), scope: .all, patch: ["location": .string("Online")], newId: ids())
                == [Edit(entity: "event", id: "S", listId: "C1", fields: ["location": .string("Online")])])
        #expect(editOccurrence(recs, occOf(recs, "2026-12-14"), scope: .following, patch: ["title": .string("X")], newId: ids())
                == [Edit(entity: "event", id: "S", listId: "C1", fields: ["title": .string("X")])])
    }

    @Test func deletesOneAsExdateTheFollowingByEndingTheSeriesAllToTheTrash() {
        let recs = [standup(), ov("O1", ["recurrence_id": "2026-12-22T09:00", "title": "Demo"])]
        #expect(deleteOccurrence(recs, occOf(recs, "2026-12-16"), scope: .this)
                == [Edit(entity: "event", id: "S", listId: "C1", fields: ["exdates": .array([.string("2026-12-16T09:00:00")])])])
        let f = deleteOccurrence(recs, occOf(recs, "2026-12-17"), scope: .following)
        #expect(f[0].fields["rrule"]?.string == "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261217T075959Z")
        #expect(f[1].id == "O1" && f[1].delete)
        #expect(deleteOccurrence(recs, occOf(recs, "2026-12-17"), scope: .all).map { "\($0.id):\($0.delete)" } == ["S:true", "O1:true"])
    }

    @Test func movingToAnotherCalendarCopiesTheSeriesAndAlarmsAndTrashesTheOld() throws {
        let alarm = Rec(entity: "event_alarm", id: "A1", listId: "C1", seq: 1, fields: ["event_id": Field(v: .string("S"), hlc: h), "offset_min": Field(v: .number(-15), hlc: h)])
        let recs = [standup(), ov("O1", ["recurrence_id": "2026-12-16T09:00", "title": "Demo"]), alarm]
        let (ch, nid) = try #require(moveEvent(recs, masterId: "S", calendarId: "C2", newId: ids()))
        #expect(ch[0].id == nid)
        #expect(ch.prefix(3).allSatisfy { $0.listId == "C2" && !$0.delete })
        #expect(ch[1].fields["series_id"]?.string == nid && ch[2].fields["event_id"]?.string == nid)
        #expect(ch.dropFirst(3).map { "\($0.id):\($0.listId):\($0.delete)" } == ["O1:C1:true", "S:C1:true"])
        #expect(moveEvent(recs, masterId: "S", calendarId: "C1", newId: ids()) == nil)
    }

    @Test func calendarsReadTheMembersOwnRow() {
        let c = Rec(entity: "calendar", id: "C1", listId: "C1", seq: 1, fields: ["name": Field(v: .string("Práce"), hlc: h), "color": Field(v: .string("#1b8a3d"), hlc: h)])
        let mine = Rec(entity: "calendar_member", id: "M1", listId: "C1", seq: 1, fields: [
            "role": Field(v: .string("write"), hlc: h), "hidden": Field(v: .bool(true), hlc: h), "color": Field(v: .string("#c0204a"), hlc: h),
            "default_alarms": Field(v: .object(["timed": .array([.number(-10)]), "all_day": .array([])]), hlc: h),
        ])
        let t = toCalendar(c, mine: mine, members: 2)
        #expect(t.role == .write && t.hidden && t.color == "#c0204a" && t.shared)
        #expect(t.defaultAlarms == CalAlarms(timed: [-10], allDay: []))
        #expect(toCalendar(c, mine: nil, members: 1).role == .read)
    }
}

extension CalendarModelTests {
    @Test func calDataOrdersOwnCalendarsFirstAndSkipsTrashedOnes() {
        func f(_ d: [String: JSONValue]) -> [String: Field] { d.mapValues { Field(v: $0, hlc: h) } }
        let recs = [
            Rec(entity: "calendar", id: "B", listId: "B", seq: 1, fields: f(["name": .string("Sdílený"), "position": .string("a")])),
            Rec(entity: "calendar", id: "A", listId: "A", seq: 1, fields: f(["name": .string("Osobní"), "position": .string("b")])),
            Rec(entity: "calendar", id: "X", listId: "X", seq: 1, fields: f(["name": .string("Pryč")]), deleted: "9.0000.a"),
            Rec(entity: "calendar_member", id: "m1", listId: "A", seq: 1, fields: f(["user_id": .string("u"), "role": .string("owner")])),
            Rec(entity: "calendar_member", id: "m2", listId: "B", seq: 1, fields: f(["user_id": .string("u"), "role": .string("read")])),
            Rec(entity: "calendar_member", id: "m3", listId: "B", seq: 1, fields: f(["user_id": .string("v"), "role": .string("owner")])),
            Rec(entity: "event", id: "e1", listId: "A", seq: 1), Rec(entity: "event", id: "e2", listId: "X", seq: 1),
            Rec(entity: "event_alarm", id: "a1", listId: "A", seq: 1, fields: f(["event_id": .string("e1"), "offset_min": .number(-5)])),
        ]
        let d = CalData(records: recs, userId: "u")
        #expect(d.calendars.map(\.id) == ["A", "B"])
        #expect(d.calMap["B"]?.shared == true && d.canEdit("A") && !d.canEdit("B"))
        #expect(d.defaultCalendar?.id == "A")
        #expect(d.events.map(\.id) == ["e1"])
        #expect(d.alarmsOf("e1").map(\.offsetMin) == [-5])
    }

    @Test func followEditFindsTheSplitSeriesOrTheMovedRecurrence() {
        let recs = [standup()]
        let o = occOf(recs, "2026-12-17")
        let patch: Patch = ["start": .string("2026-12-17T10:00"), "end": .string("2026-12-17T10:30")]
        let split = editOccurrence(recs, o, scope: .following, patch: patch, newId: ids())
        #expect(followEdit(o, patch: patch, edits: split, scope: .following) == (split[1].id, "2026-12-17T10:00"))
        let all = editOccurrence(recs, o, scope: .all, patch: patch, newId: ids())
        #expect(followEdit(o, patch: patch, edits: all, scope: .all) == ("S", "2026-12-17T10:00"))
    }
}
