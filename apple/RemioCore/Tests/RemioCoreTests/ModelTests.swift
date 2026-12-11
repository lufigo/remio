import Foundation
import Testing
@testable import RemioCore

private func rule(_ freq: String = "day", _ interval: Int = 1, weekdays: [Int]? = nil, monthday: Int? = nil, completion: Bool = false, end: RepeatEnd = .never) -> RepeatRule {
    RepeatRule(freq: freq, interval: interval, weekdays: weekdays, monthday: monthday, completionMode: completion, end: end)
}

/// Same cases as web/test/recurrence.test.ts and Android RecurrenceTest.
struct RecurrenceTests {
    @Test func stepDaysWeeksMonthsYears() {
        #expect(step(rule("day", 3), from: "2026-11-29") == "2026-12-02")
        #expect(step(rule("week", 2), from: "2026-12-30") == "2027-01-13")
        let m = rule("month", monthday: 31)
        #expect(step(m, from: "2027-01-31") == "2027-02-28")
        #expect(step(m, from: "2027-02-28") == "2027-03-31") // back to the 31st
        #expect(step(rule("month"), from: "2026-12-15") == "2027-01-15")
        #expect(step(rule("month", 13), from: "2026-01-10") == "2027-02-10")
        #expect(step(rule("year"), from: "2028-02-29") == "2029-02-28")
        #expect(step(rule("year", 4), from: "2024-02-29") == "2028-02-29")
    }

    @Test func stepWeekdays() {
        let mw = rule("week", weekdays: [1, 3])
        #expect(step(mw, from: "2026-11-30") == "2026-12-02") // Mon -> Wed
        #expect(step(mw, from: "2026-12-02") == "2026-12-07") // Wed -> next Mon
        #expect(step(mw, from: "2026-12-01") == "2026-12-02")
        #expect(step(rule("week", 2, weekdays: [1, 3]), from: "2026-12-02") == "2026-12-14")
        #expect(step(rule("week", weekdays: [7]), from: "2026-11-29") == "2026-12-06")
    }

    @Test func advanceScheduleAndCompletion() {
        let today = "2026-11-28"
        #expect(advance(rule(), due: "2026-11-28", today: today)?.date == "2026-11-29")
        #expect(advance(rule(), due: "2026-11-20", today: today)?.date == "2026-11-29")
        #expect(advance(rule("week"), due: "2026-11-23", today: today)?.date == "2026-11-30")
        #expect(advance(rule(), due: "2026-12-05", today: today)?.date == "2026-12-06")
        #expect(advance(rule(), due: nil, today: today)?.date == "2026-11-29")
        #expect(advance(rule("week", completion: true), due: "2026-10-01", today: today)?.date == "2026-12-05")
    }

    @Test func advanceEnds() {
        let byDate = rule(end: .onDate("2026-11-29"))
        #expect(advance(byDate, due: "2026-11-28", today: "2026-11-28")?.date == "2026-11-29")
        #expect(advance(byDate, due: "2026-11-29", today: "2026-11-29") == nil)
        let a = advance(rule(end: .count(2)), due: "2026-11-28", today: "2026-11-28")!
        #expect(a.rule.end == .count(1))
        #expect(advance(a.rule, due: a.date, today: a.date) == nil) // the last occurrence completes the task
    }

    @Test func parseRoundTripAndRejectsGarbage() throws {
        let r = rule("week", 2, weekdays: [3, 1], end: .count(5))
        #expect(RepeatRule.parse(r.json) == rule("week", 2, weekdays: [1, 3], end: .count(5)))
        func json(_ s: String) throws -> JSONValue { try JSONDecoder().decode(JSONValue.self, from: Data(s.utf8)) }
        #expect(RepeatRule.parse(try json(#"{"freq":"hour"}"#)) == nil)
        #expect(RepeatRule.parse(try json(#"{"freq":"day","interval":0}"#)) == nil)
        #expect(RepeatRule.parse(try json(#"{"freq":"week","weekdays":[8]}"#)) == nil)
    }
}

struct DayTests {
    @Test func epochDaysAndWeekdays() {
        #expect(Day("1970-01-01")!.epochDay == 0)
        #expect(Day("1970-01-01")!.weekday == 4) // Thursday
        #expect(Day("2026-11-30")!.weekday == 1) // Monday
        #expect(Day(epochDay: Day("2028-02-29")!.epochDay) == Day("2028-02-29"))
        #expect(Day("2026-12-31")!.adding(days: 1).description == "2027-01-01")
        #expect(Day("2027-02-30") == nil && Day("garbage") == nil)
    }
}

