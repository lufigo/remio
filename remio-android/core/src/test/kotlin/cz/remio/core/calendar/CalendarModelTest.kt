package cz.remio.core.calendar

import cz.remio.core.sync.Field
import cz.remio.core.sync.Rec
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** The calendar model and series edits, the same cases as `web/test/calendar.test.ts` (D-101). */
class CalendarModelTest {
    private val h = "1000.0000.aaaa"
    private val prg = ZoneId.of("Europe/Prague")
    private fun rec(id: String, f: Map<String, Any?>, deleted: String? = null) =
        Rec("event", id, "C1", 1, f.mapValues { Field(json(it.value), h) }, deleted)
    private fun calT(hidden: Boolean = false) = CalendarT("C1", "Práce", "#1b8a3d", null, "a", "local", Role.OWNER, hidden, false, DEFAULT_ALARMS, "M1", false)
    private val cals get() = mapOf("C1" to calT())
    private fun standup(extra: Map<String, Any?> = emptyMap()) = rec("S", mapOf(
        "uid" to "standup@x", "title" to "Stand-up", "notes" to "", "location" to "Zasedačka", "start" to "2026-12-14T09:00", "start_tz" to "Europe/Prague",
        "end" to "2026-12-14T09:30", "end_tz" to "Europe/Prague", "rrule" to "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "rdates" to emptyList<String>(),
        "exdates" to emptyList<String>(), "status" to "confirmed", "transparency" to "busy", "private" to false,
    ) + extra)
    private fun ov(id: String, f: Map<String, Any?>) = rec(id, mapOf("uid" to "standup@x", "series_id" to "S") + f)
    private fun utc(s: String) = Instant.parse(s).toEpochMilli()
    private fun occ(recs: List<Rec>, from: String, to: String, c: Map<String, CalendarT> = cals) = occurrences(recs, c, utc(from), utc(to), prg)
    private fun occOf(recs: List<Rec>, day: String) = occ(recs, "${day}T00:00:00Z", "${day}T23:00:00Z").first { it.start.startsWith(day) }
    private var n = 0
    private val newId = { "N${n++}" }
    private fun Patch.str(k: String) = (this[k] as? JsonPrimitive)?.content
    private fun Patch.list(k: String) = (this[k] as? JsonArray)?.map { (it as JsonPrimitive).content }

    @Test fun expandsASeriesWithAMovedAndACancelledOverrideAndAnExdate() {
        val recs = listOf(
            standup(mapOf("exdates" to listOf("2026-12-15T09:00"))),
            ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00:00", "start" to "2026-12-16T10:00", "start_tz" to "Europe/Prague", "end" to "2026-12-16T10:30", "end_tz" to "Europe/Prague", "title" to "Stand-up (later)")),
            ov("O2", mapOf("recurrence_id" to "2026-12-17T09:00", "start" to "2026-12-17T09:00", "start_tz" to "Europe/Prague", "end" to "2026-12-17T09:30", "end_tz" to "Europe/Prague", "status" to "cancelled")),
        )
        val o = occ(recs, "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z")
        assertEquals(listOf("2026-12-14T09:00:00", "2026-12-16T10:00:00", "2026-12-18T09:00:00"), o.map { it.start })
        val moved = o[1]
        assertEquals("Stand-up (later)", moved.ev.title)
        assertEquals("Zasedačka", moved.ev.location) // inherited from the master (D-101)
        assertEquals("O1", moved.ev.id)
        assertEquals("2026-12-16T09:00:00", moved.recurrenceId)
        assertTrue(moved.recurring)
        assertEquals(utc("2026-12-16T09:00:00Z"), moved.startMs) // 10:00 in Prague
    }

    // ---- stage 2: calendars from outside and invitations (D-091, D-093, D-104) ----

    @Test fun subscriptionsAndHolidaysAreReadOnlyEvenForTheOwner() {
        fun kind(k: String, extra: Map<String, Any?> = emptyMap()) = toCalendar(
            Rec("calendar", "K", "K", 1, (mapOf("name" to "X", "kind" to k) + extra).mapValues { Field(json(it.value), h) }),
            Rec("calendar_member", "M", "K", 1, mapOf("role" to Field(json("owner"), h))), 1,
        )
        val sub = kind("subscription", mapOf("synced_at" to "2027-01-01T10:00:00Z", "sync_error" to "timeout", "refresh_min" to 60))
        assertTrue(sub.readOnly); assertFalse(sub.canEdit)
        assertEquals("timeout", sub.syncError); assertEquals(60, sub.refreshMin); assertEquals("2027-01-01T10:00:00Z", sub.syncedAt)
        assertFalse(kind("holidays").canEdit)
        assertTrue(kind("caldav").canEdit) // edited here and written back (D-093)
        assertTrue(kind("local").canEdit)
    }

