package cz.remio.core

import cz.remio.core.model.CalEvent
import cz.remio.core.model.CalendarMapping
import cz.remio.core.model.CalendarMapping.Diff
import cz.remio.core.model.RepeatEnd
import cz.remio.core.model.RepeatRule
import cz.remio.core.model.Task
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class CalendarMappingTest {
    private val prague = ZoneId.of("Europe/Prague")
    private fun task(title: String = "Zavolat zubaři", date: String? = "2027-07-30", time: String? = "12:00", notes: String = "", done: Boolean = false, rule: RepeatRule? = null) =
        Task("t1", "l1", title, notes, date, time, false, false, 0, if (done) "2027-01-01T00:00:00Z" else null, "a0", null, rule != null, rule, null)

    private fun ev(t: Task, footer: List<String> = emptyList()) = CalendarMapping.taskToEvent(t, prague, "Hotovo", footer)!!
    private fun changes(t: Task, actual: CalEvent) = (CalendarMapping.diff(t, ev(t), actual, prague) as Diff.Changes).fields

    @Test fun timedTaskIsAThirtyMinuteEventInTheDeviceZone() {
        val e = ev(task())
        assertEquals(Instant.parse("2027-07-30T10:00:00Z").toEpochMilli(), e.startMillis) // 12:00 CEST
        assertEquals(e.startMillis + 30 * 60_000, e.endMillis)
        assertEquals("Europe/Prague", e.timezone); assertEquals(false, e.allDay); assertNull(e.rrule)
    }

    @Test fun taskWithoutTimeIsAnAllDayEventAtUtcMidnight() {
        val e = ev(task(time = null))
        assertEquals(true, e.allDay); assertEquals("UTC", e.timezone)
        assertEquals(Instant.parse("2027-07-30T00:00:00Z").toEpochMilli(), e.startMillis)
        assertEquals(Instant.parse("2027-07-31T00:00:00Z").toEpochMilli(), e.endMillis)
        assertNull(CalendarMapping.taskToEvent(task(date = null), prague, "Hotovo", emptyList()))
    }

    @Test fun doneTaskKeepsItsPrefixAndFooterIsSeparatedFromNotes() {
        val e = ev(task(done = true, notes = "Tel. v poznámce"), listOf("#live", "Priorita: vysoká"))
        assertEquals("Hotovo: Zavolat zubaři", e.title)
        assertEquals("Tel. v poznámce\n\n-- remio --\n#live\nPriorita: vysoká", e.description)
    }

    @Test fun recurringEventUsesDurationAndRrule() {
        val r = RepeatRule("week", 2, listOf(1, 3), end = RepeatEnd.Count(5))
        val e = ev(task(rule = r))
        assertEquals("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5", e.rrule)
        assertNull(e.endMillis); assertEquals("PT30M", e.duration)
        assertEquals("FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31", CalendarMapping.toRrule(RepeatRule("month", monthday = 31), prague, false))
    }

    @Test fun rruleRoundTripsAndRejectsWhatRemioCannotKeep() {
        for (r in listOf(
            RepeatRule("day", 3), RepeatRule("week", 1, listOf(2, 4, 7)), RepeatRule("month", 1, monthday = 15), RepeatRule("year", 2),
            RepeatRule("day", 1, end = RepeatEnd.OnDate("2027-12-31")),
        )) assertEquals(r, CalendarMapping.parseRrule(CalendarMapping.toRrule(r, prague, false), prague))
        assertNull(CalendarMapping.parseRrule("FREQ=MONTHLY;BYDAY=2TU", prague)) // second Tuesday
        assertNull(CalendarMapping.parseRrule("FREQ=MONTHLY;BYMONTHDAY=1,15", prague))
        assertNull(CalendarMapping.parseRrule("FREQ=YEARLY;BYMONTH=3", prague))
        assertNull(CalendarMapping.parseRrule("FREQ=HOURLY", prague))
        assertNotNull(CalendarMapping.parseRrule("RRULE:FREQ=DAILY;WKST=MO", prague))
    }

    @Test fun untilDateSurvivesTheUtcConversion() {
        val s = CalendarMapping.toRrule(RepeatRule("day", 1, end = RepeatEnd.OnDate("2027-12-31")), prague, false)
        assertEquals("FREQ=DAILY;INTERVAL=1;UNTIL=20271231T225959Z", s) // end of 31 Dec in Prague (CET)
        assertEquals(RepeatEnd.OnDate("2027-12-31"), CalendarMapping.parseRrule(s, prague)!!.end)
        assertEquals("FREQ=DAILY;INTERVAL=1;UNTIL=20271231", CalendarMapping.toRrule(RepeatRule("day", 1, end = RepeatEnd.OnDate("2027-12-31")), prague, true))
    }

    @Test fun anUntouchedEventChangesNothing() {
        val t = task(notes = "abc", rule = RepeatRule("day", 1, end = RepeatEnd.Never, completionMode = true))
        assertTrue(changes(t, ev(t, listOf("#x"))).isEmpty()) // the footer and the stored task mode do not count as edits
    }

    @Test fun editingTitleNotesAndTimeInTheCalendarGivesTheMatchingFields() {
        val t = task(notes = "old")
        val moved = ev(t).copy(title = "Nový název", description = "new\n\n-- remio --\n#x", startMillis = Instant.parse("2027-07-31T07:30:00Z").toEpochMilli())
        val c = changes(t, moved)
        assertEquals(JsonPrimitive("Nový název"), c["title"]); assertEquals(JsonPrimitive("new"), c["notes"])
        assertEquals(JsonPrimitive("2027-07-31"), c["remind_date"]); assertEquals(JsonPrimitive("09:30"), c["remind_time"])
    }

    @Test fun switchingToAllDayClearsTheTimeAndEditingADoneEventKeepsTheCleanTitle() {
        val t = task(done = true)
        val allDay = ev(t).copy(allDay = true, timezone = "UTC", startMillis = Instant.parse("2027-08-02T00:00:00Z").toEpochMilli())
        val c = changes(t, allDay)
        assertEquals(JsonPrimitive("2027-08-02"), c["remind_date"]); assertEquals(JsonNull, c["remind_time"])
        assertNull(c["title"]) // "Hotovo: " is not part of the title
    }

    @Test fun repeatEditedInTheCalendar() {
        val t = task()
        assertEquals(JsonNull, changes(task(rule = RepeatRule("day")), ev(task(rule = RepeatRule("day"))).copy(rrule = null))["repeat_rule"])
        val weekly = changes(t, ev(t).copy(rrule = "FREQ=WEEKLY;BYDAY=MO"))["repeat_rule"]
        assertNotNull(weekly)
        assertEquals(Diff.UnsupportedRepeat, CalendarMapping.diff(t, ev(t), ev(t).copy(rrule = "FREQ=MONTHLY;BYDAY=2TU"), prague))
    }

    @Test fun newEventBecomesATask() {
        val e = CalEvent("Porada", "agenda", false, Instant.parse("2027-09-01T06:00:00Z").toEpochMilli(), null, "PT1H", "Europe/Prague", "FREQ=DAILY;INTERVAL=1")
        val f = CalendarMapping.newTaskFields(e, prague, "Bez názvu")
        assertEquals(JsonPrimitive("Porada"), f["title"]); assertEquals(JsonPrimitive("2027-09-01"), f["remind_date"]); assertEquals(JsonPrimitive("08:00"), f["remind_time"])
        assertEquals(JsonPrimitive("agenda"), f["notes"]); assertNotNull(f["repeat_rule"])
        assertEquals(JsonPrimitive("Bez názvu"), CalendarMapping.newTaskFields(e.copy(title = " "), prague, "Bez názvu")["title"])
    }

    @Test fun hashChangesWithAnyContentChange() {
        val e = ev(task())
        assertEquals(e.hash(), ev(task()).hash())
        assertTrue(e.hash() != e.copy(title = "x").hash())
        assertTrue(e.hash() != e.copy(startMillis = e.startMillis + 1).hash())
    }
}
