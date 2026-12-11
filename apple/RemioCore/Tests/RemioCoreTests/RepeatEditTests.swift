import Testing
@testable import RemioCore

/// The repeat editor in the task detail, same choices as web/src/components/Repeat.svelte.
struct RepeatEditTests {
    private func task(_ fields: [String: JSONValue] = [:]) -> TaskItem {
        var f = ["title": Field(v: .string("x"), hlc: "1.0000.x")]
        for (k, v) in fields { f[k] = Field(v: v, hlc: "1.0000.x") }
        return Rec(entity: "task", id: "x", listId: "l", fields: f).asTask
    }

    @Test func presetsShowAsOnTheWeb() {
        #expect(RepeatRule.preset(of: nil, recurring: false) == .none)
        #expect(RepeatRule.preset(of: nil, recurring: true) == .custom) // a rule this client cannot read
        #expect(RepeatRule.preset(of: RepeatRule(freq: "day"), recurring: true) == .day)
        #expect(RepeatRule.preset(of: RepeatRule(freq: "week", interval: 2), recurring: true) == .biweek)
        #expect(RepeatRule.preset(of: RepeatRule(freq: "month", monthday: 15), recurring: true) == .month)
        #expect(RepeatRule.preset(of: RepeatRule(freq: "day", interval: 3), recurring: true) == .custom)
        #expect(RepeatRule.preset(of: RepeatRule(freq: "week", weekdays: [1, 3]), recurring: true) == .custom)
    }

    @Test func choosingAPresetKeepsModeAndEnd() {
        let cur = RepeatRule(freq: "day", completionMode: true, end: .count(3))
        let m = RepeatRule.from(.month, current: cur, dayOfMonth: 31)
        #expect(m == RepeatRule(freq: "month", monthday: 31, completionMode: true, end: .count(3)))
        #expect(RepeatRule.from(.biweek, current: nil, dayOfMonth: 1) == RepeatRule(freq: "week", interval: 2))
        #expect(RepeatRule.from(.none, current: cur, dayOfMonth: 1) == nil)
        #expect(RepeatRule.from(.custom, current: nil, dayOfMonth: 1) == RepeatRule(freq: "week"))
    }

    @Test func normalizedDropsFieldsOfOtherUnits() {
        let r = RepeatRule(freq: "day", weekdays: [1], monthday: 5).normalized
        #expect(r.weekdays == nil && r.monthday == nil)
        #expect(RepeatRule(freq: "week", weekdays: []).normalized.weekdays == nil)
        #expect(RepeatRule(freq: "week", weekdays: [2, 4]).normalized.weekdays == [2, 4])
    }

    @Test func settingARepeatGivesADateWhenMissing() {
        let e = Edits.setRepeat(task(), RepeatRule(freq: "week"), today: "2026-12-12")
        #expect(e.fields["remind_date"] == .string("2026-12-12"))
        #expect(RepeatRule.parse(e.fields["repeat_rule"]) == RepeatRule(freq: "week"))
        let dated = Edits.setRepeat(task(["remind_date": .string("2026-12-20")]), RepeatRule(freq: "day"), today: "2026-12-12")
        #expect(dated.fields["remind_date"] == nil)
        #expect(Edits.setRepeat(task(), nil, today: "2026-12-12").fields == ["repeat_rule": .null])
    }

    @Test func writtenRuleRoundTrips() {
        let r = RepeatRule(freq: "week", interval: 2, weekdays: [1, 5], completionMode: true, end: .onDate("2027-06-30"))
        #expect(RepeatRule.parse(r.json) == r)
    }
}