    private fun attendee(id: String, user: String, response: String?, display: String? = null, deleted: String? = null) = Rec(
        "event_attendee", id, "ORG", 1,
        mapOf("event_id" to "S", "user_id" to user, "response" to response, "display_calendar_id" to display).mapValues { Field(json(it.value), h) }, deleted,
    )

    private fun guest(id: String, email: String, name: String?, response: String?, deleted: String? = null) = Rec(
        "event_guest", id, "ORG", 1,
        mapOf("event_id" to "S", "email" to email, "name" to name, "response" to response).mapValues { Field(json(it.value), h) }, deleted,
    )

    @Test fun readsLiveGuestsByEvent() {
        val g = guestsOf(listOf(guest("G1", "zoe@example.org", null, "accepted"), guest("G2", "a@example.org", "Eva", null), guest("G3", "x@example.org", "X", null, deleted = "x")))
        assertEquals(listOf("G2", "G1"), g["S"]!!.map { it.id }) // Eva before zoe@
        assertEquals(Guest("G1", "ORG", "S", "zoe@example.org", null, Response.ACCEPTED), g["S"]!![1])
        assertEquals(Response.NEEDS_ACTION, g["S"]!![0].response)
        assertTrue(looksLikeEmail(" eva@example.org ")); assertFalse(looksLikeEmail("eva")); assertFalse(looksLikeEmail("eva@x"))
    }

    @Test fun readsOnlyMyLiveInvitations() {
        val inv = invitesOf(listOf(attendee("A1", "me", "accepted", "MINE"), attendee("A2", "other", null), attendee("A3", "me", null).copy(fields = attendee("A3", "me", null).fields + ("event_id" to Field(json("T"), h)), deleted = "x")), "me")
        assertEquals(setOf("S"), inv.keys)
        assertEquals(Invite("A1", "S", "ORG", Response.ACCEPTED, "MINE"), inv["S"])
        assertEquals(Response.NEEDS_ACTION, invitesOf(listOf(attendee("A", "me", "nonsense")), "me")["S"]!!.response)
    }

