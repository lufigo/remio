import Foundation
import Testing
@testable import RemioCore

/// Calendars from outside and invitations (stage 2, D-091, D-093, D-104): the same cases as `web/test/calendar.test.ts`.
struct CalendarInvitesTests {
    let base = CalendarModelTests()
    let h = "1000.0000.aaaa"
    func f(_ d: [String: JSONValue]) -> [String: Field] { d.mapValues { Field(v: $0, hlc: h) } }
    func mine(_ id: String = "MINE", hidden: Bool = false) -> CalendarT {
        CalendarT(id: id, name: "Moje", color: "#c0204a", icon: nil, position: "a", kind: "local", role: .owner, hidden: hidden,
                  notifyChanges: false, defaultAlarms: .defaults, memberId: "M1", shared: false)
    }
    /// The stand-up series in the organizer's calendar, which I am not a member of.
    func orgStandup(edit: Bool = false) -> Rec {
        var r = base.standup(edit ? ["attendees_can_edit": true] : [:]); r.listId = "ORG"; return r
    }
    func invite(_ response: CalResponse, display: String?) -> Invite {
        Invite(id: "A1", eventId: "S", calendarId: "ORG", response: response, displayCalendarId: display)
    }

    @Test func subscriptionsAndHolidaysAreReadOnlyAndCarryTheirSyncState() {
        func c(_ kind: String, _ extra: [String: JSONValue] = [:]) -> CalendarT {
            toCalendar(Rec(entity: "calendar", id: "K", listId: "K", seq: 1, fields: f(["name": .string("X"), "kind": .string(kind)].merging(extra) { _, b in b })),
                       mine: Rec(entity: "calendar_member", id: "m", listId: "K", fields: f(["user_id": .string("u"), "role": .string("owner")])), members: 1)
        }
        let sub = c("subscription", ["synced_at": .string("2027-01-01T10:00:00Z"), "sync_error": .string("timeout"), "refresh_min": .number(60)])
        #expect(sub.readOnly && sub.syncedAt == "2027-01-01T10:00:00Z" && sub.syncError == "timeout" && sub.refreshMin == 60)
        #expect(c("holidays").readOnly)
        #expect(!c("caldav").readOnly) // edited here and written back (D-093)
        #expect(!c("local").readOnly)
        let only = CalData(userId: "u", calendars: [c("subscription")], events: [], alarms: [])
        #expect(!only.canEdit("K") && only.defaultCalendar == nil && only.writable.isEmpty)
    }

