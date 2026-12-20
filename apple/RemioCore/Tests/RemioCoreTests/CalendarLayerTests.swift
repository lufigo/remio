import Foundation
import Testing
@testable import RemioCore

/// Calendar step 2: search, the task layer, dragging and the alarms of events (D-092, D-094, D-095).
struct CalendarLayerTests {
    let base = CalendarModelTests()
    var prg: TimeZone { base.prg }

    func cal(_ recs: [Rec], alarms: [EventAlarm] = [], hidden: Bool = false) -> CalData {
        CalData(userId: "U1", calendars: [base.calT(hidden: hidden)], events: recs, alarms: alarms)
    }
    func task(_ id: String, date: String?, time: String? = nil, list: String = "L1", done: Bool = false, title: String? = nil) -> TaskItem {
        TaskItem(id: id, listId: list, title: title ?? id, notes: "", remindDate: date, remindTime: time, urgent: false, flagged: false,
                 priority: 0, completedAt: done ? "2026-12-20T10:00:00Z" : nil, position: "a", parentId: nil, recurring: false, rule: nil,
                 assigneeId: nil, createdBy: nil, earlyOffsetMin: nil)
    }
    let lists = [TaskList(id: "L1", name: "Domov", color: "#34c759", icon: nil, position: "a"),
                 TaskList(id: "L2", name: "Práce", color: nil, icon: nil, position: "b")]

    // MARK: search

    @Test func searchFindsSeriesOnceUpcomingFirstAndNeverBusyTime() {
        var busy = base.rec("B", ["title": "Tajná porada", "start": "2026-12-21T10:00", "end": "2026-12-21T11:00"])
        busy.busy = true
        let recs = [
            base.standup(),
            base.ov("O1", ["recurrence_id": "2026-12-16T09:00", "title": "Stand-up navíc"]),
            base.rec("P", ["title": "Porada vedení", "notes": "stand-up shrnutí", "start": "2026-12-01T10:00", "end": "2026-12-01T11:00"]),
            base.rec("F", ["title": "Výroční porada", "location": "Zasedačka", "start": "2027-01-10", "end": "2027-01-11"]),
            base.rec("D", ["title": "Porada", "start": "2026-12-22T10:00", "end": "2026-12-22T11:00"], deleted: "x"),
            busy,
        ]
        let c = cal(recs)
        #expect(searchEvents(c, query: "porada", today: "2026-12-20").map(\.id) == ["F", "P"])
        // accents and case do not matter, a match in the place or notes counts, the series is found once, the past latest first
        #expect(searchEvents(c, query: "STAND up", today: "2026-12-20").map(\.id) == ["S", "P"])
        #expect(searchEvents(c, query: "zasedacka", today: "2026-12-20").map(\.id) == ["F", "S"])
        #expect(searchEvents(c, query: "tajna", today: "2026-12-20").isEmpty)
        #expect(searchEvents(c, query: "  ", today: "2026-12-20").isEmpty)
        #expect(searchEvents(c, query: "stand", today: "2026-12-20").first { $0.id == "S" }?.recurring == true)
    }

    // MARK: tasks as a layer

    @Test func taskLayerKeepsDatedTasksOfListsTurnedOnDoneOnesToo() {
        let tasks = [
            task("A", date: "2026-12-21", time: "09:30"), task("B", date: "2026-12-21"), task("C", date: "2026-12-21", time: "08:00", done: true),
            task("D", date: nil), task("E", date: "2026-12-28"), task("F", date: "2026-12-22", list: "L2"), task("G", date: "2026-12-21", list: "gone"),
            task("H", date: "2026-12-21", time: "25:00"),
        ]
        let all = taskItems(tasks, lists: lists, off: [], from: "2026-12-21", to: "2026-12-28", device: prg)
        #expect(all.map(\.task.id) == ["B", "H", "C", "A", "F"])
        #expect(all.first { $0.task.id == "H" }?.time == nil) // a broken time is untimed
        #expect(all.first { $0.task.id == "A" }?.startAt == ISO8601DateFormatter().date(from: "2026-12-21T08:30:00Z"))
        #expect(all.first { $0.task.id == "F" }?.color == "#8e8e93")
        #expect(taskItems(tasks, lists: lists, off: ["L1"], from: "2026-12-21", to: "2026-12-28", device: prg).map(\.task.id) == ["F"])
    }

