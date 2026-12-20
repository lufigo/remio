import CalCore
import Foundation
import Testing

/// The calendar core through its UniFFI bindings (D-098), with the vectors the web, server and Android share.
@Suite struct CalCoreTests {
    /// cal-core/tests/vectors/recurrence.json at the repo root, read from the source tree like `swift test` sees it.
    static func cases(_ name: String) -> [[String: Any]] {
        var url = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        let data = try! Data(contentsOf: url.appending(path: "cal-core/tests/vectors/recurrence.json"))
        let vectors = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
        return vectors[name] as! [[String: Any]]
    }

    func series(_ o: [String: Any]) -> SeriesIn {
        SeriesIn(start: o["start"] as! String, startTz: o["start_tz"] as? String, end: o["end"] as! String,
                 endTz: o["end_tz"] as? String, rrule: o["rrule"] as? String,
                 rdates: o["rdates"] as? [String] ?? [], exdates: o["exdates"] as? [String] ?? [])
    }

    func expandIn(_ o: [String: Any]) -> ExpandIn {
        let overrides = (o["overrides"] as? [[String: Any]] ?? []).map {
            OverrideIn(id: $0["id"] as! String, recurrenceId: $0["recurrence_id"] as! String, start: $0["start"] as! String,
                       startTz: $0["start_tz"] as? String, end: $0["end"] as! String, endTz: $0["end_tz"] as? String)
        }
        return ExpandIn(series: series(o["series"] as! [String: Any]), overrides: overrides, from: o["from"] as! String,
                        to: o["to"] as! String, viewerTz: o["viewer_tz"] as! String, limit: (o["limit"] as? UInt32) ?? 1000)
    }

    @Test func expandVectors() throws {
        for c in Self.cases("expand") {
            let name = c["name"] as! String
            let got = try expand(input: expandIn(c["input"] as! [String: Any]))
            let want = c["output"] as! [String: Any]
            #expect(got.truncated == want["truncated"] as! Bool, "\(name)")
            let occ = want["occurrences"] as! [[String: Any]]
            #expect(got.occurrences.count == occ.count, "\(name)")
            for (w, g) in zip(occ, got.occurrences) {
                #expect(g.recurrenceId == w["recurrence_id"] as! String, "\(name)")
                #expect(g.start == w["start"] as! String, "\(name)")
                #expect(g.startTz == w["start_tz"] as? String, "\(name)")
                #expect(g.end == w["end"] as! String, "\(name)")
                #expect(g.endTz == w["end_tz"] as? String, "\(name)")
                #expect(g.startUtc == w["start_utc"] as! String, "\(name)")
                #expect(g.endUtc == w["end_utc"] as! String, "\(name)")
                #expect(g.overrideId == w["override_id"] as? String, "\(name)")
            }
        }
    }

    @Test func expandErrorVectors() {
        for c in Self.cases("expand_errors") {
            let name = c["name"] as! String
            do {
                _ = try expand(input: expandIn(c["input"] as! [String: Any]))
                Issue.record("\(name): expected an error")
            } catch let e as CalCoreError {
                let code = switch e {
                case .InvalidTime: "invalid_time"
                case .UnknownZone: "unknown_zone"
                case .InvalidRule: "invalid_rule"
                case .InvalidEvent: "invalid_event"
                case .InvalidInput: "invalid_input"
                }
                #expect(code == c["error"] as! String, "\(name)")
            } catch {
                Issue.record("\(name): \(error)")
            }
        }
    }

    @Test func boundsVectors() throws {
        for c in Self.cases("bounds") {
            let got = try bounds(series: series(c["input"] as! [String: Any]))
            let want = c["output"] as! [String: Any]
            #expect(got.startUtc == want["start_utc"] as! String, "\(c["name"]!)")
            #expect(got.endUtc == want["end_utc"] as? String, "\(c["name"]!)")
        }
    }

    @Test func describesValidatesAndKnowsZones() throws {
        #expect(try describe(rule: "FREQ=WEEKLY;BYDAY=MO,WE", start: "2027-01-04T09:00:00", startTz: "Europe/Prague", lang: "cs")
                == "Každý týden v pondělí a středu")
        try validate(series: SeriesIn(start: "2027-01-04T09:00:00", startTz: "Europe/Prague", end: "2027-01-04T10:00:00",
                                      endTz: "Europe/Prague", rrule: "FREQ=DAILY"))
        #expect(throws: CalCoreError.self) {
            try validate(series: SeriesIn(start: "2027-01-04T09:00:00", startTz: "Europe/Prague", end: "2027-01-04T10:00:00",
                                          endTz: "Europe/Prague", rrule: "FREQ=FORTNIGHTLY"))
        }
        #expect(isKnownZone(zone: "America/New_York"))
        #expect(!isKnownZone(zone: "Mars/Base"))
    }

    @Test func icsRoundTrip() throws {
        let event = IcsEvent(uid: "a@remio", title: "Porada týmu", location: "Zasedačka", notes: "Řádek 1\nŘádek 2",
                             start: "2027-01-04T09:00:00", startTz: "Europe/Prague", end: "2027-01-04T10:00:00",
                             endTz: "Europe/Prague", rrule: "FREQ=WEEKLY", exdates: ["2027-01-11T09:00:00"],
                             status: "confirmed", transparency: "busy", private: false, sequence: 0)
        let ics = try icsWrite(input: WriteIn(name: "Práce", now: "2027-01-01T00:00:00Z", events: [event]))
        let back = try icsParse(ics: ics)
        #expect(back.name == "Práce")
        let e = try #require(back.events.first)
        #expect(back.events.count == 1)
        #expect(e.title == event.title)
        #expect(e.notes == event.notes)
        #expect(e.start == event.start)
        #expect(e.startTz == event.startTz)
        #expect(e.exdates == event.exdates)
        #expect(e.rrule == event.rrule)
    }
}