private func task(_ id: String, list: String = "l1", _ fields: [String: JSONValue], deleted: String? = nil) -> Rec {
    var f = fields.mapValues { Field(v: $0, hlc: "1.0000.x") }
    if f["title"] == nil { f["title"] = Field(v: .string(id), hlc: "1.0000.x") }
    if f["position"] == nil { f["position"] = Field(v: .string("a" + id), hlc: "1.0000.x") }
    return Rec(entity: "task", id: id, listId: list, fields: f, deleted: deleted)
}

private func list(_ id: String, _ pos: String, deleted: String? = nil) -> Rec {
    Rec(entity: "list", id: id, listId: id, fields: ["name": Field(v: .string(id), hlc: "1.0000.x"), "position": Field(v: .string(pos), hlc: "1.0000.x")], deleted: deleted)
}

struct LibraryTests {
    let today = "2026-12-11"

    @Test func smartListsFollowTheWebRules() {
        let lib = Library(records: [
            list("l1", "a1"),
            task("late", ["remind_date": .string("2026-12-10")]),
            task("now", ["remind_date": .string("2026-12-11"), "remind_time": .string("09:00")]),
            task("later", ["remind_date": .string("2026-12-20"), "urgent": .bool(true)]),
            task("plain", [:]),
            task("done", ["remind_date": .string("2026-12-11"), "completed_at": .string("2026-12-11T08:00:00Z")]),
        ], today: today)
        #expect(lib.tasks(in: .today).map(\.id) == ["late", "now"])
        #expect(lib.tasks(in: .scheduled).map(\.id) == ["late", "now", "later"])
        #expect(lib.tasks(in: .urgent).map(\.id) == ["later"])
        #expect(lib.count(.all) == 4 && lib.count(.done) == 1)
        #expect(lib.open(in: "l1").count == 4)
    }

    @Test func trashedListsHideTheirTasksAndSubtasksStayUnderTheParent() {
        let lib = Library(records: [
            list("l1", "a1"), list("gone", "a2", deleted: "5.0000.x"),
            task("p", [:]), task("s1", ["parent_id": .string("p")]),
            task("s2", ["parent_id": .string("p"), "completed_at": .string("x")]),
            task("orphan", list: "gone", [:]), task("binned", [:], deleted: "5.0000.x"),
        ], today: today)
        #expect(lib.lists.map(\.id) == ["l1"])
        #expect(lib.tasks.map(\.id) == ["p"])
        #expect(lib.subtaskCount["p"]?.open == 1 && lib.subtaskCount["p"]?.total == 2)
        #expect(lib.subtasks["p"]?.count == 2)
    }

    @Test func newPositionsGoAfterTheLast() {
        let lib = Library(records: [list("l1", "a1"), task("x", ["position": .string("a5")])], today: today)
        #expect(lib.nextTaskPosition(in: "l1") > "a5")
        #expect(lib.nextListPosition > "a1")
    }
}

struct EditsTests {
    let today = "2026-12-11"
    let now = Date(timeIntervalSince1970: 1_800_000_000)

    @Test func completingAndReopeningAPlainTask() {
        let t = task("t", [:]).asTask
        let done = Edits.toggleDone(t, userId: "u1", today: today, now: now)
        #expect(done.count == 1 && done[0].fields["completed_by"] == .string("u1"))
        var d = t
        d.completedAt = "x"
        #expect(Edits.toggleDone(d, userId: "u1", today: today).first?.fields["completed_at"] == .null)
    }

    @Test func completingARecurringTaskLogsTheOccurrenceAndMovesTheDate() {
        let t = task("t", ["remind_date": .string("2026-12-11"), "repeat_rule": rule("week").json]).asTask
        let e = Edits.toggleDone(t, userId: "u1", today: today, now: now, newId: { "c1" })
        #expect(e.map(\.entity) == ["completion", "task"])
        #expect(e[0].fields["occurrence_date"] == .string("2026-12-11") && e[0].fields["task_id"] == .string("t"))
        #expect(e[1].fields["remind_date"] == .string("2026-12-18") && e[1].fields["completed_at"] == nil)
    }

    @Test func theLastOccurrenceCompletesForReal() {
        let t = task("t", ["remind_date": .string("2026-12-11"), "repeat_rule": rule(end: .count(1)).json]).asTask
        let e = Edits.toggleDone(t, userId: "u1", today: today, now: now, newId: { "c1" })
        #expect(e[1].fields["completed_by"] == .string("u1"))
    }

    @Test func clearingTheDateClearsTheTime() {
        let t = task("t", [:]).asTask
        #expect(Edits.setDate(t, nil).fields == ["remind_date": .null, "remind_time": .null])
    }
}