    @Test func droppingATaskChangesOnlyWhatMoved() {
        let t = task("A", date: "2026-12-21", time: "09:30")
        #expect(taskMoveFields(t, date: "2026-12-22", time: nil, keepTime: true) == ["remind_date": .string("2026-12-22"), "remind_time": .string("09:30")])
        #expect(taskMoveFields(t, date: "2026-12-21", time: "11:15", keepTime: false) == ["remind_date": .string("2026-12-21"), "remind_time": .string("11:15")])
        #expect(taskMoveFields(t, date: "2026-12-21", time: "09:30", keepTime: false) == nil)
        #expect(taskMoveFields(task("B", date: "2026-12-21"), date: "2026-12-21", time: nil, keepTime: true) == nil)
    }

    // MARK: dragging

    @Test func dragSnapsToFifteenMinutes() {
        #expect(snappedMinutes(points: 26, hourHeight: 52) == 30)
        #expect(snappedMinutes(points: 6, hourHeight: 52) == 0)
        #expect(snappedMinutes(points: -10, hourHeight: 52) == -15)
        #expect(snappedMinutes(points: 100, hourHeight: 0) == 0)
    }

    @Test func movingKeepsTheLengthAndTheZones() throws {
        let o = base.occOf([base.standup()], "2026-12-16")
        #expect(movePatch(o, days: 0, minutes: 0, device: prg) == nil)
        #expect(movePatch(o, days: 1, minutes: 45, device: prg) == ["start": .string("2026-12-17T09:45"), "end": .string("2026-12-17T10:15")])
        // a New York event dragged on a Prague screen keeps its own zone's wall time
        let ny = base.rec("N", ["title": "Call", "start": "2026-12-16T09:00", "start_tz": "America/New_York", "end": "2026-12-16T10:00", "end_tz": "America/New_York"])
        let n = base.occOf([ny], "2026-12-16")
        #expect(movePatch(n, days: 0, minutes: -60, device: prg) == ["start": .string("2026-12-16T08:00"), "end": .string("2026-12-16T09:00")])
        // across the spring change a day later is the same wall time
        let s = base.rec("Z", ["title": "Ráno", "start": "2027-03-27T08:00", "start_tz": "Europe/Prague", "end": "2027-03-27T09:00", "end_tz": "Europe/Prague"])
        let z = base.occOf([s], "2027-03-27")
        #expect(movePatch(z, days: 1, minutes: 0, device: prg) == ["start": .string("2027-03-28T08:00"), "end": .string("2027-03-28T09:00")])
        let allDay = base.occOf([base.rec("A", ["title": "Dovolená", "start": "2026-12-16", "end": "2026-12-18"])], "2026-12-16")
        #expect(movePatch(allDay, days: 2, minutes: 30, device: prg) == ["start": .string("2026-12-18"), "end": .string("2026-12-20")])
        #expect(movePatch(allDay, days: 0, minutes: 30, device: prg) == nil)
    }

    @Test func onlyWritableNonBusyEventsDrag() {
        let o = base.occOf([base.standup()], "2026-12-16")
        #expect(canDrag(o, cal: cal([base.standup()])))
        var ro = base.calT(); ro.role = .read
        #expect(!canDrag(o, cal: CalData(userId: "U1", calendars: [ro], events: [], alarms: [])))
        var b = o; b.ev.busy = true
        #expect(!canDrag(b, cal: cal([base.standup()])))
    }

    // MARK: alarms of events

    func alarm(_ id: String, event: String, offset: Int?, at: String? = nil, urgent: Bool = false) -> EventAlarm {
        EventAlarm(id: id, calendarId: "C1", eventId: event, offsetMin: offset, at: at, urgent: urgent)
    }
    func utc(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }

