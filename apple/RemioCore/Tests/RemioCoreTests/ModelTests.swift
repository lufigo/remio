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
