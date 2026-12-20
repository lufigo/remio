import Foundation
import Testing
@testable import RemioCore

/// "Find a Time" (D-108): the same cases as Android's `FindTimeTest`.
struct FindTimeTests {
    let zone = TimeZone(identifier: "Europe/Prague")!
    let day = "2026-12-21" // a Monday
    let work: WeekHours = ["1": [["09:00", "17:00"]], "2": [["09:00", "12:00"], ["13:00", "17:00"]]]

    func at(_ h: Int, _ m: Int = 0, plus: Int = 0) -> Date {
        instantOf(addDays(day, plus) + String(format: "T%02d:%02d", h, m), zone.identifier)
    }

    @Test func freeIsHalfOpen() {
        let busy = [[FindTime.Block(start: at(10), end: at(11))]]
        #expect(FindTime.free(busy, at(9), at(10)))
        #expect(FindTime.free(busy, at(11), at(12)))
        #expect(!FindTime.free(busy, at(10, 30), at(11, 30)))
    }

    @Test func skipsBusyBlocksOfEveryoneKnown() {
        let a = [FindTime.Block(start: at(9), end: at(10))], b = [FindTime.Block(start: at(10), end: at(11))]
        let s = FindTime.suggestions(known: [a, b], from: day, zone: zone, durationMin: 60, hours: work, hoursKnown: true, workOnly: true, now: at(0))
        #expect(s == [at(11), at(11, 30), at(12)])
    }

    @Test func keepsInsideWorkingRangesAndSkipsDaysOff() {
        // Monday full, Tuesday has a lunch break, the weekend is off
        let busy = [[FindTime.Block(start: at(9), end: at(17))]]
        let s = FindTime.suggestions(known: busy, from: day, zone: zone, durationMin: 180, hours: work, hoursKnown: true, workOnly: true, now: at(0), max: 5)
        #expect(Array(s.prefix(3)) == [at(9, plus: 1), at(13, plus: 1), at(13, 30, plus: 1)])
        // Wednesday to Sunday are off: the fifth is the following Monday
        #expect(s[3] == at(14, plus: 1))
        #expect(s[4] == at(9, plus: 7))
    }

    @Test func noTimesBeforeNowAndOutsideHoursWhenNotWorkOnly() {
        let s = FindTime.suggestions(known: [], from: day, zone: zone, durationMin: 30, hours: work, hoursKnown: true, workOnly: false, now: at(19), max: 3)
        #expect(s == [at(19, 30), at(8, plus: 1), at(8, 30, plus: 1)])
    }

    @Test func unknownHoursFallBackToEightToSix() {
        let s = FindTime.suggestions(known: [], from: day, zone: zone, durationMin: 600, hours: nil, hoursKnown: false, workOnly: true, now: at(0), max: 20)
        #expect(s.first == at(8))
        #expect(s.count == 8) // one 10-hour slot a day for the 8 days
    }

    @Test func badRangesAreIgnored() {
        let bad: WeekHours = ["1": [["17:00", "09:00"], ["x", "10:00"], ["09:00"], ["9:00", "10:00"]]]
        #expect(FindTime.ranges(bad, day: day).isEmpty)
        #expect(FindTime.isoWeekday("2026-12-27") == 7)
    }

    @Test func typeBodySendsNullsToClear() throws {
        let b = BookingTypeBody(title: "T", calendarId: "C")
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(b)) as! [String: Any]
        #expect(json["location"] is NSNull)
        #expect(json["max_per_day"] is NSNull)
        #expect(json["hours"] is NSNull)
        #expect(json["timezone"] == nil)
        let q = try JSONSerialization.jsonObject(with: JSONEncoder().encode(BookingQuestion(label: "Q"))) as! [String: Any]
        #expect(q["id"] == nil)
    }
}