    @Test func seriesAlarmsRingForEveryOccurrenceWithinTheHorizon() {
        let c = cal([base.standup(["exdates": ["2026-12-15T09:00"]])], alarms: [alarm("A1", event: "S", offset: -15)])
        let r = Reminders.planEvents(c, now: utc("2026-12-14T08:00:00Z"), horizon: 3 * 86_400, device: prg)
        // Mon 14 (already rung: 8:45 Prague is 7:45Z, before now), Tue 15 left out, Wed 16, Thu 17
        #expect(r.map(\.at) == [utc("2026-12-16T07:45:00Z"), utc("2026-12-17T07:45:00Z")])
        #expect(r.allSatisfy { $0.kind == .event && $0.eventId == "S" && $0.title == "Stand-up" && $0.taskId.isEmpty })
        #expect(Set(r.map(\.key)).count == 2)
        #expect(r[0].recurrenceId == "2026-12-16T09:00:00")
        #expect(r[0].startsAt == utc("2026-12-16T08:00:00Z"))
    }

    @Test func allDayFixedAndOverrideAlarms() {
        let day = base.rec("D", ["title": "Narozeniny", "start": "2026-12-18", "end": "2026-12-19"])
        let fixed = base.rec("F", ["title": "Let", "start": "2026-12-19T06:00", "start_tz": "Europe/Prague", "end": "2026-12-19T08:00", "end_tz": "Europe/Prague"])
        let ov = base.ov("O1", ["recurrence_id": "2026-12-16T09:00", "start": "2026-12-16T11:00", "start_tz": "Europe/Prague", "end": "2026-12-16T11:30", "end_tz": "Europe/Prague"])
        let c = cal([day, fixed, base.standup(["rrule": "FREQ=DAILY;COUNT=3"]), ov], alarms: [
            alarm("A1", event: "D", offset: -900), alarm("A2", event: "D", offset: 540, urgent: true),
            alarm("A3", event: "F", offset: nil, at: "2026-12-18T20:00:00.000Z"),
            alarm("A4", event: "O1", offset: -60),
        ])
        let r = Reminders.planEvents(c, now: utc("2026-12-15T12:00:00Z"), horizon: 7 * 86_400, device: prg)
        let got = r.map { "\($0.key)@\(ISO8601DateFormatter().string(from: $0.at))" }
        #expect(got == [
            "ev:A4:2026-12-16T09:00:00@2026-12-16T09:00:00Z", // the moved occurrence's own alarm, an hour before 11:00 Prague
            "ev:A1:@2026-12-17T08:00:00Z", // the day before at 9:00
            "ev:A2:@2026-12-18T08:00:00Z", // on the day at 9:00
            "ev:A3@2026-12-18T20:00:00Z",
        ])
        #expect(r.first { $0.key.hasPrefix("ev:A2") }?.rings == true)
        #expect(r.first { $0.key.hasPrefix("ev:A2") }?.allDay == true)
    }

    @Test func hiddenCalendarsBusyTimeAndCancelledOccurrencesStayQuiet() {
        let a = [alarm("A1", event: "S", offset: -15)]
        let now = utc("2026-12-14T00:00:00Z")
        #expect(Reminders.planEvents(cal([base.standup()], alarms: a, hidden: true), now: now, device: prg).isEmpty)
        var b = base.standup(); b.busy = true
        #expect(Reminders.planEvents(cal([b], alarms: a), now: now, device: prg).isEmpty)
        let cancelled = base.ov("O", ["recurrence_id": "2026-12-14T09:00", "status": "cancelled"])
        let r = Reminders.planEvents(cal([base.standup(["rrule": "FREQ=DAILY;COUNT=2"]), cancelled], alarms: a), now: now, device: prg)
        #expect(r.map(\.recurrenceId) == ["2026-12-15T09:00:00"])
        #expect(Reminders.planEvents(cal([base.standup()]), now: now, device: prg).isEmpty)
    }

    @Test func tasksAndEventsShareTheWindow() {
        func r(_ key: String, _ at: TimeInterval, urgent: Bool = false, kind: ReminderKind) -> Reminder {
            Reminder(key: key, taskId: kind == .event ? "" : key, kind: kind, at: Date(timeIntervalSince1970: at), urgent: urgent, title: key)
        }
        let merged = Reminders.merge([r("t1", 30, kind: .due), r("t2", 10, urgent: true, kind: .due)], [r("e1", 20, urgent: true, kind: .event), r("e2", 5, kind: .event)])
        #expect(merged.map(\.key) == ["e2", "t2", "e1", "t1"])
        let kept = Reminders.fit(merged, slots: 8) { $0.rings ? 1 + Reminders.urgentRepeats : 1 }
        #expect(kept.map(\.key) == ["e2", "t2"]) // e1 would need 6 more slots: the window stops before it
        #expect(r("x", 0, urgent: true, kind: .early).rings == false)
    }

    @Test func parsesTheServersInstants() {
        #expect(parseInstant("2026-12-18T20:00:00.000Z") == utc("2026-12-18T20:00:00Z"))
        #expect(parseInstant("2026-12-18T21:00:00+01:00") == utc("2026-12-18T20:00:00Z"))
        #expect(parseInstant("nonsense") == nil)
    }

    // MARK: converting (D-095)

    @Test func eventFromTaskTakesTheTimeForAnHourOrTheDateAsAllDay() {
        var t = task("T", date: "2026-12-21", time: "14:30:00", title: "Zavolat")
        t.notes = "číslo v kontaktech"
        let timed = eventFromTask(t, today: "2026-12-20", tz: "Europe/Prague")
        #expect(timed["start"] == .string("2026-12-21T14:30") && timed["end"] == .string("2026-12-21T15:30"))
        #expect(timed["start_tz"] == .string("Europe/Prague") && timed["title"] == .string("Zavolat") && timed["notes"] == .string("číslo v kontaktech"))
        let day = eventFromTask(task("D", date: "2026-12-21"), today: "2026-12-20", tz: "Europe/Prague")
        #expect(day["start"] == .string("2026-12-21") && day["end"] == .string("2026-12-22") && day["start_tz"] == .null)
        let undated = eventFromTask(task("U", date: nil), today: "2026-12-20", tz: "Europe/Prague")
        #expect(undated["start"] == .string("2026-12-20") && undated["end"] == .string("2026-12-21"))
    }

    @Test func taskFromEventUsesTheViewersWallTimeAndKeepsThePlace() {
        let o = base.occOf([base.standup(["notes": "agenda"])], "2026-12-16")
        #expect(taskFromEvent(o, device: prg) == ["notes": .string("agenda\nZasedačka"), "remind_date": .string("2026-12-16"), "remind_time": .string("09:00")])
        // seen from London the same instant is an hour earlier: task time floats, so it takes the viewer's wall time
        #expect(taskFromEvent(o, device: TimeZone(identifier: "Europe/London")!)["remind_time"] == .string("08:00"))
        let allDay = base.occOf([base.rec("A", ["title": "Výlet", "notes": "", "start": "2026-12-16", "end": "2026-12-17"])], "2026-12-16")
        #expect(taskFromEvent(allDay, device: prg) == ["notes": .string(""), "remind_date": .string("2026-12-16"), "remind_time": .null])
    }

    @Test func linksAreFoundFromEitherEndAndTrashedOnesAreNot() {
        func link(_ id: String, _ f: [String: JSONValue], deleted: String? = nil) -> Rec {
            Rec(entity: Entities.link, id: id, listId: id, seq: 1, fields: f.mapValues { Field(v: $0, hlc: "h") }, deleted: deleted)
        }
        let recs = [
            link("K1", convertedLink(from: (type: "task", id: "T"), to: (type: "event", id: "E"))),
            link("K2", convertedLink(from: (type: "event", id: "E"), to: (type: "task", id: "T2"))),
            link("K3", convertedLink(from: (type: "event", id: "E"), to: (type: "task", id: "T3")), deleted: "x"),
            base.rec("E", ["title": "x"]),
        ]
        #expect(linksOf(recs, type: "event", id: "E") == [LinkEnd(linkId: "K1", type: "task", id: "T", kind: "converted"),
                                                          LinkEnd(linkId: "K2", type: "task", id: "T2", kind: "converted")])
        #expect(linksOf(recs, type: "task", id: "T") == [LinkEnd(linkId: "K1", type: "event", id: "E", kind: "converted")])
        #expect(linksOf(recs, type: "task", id: "T3").isEmpty)
    }
}
