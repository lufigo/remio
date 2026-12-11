import Testing
@testable import RemioCore

/// The cases of `web/test/smart.test.ts`.
@Suite struct SmartEntryTests {
    let today = Day("2026-11-28")! // a Saturday
    func p(_ s: String) -> SmartParsed { SmartEntry.parse(s, today: today) }

    @Test func designExample() {
        let r = p("Dobít O2 zítra v 12 každý rok #live")
        #expect(r.title == "Dobít O2")
        #expect(r.tags == ["live"])
        #expect(r.remindDate == Day("2026-11-29"))
        #expect(r.remindTime == "12:00")
        #expect(r.repeatRule == RepeatRule(freq: "year"))
    }
    @Test func english() {
        let r = p("Call dentist tomorrow at 5pm every 2 weeks")
        #expect(r.title == "Call dentist")
        #expect(r.remindDate == Day("2026-11-29"))
        #expect(r.remindTime == "17:00")
        #expect(r.repeatRule == RepeatRule(freq: "week", interval: 2))
    }
    @Test func priorityAndPlainText() {
        let r = p("Koupit mléko !!")
        #expect(r.title == "Koupit mléko" && r.priority == 2)
        let plain = p("Koupit mléko")
        #expect(plain.title == "Koupit mléko" && plain.isEmpty)
    }
    @Test func weekdaysStrictlyAfterToday() {
        #expect(p("schůzka v sobotu").remindDate == Day("2026-12-05"))
        #expect(p("schůzka v pondělí").remindDate == Day("2026-11-30"))
        #expect(p("meeting on friday").remindDate == Day("2026-12-04"))
    }
    @Test func dayMonthRollsAndRejectsImpossible() {
        #expect(p("faktura 5. 12.").remindDate == Day("2026-12-05"))
        #expect(p("daně 1.3.").remindDate == Day("2027-03-01"))
        #expect(p("31.2. nic").title == "31.2. nic")
    }
    @Test func isoRelativeAndMonthly() {
        #expect(p("x 2027-01-15").remindDate == Day("2027-01-15"))
        #expect(p("x za 3 dny").remindDate == Day("2026-12-01"))
        let r = p("nájem každý měsíc")
        #expect(r.remindDate == today)
        #expect(r.repeatRule == RepeatRule(freq: "month", monthday: 28))
    }
    @Test func timeAloneMeansToday() {
        let r = p("zavolat 9:30")
        #expect(r.remindDate == today && r.remindTime == "09:30")
        #expect(p("kód v 99").title == "kód v 99")
    }
    @Test func keywordsOnlyKeepOriginal() {
        #expect(p("zítra").title == "zítra")
    }
    @Test func moreCases() {
        #expect(p("úkol za 2 týdny").remindDate == Day("2026-12-12"))
        #expect(p("report in 3 days").remindDate == Day("2026-12-01"))
        #expect(p("x denně").repeatRule == RepeatRule(freq: "day"))
        #expect(p("x at 12am").remindTime == "00:00")
        #expect(p("a #x #X b").tags == ["x"])
    }
}