    @Test func anInvitedSeriesShowsInMyChosenCalendarOverridesToo() {
        let ov = base.ov("O1", ["recurrence_id": "2026-12-16T09:00", "start": "2026-12-16T11:00", "start_tz": "Europe/Prague",
                                "end": "2026-12-16T11:30", "end_tz": "Europe/Prague"])
        var o1 = ov; o1.listId = "ORG"
        let at = InvitedAt(cal: mine(), invite: invite(.accepted, display: "MINE"))
        let occ = occurrences([orgStandup(edit: true), o1], cals: ["MINE": mine()], from: base.utc("2026-12-14T00:00:00Z"), to: base.utc("2026-12-19T00:00:00Z"),
                              device: base.prg, invited: ["S": at])
        #expect(occ.count == 5)
        #expect(occ.allSatisfy { $0.cal.id == "MINE" && $0.invite?.id == "A1" })
        #expect(occ[2].start == "2026-12-16T11:00:00")
        #expect(occ[0].master.attendeesEdit)
        // without the invitation the organizer's calendar is unknown here, and a hidden display calendar hides it
        #expect(occurrences([orgStandup()], cals: ["MINE": mine()], from: base.utc("2026-12-14T00:00:00Z"), to: base.utc("2026-12-19T00:00:00Z"), device: base.prg).isEmpty)
        let hidden = InvitedAt(cal: mine(hidden: true), invite: invite(.accepted, display: "MINE"))
        #expect(occurrences([orgStandup()], cals: [:], from: base.utc("2026-12-14T00:00:00Z"), to: base.utc("2026-12-19T00:00:00Z"), device: base.prg,
                            invited: ["S": hidden]).isEmpty)
    }

    @Test func aDeclinedInvitationIsFoundForTheDetailEvenInAHiddenCalendar() {
        let at = InvitedAt(cal: mine(hidden: true), invite: invite(.declined, display: nil))
        let o = findOcc([orgStandup()], cals: [:], id: "S", rid: "2026-12-16T09:00", device: base.prg, invited: ["S": at])
        #expect(o?.invite?.response == .declined)
        #expect(o?.start == "2026-12-16T09:00:00")
    }

    @Test func calDataReadsMyInvitationsAndWhoMayEdit() {
        let recs = [
            Rec(entity: "calendar", id: "A", listId: "A", seq: 1, fields: f(["name": .string("Osobní"), "position": .string("a")])),
            Rec(entity: "calendar", id: "H", listId: "H", seq: 1, fields: f(["name": .string("Svátky"), "position": .string("b"), "kind": .string("holidays")])),
            Rec(entity: "calendar_member", id: "m1", listId: "A", seq: 1, fields: f(["user_id": .string("u"), "role": .string("owner")])),
            Rec(entity: "calendar_member", id: "m2", listId: "H", seq: 1, fields: f(["user_id": .string("u"), "role": .string("owner")])),
            orgStandup(),
            Rec(entity: "event", id: "X", listId: "ORG", seq: 1, fields: f(["title": .string("Cizí")])),
            Rec(entity: "event_attendee", id: "A1", listId: "ORG", seq: 1, fields: f(["event_id": .string("S"), "user_id": .string("u")])),
            Rec(entity: "event_attendee", id: "A2", listId: "ORG", seq: 1, fields: f(["event_id": .string("S"), "user_id": .string("v"), "response": .string("accepted")])),
            Rec(entity: "event_alarm", id: "al", listId: "ORG", seq: 1, fields: f(["event_id": .string("S"), "offset_min": .number(-10)])),
            Rec(entity: "something_new", id: "z", listId: "A", seq: 1), // an entity this version does not know
        ]
        let d = CalData(records: recs, userId: "u")
        #expect(d.events.map(\.id) == ["S"]) // the invited event, not the rest of the organizer's calendar
        #expect(d.invites["S"]?.response == .needsAction && d.invites["S"]?.id == "A1")
        #expect(d.invited["S"]?.cal.id == "A") // no chosen calendar: the default one, never the read-only holidays
        #expect(d.pendingInvites.map(\.invite.id) == ["A1"])
        #expect(d.alarmsOf("S").map(\.offsetMin) == [-10])
        #expect(d.attendeeRow(event: "S", user: "v")?.id == "A2")
        #expect(!d.canEdit("H") && d.canEdit("A"))
        var inv = base.occOf([base.standup()], "2026-12-16")
        inv.master.calendarId = "ORG"; inv.invite = d.invites["S"]
        #expect(!d.canEditOcc(inv)) // the organizer does not let attendees edit
        inv.master.attendeesEdit = true
        #expect(d.canEditOcc(inv) && canDrag(inv, cal: d))
        #expect(!d.isMember(inv))
        let occ = d.occurrences(from: base.utc("2026-12-14T00:00:00Z"), to: base.utc("2026-12-19T00:00:00Z"), device: base.prg)
        #expect(occ.count == 5 && occ.allSatisfy { $0.invite?.id == "A1" && $0.cal.id == "A" })
        // declined: out of the views, still found for the detail
        var recs2 = recs
        recs2[6].fields["response"] = Field(v: .string("declined"), hlc: h)
        let d2 = CalData(records: recs2, userId: "u")
        #expect(d2.occurrences(from: base.utc("2026-12-14T00:00:00Z"), to: base.utc("2026-12-19T00:00:00Z"), device: base.prg).isEmpty)
        #expect(d2.find(id: "S", rid: "2026-12-16T09:00", device: base.prg)?.invite?.response == .declined)
        #expect(d2.pendingInvites.isEmpty)
    }

    @Test func attendeeRowsTravelWithTheOrganizersCalendar() throws {
        let c = Change(changeId: "x", entity: Entities.eventAttendee, id: "A1", listId: "ORG", fields: ["response": Field(v: .string("accepted"), hlc: h)])
        let body = try JSONSerialization.jsonObject(with: JSONEncoder().encode(c)) as! [String: Any]
        #expect(body["calendar_id"] as? String == "ORG")
        let r = try JSONDecoder().decode(Rec.self, from: Data(#"{"entity":"event_attendee","id":"A1","calendar_id":"ORG","seq":3,"fields":{}}"#.utf8))
        #expect(r.listId == "ORG")
        let unknown = try JSONDecoder().decode(Rec.self, from: Data(#"{"entity":"poll","id":"p1","seq":4,"fields":{"x":{"v":1,"hlc":"1.0000.a"}}}"#.utf8))
        #expect(unknown.entity == "poll" && unknown.listId == "p1")
    }

    @Test func guestsByEmailAreReadLiveAndSorted() {
        func g(_ id: String, _ email: String, _ name: String?, _ resp: String?, deleted: String? = nil) -> Rec {
            var fields: [String: JSONValue] = ["event_id": .string("S"), "email": .string(email)]
            if let name { fields["name"] = .string(name) }
            if let resp { fields["response"] = .string(resp) }
            return Rec(entity: "event_guest", id: id, listId: "A", seq: 1, fields: f(fields), deleted: deleted)
        }
        let recs = [
            Rec(entity: "calendar", id: "A", listId: "A", seq: 1, fields: f(["name": .string("Osobní"), "position": .string("a")])),
            Rec(entity: "calendar_member", id: "m1", listId: "A", seq: 1, fields: f(["user_id": .string("u"), "role": .string("owner")])),
            g("G1", "zoe@example.org", nil, "accepted"), g("G2", "a@example.org", "Eva", nil), g("G3", "x@example.org", "X", nil, deleted: h),
        ]
        let d = CalData(records: recs, userId: "u")
        #expect(d.guests(of: "S").map(\.id) == ["G2", "G1"]) // Eva before zoe@
        #expect(d.guests(of: "S")[1].response == .accepted && d.guests(of: "S")[0].response == .needsAction)
        #expect(d.guestRow(event: "S", email: "x@example.org")?.id == "G3") // in the trash, to invite again
        #expect(looksLikeEmail(" eva@example.org ") && !looksLikeEmail("eva") && !looksLikeEmail("eva@x"))
    }
}