    @Test fun showsAnInvitedSeriesInMyChosenCalendarWithItsOverrides() {
        val m = standup(mapOf("attendees_can_edit" to true)).copy(listId = "ORG")
        val o1 = ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00", "start" to "2026-12-16T11:00", "start_tz" to "Europe/Prague", "end" to "2026-12-16T11:30", "end_tz" to "Europe/Prague")).copy(listId = "ORG")
        val mine = calT().copy(id = "MINE", name = "Moje")
        val mineMap = mapOf("MINE" to mine)
        val invites = invitesOf(listOf(attendee("A1", "me", "accepted", "MINE")), "me")
        val shown = invitedAt(invites, mineMap, null, all = false)
        val o = occurrences(listOf(m, o1), mineMap, utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), prg, shown)
        assertEquals(5, o.size)
        assertTrue(o.all { it.cal.id == "MINE" && it.invite?.id == "A1" })
        assertEquals("2026-12-16T11:00:00", o[2].start)
        assertTrue(o[0].master.attendeesEdit)
        // no invitation: the organizer's calendar is unknown here; a hidden display calendar hides it
        assertTrue(occurrences(listOf(m), mineMap, utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), prg).isEmpty())
        val hidden = invitedAt(invites, mapOf("MINE" to mine.copy(hidden = true)), null, all = false)
        assertTrue(occurrences(listOf(m), emptyMap(), utc("2026-12-14T00:00:00Z"), utc("2026-12-19T00:00:00Z"), prg, hidden).isEmpty())
    }

    @Test fun declinedInvitationsStayOutOfViewsButOpenInTheDetail() {
        val m = standup().copy(listId = "ORG")
        val fallback = calT().copy(id = "DEF")
        val invites = invitesOf(listOf(attendee("A1", "me", "declined", "GONE")), "me")
        assertTrue(invitedAt(invites, emptyMap(), fallback, all = false).isEmpty())
        val all = invitedAt(invites, emptyMap(), fallback, all = true)
        assertEquals("DEF", all["S"]!!.cal.id) // the chosen calendar is gone: the default one
        val o = findOcc(listOf(m), emptyMap(), "S", "2026-12-16T09:00", prg, all.mapValues { it.value.copy(cal = it.value.cal.copy(hidden = true)) })
        assertEquals(Response.DECLINED, o?.invite?.response)
        assertEquals("2026-12-16T09:00:00", o?.start)
    }

    @Test fun leavesOutHiddenCalendarsAndOverridesOfADeletedSeries() {
        val gone = listOf(standup().copy(deleted = "5.0000.a"), ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00", "start" to "2026-12-16T10:00", "start_tz" to "Europe/Prague", "end" to "2026-12-16T10:30", "end_tz" to "Europe/Prague")))
        assertTrue(occ(gone, "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z").isEmpty())
        assertTrue(occ(listOf(standup()), "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z", mapOf("C1" to calT(hidden = true))).isEmpty())
    }

    @Test fun coversTheDaysOfAMultiDayAllDayEvent() {
        val o = occ(listOf(rec("A", mapOf("uid" to "a", "title" to "Chata", "start" to "2026-12-19", "end" to "2026-12-21"))), "2026-12-14T00:00:00Z", "2026-12-28T00:00:00Z").single()
        assertTrue(o.allDay)
        assertEquals("2026-12-19" to "2026-12-20", daysOf(o, prg))
    }

    @Test fun findsTheSelectedOccurrenceAlsoWhenItsOverrideMovedFarAway() {
        val recs = listOf(standup(), ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00", "start" to "2026-12-30T15:00", "start_tz" to "Europe/Prague", "end" to "2026-12-30T16:00", "end_tz" to "Europe/Prague")))
        assertEquals("2026-12-30T15:00:00", findOcc(recs, mapOf("C1" to calT(hidden = true)), "S", "2026-12-16T09:00:00", prg)?.start)
        assertEquals("2026-12-17T09:00:00", findOcc(recs, cals, "S", "2026-12-17T09:00", prg)?.start)
        assertNull(findOcc(recs, cals, "nope", null, prg))
    }

    @Test fun overlappingEventsGoSideBySide() {
        val e = listOf(9.0 to 11.0, 10.0 to 12.0, 10.5 to 11.0, 13.0 to 14.0).map { (a, b) -> (a * 3_600_000).toLong() to (b * 3_600_000).toLong() }
        assertEquals(listOf(0 to 3, 1 to 3, 2 to 3, 0 to 1), layoutDay(e, { it.first }, { it.second }).map { it.col to it.cols })
    }

    @Test fun wallClockArithmeticAndInstantsAcrossDst() {
        assertEquals("2026-03-29T00:30", shiftWall("2026-03-28T23:30", 60))
        assertEquals(75L, wallDiff("2026-12-14T09:00:00", "2026-12-14T10:15"))
        assertEquals(utc("2026-03-29T01:30:00Z"), zonedMs("2026-03-29T03:30", prg)) // after the spring gap: +2
        assertEquals(utc("2026-03-29T01:30:00Z"), zonedMs("2026-03-29T02:30", prg)) // in the gap: moved past it, as cal-core
        assertEquals("2026-07-01T12:00", wallIn(utc("2026-07-01T10:00:00Z"), "Europe/Prague"))
        assertEquals("2026-12-14", weekStart("2026-12-19", 1))
        assertEquals("2026-12-13", weekStart("2026-12-19", 7))
        assertEquals("2026-12-20", addDays("2026-12-19", 1))
    }

    @Test fun recognisesPresetsAndKeepsTheEnd() {
        assertEquals(Preset.WEEKDAYS, rulePreset("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"))
        assertEquals(Preset.BIWEEKLY, rulePreset("FREQ=WEEKLY;INTERVAL=2;BYDAY=WE"))
        assertEquals(Preset.CUSTOM, rulePreset("FREQ=MONTHLY;BYDAY=2TU"))
        assertEquals("FREQ=WEEKLY;BYDAY=WE;COUNT=5", presetRule(Preset.WEEKLY, "2026-12-16T10:00", "FREQ=DAILY;COUNT=5"))
        assertNull(presetRule(Preset.NONE, "2026-12-16", "FREQ=DAILY"))
    }

    @Test fun writesUntilAsRfc5545Wants() {
        assertEquals("FREQ=DAILY;UNTIL=20261231T225959Z", withEnd("FREQ=DAILY;COUNT=3", RuleEnd.Until("2026-12-31"), "2026-12-14T09:00", "Europe/Prague"))
        assertEquals("FREQ=DAILY;UNTIL=20261231", withEnd("FREQ=DAILY", RuleEnd.Until("2026-12-31"), "2026-12-14", null))
        assertEquals("FREQ=DAILY;UNTIL=20261231T235959", withEnd("FREQ=DAILY", RuleEnd.Until("2026-12-31"), "2026-12-14T09:00", null))
        assertEquals(RuleEnd.Until("2026-12-31"), ruleEnd("FREQ=DAILY;UNTIL=20261231T225959Z"))
        assertEquals(RuleEnd.Count(4), ruleEnd("FREQ=DAILY;COUNT=4"))
        uniffi.cal_core.validate(uniffi.cal_core.SeriesIn("2026-12-14T09:00", "Europe/Prague", "2026-12-14T10:00", "Europe/Prague", "FREQ=DAILY;UNTIL=20261231T225959Z", emptyList(), emptyList()))
    }

    @Test fun thisOneMakesAnOverrideWithOnlyTheChangedFields() {
        val recs = listOf(standup())
        val ch = editOccurrence(recs, occOf(recs, "2026-12-16"), Scope.THIS, patchOf("title" to "Demo"), newId).single()
        assertEquals("S", ch.fields.str("series_id"))
        assertEquals("2026-12-16T09:00:00", ch.fields.str("recurrence_id"))
        assertEquals("Demo", ch.fields.str("title"))
        assertEquals("standup@x", ch.fields.str("uid"))
        assertFalse(ch.fields.containsKey("location"))
        assertNotEquals("S", ch.id)
    }

    @Test fun thisAndFollowingSplitsTheSeries() {
        val m = standup(mapOf("exdates" to listOf("2026-12-15T09:00", "2026-12-21T09:00")))
        val recs = listOf(m, ov("O1", mapOf("recurrence_id" to "2026-12-22T09:00", "start" to "2026-12-22T11:00", "start_tz" to "Europe/Prague", "end" to "2026-12-22T11:30", "end_tz" to "Europe/Prague")))
        val (old, neu, delOv, newOv) = editOccurrence(recs, occOf(recs, "2026-12-17"), Scope.FOLLOWING, patchOf("start" to "2026-12-17T10:00", "end" to "2026-12-17T10:30"), newId)
        assertEquals("S", old.id)
        assertEquals("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261217T075959Z", old.fields.str("rrule"))
        assertEquals(listOf("2026-12-15T09:00"), old.fields.list("exdates"))
        assertEquals("S", neu.fields.str("split_from"))
        assertEquals("2026-12-17T10:00", neu.fields.str("start"))
        assertEquals("2026-12-17T10:30", neu.fields.str("end"))
        assertEquals("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", neu.fields.str("rrule"))
        assertEquals(listOf("2026-12-21T10:00"), neu.fields.list("exdates"))
        assertEquals("Stand-up", neu.fields.str("title"))
        assertNotEquals("standup@x", neu.fields.str("uid"))
        assertTrue(delOv.id == "O1" && delOv.deleted)
        assertEquals(neu.id, newOv.fields.str("series_id"))
        assertEquals(neu.fields.str("uid"), newOv.fields.str("uid"))
        assertEquals("2026-12-22T10:00", newOv.fields.str("recurrence_id"))
        assertEquals("2026-12-22T12:00", newOv.fields.str("start"))
        // the two series together still give one stand-up a day, the new ones an hour later
        val after = listOf(rec("S", m.fields.mapValues { it.value.v } + old.fields), rec(neu.id, neu.fields))
        assertEquals(
            listOf("2026-12-14T09:00:00", "2026-12-16T09:00:00", "2026-12-17T10:00:00", "2026-12-18T10:00:00"),
            occ(after, "2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z").map { it.start },
        )
    }

    @Test fun thisAndFollowingSharesCount() {
        val recs = listOf(standup(mapOf("rrule" to "FREQ=DAILY;COUNT=10")))
        val ch = editOccurrence(recs, occOf(recs, "2026-12-17"), Scope.FOLLOWING, patchOf("title" to "Later"), newId)
        assertEquals("FREQ=DAILY;COUNT=3", ch[0].fields.str("rrule"))
        assertEquals("FREQ=DAILY;COUNT=7", ch[1].fields.str("rrule"))
    }

    @Test fun allMovesTheMasterTheExdatesAndEveryOverride() {
        val recs = listOf(standup(mapOf("exdates" to listOf("2026-12-15T09:00"))), ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00", "title" to "Demo")))
        val ch = editOccurrence(recs, occOf(recs, "2026-12-17"), Scope.ALL, patchOf("start" to "2026-12-17T09:30", "end" to "2026-12-17T10:00"), newId)
        assertEquals("S", ch[0].id)
        assertEquals("2026-12-14T09:30", ch[0].fields.str("start"))
        assertEquals("2026-12-14T10:00", ch[0].fields.str("end"))
        assertEquals(listOf("2026-12-15T09:30"), ch[0].fields.list("exdates"))
        assertTrue(ch[1].id == "O1" && ch[1].deleted)
        assertEquals("2026-12-16T09:30", ch[2].fields.str("recurrence_id"))
        assertEquals("Demo", ch[2].fields.str("title"))
    }

    @Test fun allWithoutATimeChangeTouchesOnlyTheMasterAndFollowingOnTheFirstIsAll() {
        val recs = listOf(standup(), ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00", "title" to "Demo")))
        assertEquals(listOf(CalChange("event", "S", "C1", patchOf("location" to "Online"))), editOccurrence(recs, occOf(recs, "2026-12-17"), Scope.ALL, patchOf("location" to "Online"), newId))
        assertEquals(listOf(CalChange("event", "S", "C1", patchOf("title" to "X"))), editOccurrence(recs, occOf(recs, "2026-12-14"), Scope.FOLLOWING, patchOf("title" to "X"), newId))
    }

    @Test fun deletesOneAsExdateTheFollowingByEndingTheSeriesAllToTheTrash() {
        val recs = listOf(standup(), ov("O1", mapOf("recurrence_id" to "2026-12-22T09:00", "title" to "Demo")))
        assertEquals(listOf(CalChange("event", "S", "C1", patchOf("exdates" to listOf("2026-12-16T09:00:00")))), deleteOccurrence(recs, occOf(recs, "2026-12-16"), Scope.THIS))
        val f = deleteOccurrence(recs, occOf(recs, "2026-12-17"), Scope.FOLLOWING)
        assertEquals("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261217T075959Z", f[0].fields.str("rrule"))
        assertTrue(f[1].id == "O1" && f[1].deleted)
        assertEquals(listOf("S" to true, "O1" to true), deleteOccurrence(recs, occOf(recs, "2026-12-17"), Scope.ALL).map { it.id to it.deleted })
    }

    @Test fun movingToAnotherCalendarCopiesTheSeriesAndAlarmsAndTrashesTheOld() {
        val alarm = Rec("event_alarm", "A1", "C1", 1, mapOf("event_id" to Field(json("S"), h), "offset_min" to Field(json(-15), h), "urgent" to Field(json(false), h)))
        val recs = listOf(standup(), ov("O1", mapOf("recurrence_id" to "2026-12-16T09:00", "title" to "Demo")), alarm)
        val (ch, nid) = moveEvent(recs, "S", "C2", newId)!!
        assertEquals(listOf(nid, ch[1].id), ch.take(2).map { it.id })
        assertTrue(ch.take(3).all { it.calendarId == "C2" && !it.deleted })
        assertEquals(nid, ch[1].fields.str("series_id"))
        assertEquals(nid, ch[2].fields.str("event_id"))
        assertEquals(listOf("O1" to "C1", "S" to "C1"), ch.drop(3).map { it.id to it.calendarId })
        assertNull(moveEvent(recs, "S", "C1", newId))
    }

    @Test fun calendarsReadTheMembersOwnRow() {
        val c = Rec("calendar", "C1", "C1", 1, mapOf("name" to Field(json("Práce"), h), "color" to Field(json("#1b8a3d"), h), "position" to Field(json("a"), h)))
        val mine = Rec("calendar_member", "M1", "C1", 1, mapOf(
            "role" to Field(json("write"), h), "hidden" to Field(json(true), h), "color" to Field(json("#c0204a"), h),
            "default_alarms" to Field(kotlinx.serialization.json.buildJsonObject { put("timed", JsonArray(listOf(JsonPrimitive(-10)))); put("all_day", JsonArray(emptyList())) }, h),
        ))
        val t = toCalendar(c, mine, 2)
        assertEquals(Role.WRITE, t.role); assertTrue(t.hidden); assertEquals("#c0204a", t.color); assertEquals(Alarms(listOf(-10), emptyList()), t.defaultAlarms); assertTrue(t.shared)
        assertEquals(Role.READ, toCalendar(c, null, 1).role)
    }
}