struct ReminderTests {
    let prague: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Prague")!
        return c
    }()

    func at(_ s: String, _ cal: Calendar) -> Date {
        let p = s.split(whereSeparator: { "- :".contains($0) }).map { Int($0)! }
        return cal.date(from: DateComponents(year: p[0], month: p[1], day: p[2], hour: p[3], minute: p[4]))!
    }

    func t(_ id: String, _ f: [String: JSONValue]) -> TaskItem { task(id, f).asTask }

    @Test func plansFloatingTimesAndSkipsWhatIsNotOurs() {
        let now = at("2026-12-11 10:00", prague)
        let r = Reminders.plan([
            t("a", ["remind_date": .string("2026-12-11"), "remind_time": .string("12:00"), "urgent": .bool(true)]),
            t("b", ["remind_date": .string("2026-12-12")]), // all-day: 09:00
            t("past", ["remind_date": .string("2026-12-11"), "remind_time": .string("08:00")]),
            t("done", ["remind_date": .string("2026-12-12"), "completed_at": .string("x")]),
            t("theirs", ["remind_date": .string("2026-12-12"), "assignee_id": .string("u2")]),
            t("byOther", ["remind_date": .string("2026-12-12"), "created_by": .string("u2")]),
            t("assignedToMe", ["remind_date": .string("2026-12-12"), "created_by": .string("u2"), "assignee_id": .string("u1")]),
            t("far", ["remind_date": .string("2027-01-30")]),
        ], userId: "u1", now: now, calendar: prague)
        #expect(r.map(\.key) == ["a:due", "assignedToMe:due", "b:due"])
        #expect(r[0].at == at("2026-12-11 12:00", prague) && r[0].urgent)
        #expect(r[2].at == at("2026-12-12 09:00", prague))
    }

    @Test func theSameStoredTimeRingsAtLocalTimeInAnotherZone() {
        var ny = Calendar(identifier: .gregorian)
        ny.timeZone = TimeZone(identifier: "America/New_York")!
        let task = t("a", ["remind_date": .string("2026-12-12"), "remind_time": .string("12:00")])
        let r = Reminders.plan([task], userId: "u1", now: at("2026-12-11 10:00", ny), calendar: ny)
        #expect(r.first?.at == at("2026-12-12 12:00", ny))
    }

    @Test func aRingingUrgentReminderStaysPlannedUntilItIsDone() {
        let now = at("2026-12-11 12:05", prague)
        let f: [String: JSONValue] = ["remind_date": .string("2026-12-11"), "remind_time": .string("12:00"), "urgent": .bool(true)]
        #expect(Reminders.plan([t("a", f)], userId: "u1", now: now, calendar: prague).map(\.key) == ["a:due"])
        var done = f
        done["completed_at"] = .string("x")
        #expect(Reminders.plan([t("a", done)], userId: "u1", now: now, calendar: prague).isEmpty)
        #expect(Reminders.plan([t("a", f)], userId: "u1", now: at("2026-12-11 12:30", prague), calendar: prague).isEmpty)
    }

    @Test func earlyReminderComesBeforeAndIsNeverUrgent() {
        let now = at("2026-12-11 10:00", prague)
        let r = Reminders.plan([t("a", ["remind_date": .string("2026-12-11"), "remind_time": .string("12:00"), "urgent": .bool(true), "early_offset_min": .number(30)])],
                               userId: "u1", now: now, calendar: prague)
        #expect(r.map(\.key) == ["a:early", "a:due"])
        #expect(r[0].at == at("2026-12-11 11:30", prague) && !r[0].urgent)
    }

    @Test func fitStopsAtTheFirstReminderThatDoesNotFit() {
        let base = Date(timeIntervalSince1970: 0)
        let rs = (0..<5).map { Reminder(key: "\($0)", taskId: "\($0)", kind: .due, at: base.addingTimeInterval(Double($0)), urgent: $0 == 2, title: "") }
        let kept = Reminders.fit(rs, slots: 7) { $0.urgent ? 6 : 1 }
        #expect(kept.map(\.key) == ["0", "1"])
        #expect(Reminders.fit(rs, slots: 64) { $0.urgent ? 6 : 1 }.count == 5)
    }

    @Test func snoozeWritesALocalDateAndTime() {
        let e = Edits.snooze(t("a", [:]), minutes: 10, now: at("2026-12-31 23:55", prague), calendar: prague)
        #expect(e.fields == ["remind_date": .string("2027-01-01"), "remind_time": .string("00:05")])
    }
}
