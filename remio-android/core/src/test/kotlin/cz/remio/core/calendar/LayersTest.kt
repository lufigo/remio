package cz.remio.core.calendar

import cz.remio.core.model.ReminderKind
import cz.remio.core.model.Task
import cz.remio.core.model.TaskList
import cz.remio.core.sync.Field
import cz.remio.core.sync.Rec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** Calendar step 2 on Android: the task layer, converting, links and event reminders (the same rules as `web/src/lib/calendar.ts`). */
class LayersTest {
    private val prg = ZoneId.of("Europe/Prague")
    private val h = "1000.0000.aaaa"
    private fun task(id: String, list: String = "L1", date: String? = null, time: String? = null, done: String? = null, title: String = id) =
        Task(id, list, title, "pozn.", date, time, false, false, 0, done, "a", null, false, null, null)
    private val lists = listOf(TaskList("L1", "Práce", "#c46f00", null, "a"), TaskList("L2", "Doma", null, null, "b"))
    private fun utc(s: String) = Instant.parse(s).toEpochMilli()
    private fun rec(entity: String, id: String, container: String, f: Map<String, Any?>, deleted: String? = null) =
        Rec(entity, id, container, 1, f.mapValues { Field(json(it.value), h) }, deleted)
    private fun cal(hidden: Boolean = false) = CalendarT("C1", "Práce", "#1b8a3d", null, "a", "local", Role.OWNER, hidden, false, DEFAULT_ALARMS, "M1", false)

    @Test fun taskLayerKeepsDatedTasksOfListsThatAreOnInTheRange() {
        val tasks = listOf(
            task("a", date = "2026-12-21", time = "10:30:00"), task("b", date = "2026-12-21", done = "2026-12-20T10:00:00Z"),
            task("c", date = "2026-12-28"), task("d"), task("e", list = "L2", date = "2026-12-22"), task("f", list = "gone", date = "2026-12-21"),
        )
        val all = taskItems(tasks, lists, emptySet(), "2026-12-21", "2026-12-28", prg)
        assertEquals(listOf("b", "a", "e"), all.map { it.task.id }) // all-day first (midnight), the timed one at 10:30
        val a = all.first { it.task.id == "a" }
        assertEquals("10:30", a.time)
        assertEquals(utc("2026-12-21T09:30:00Z"), a.startMs)
        assertEquals(TASK_ROW_MS, a.endMs - a.startMs)
        assertEquals(86_400_000L, all.first { it.task.id == "b" }.let { it.endMs - it.startMs })
        assertEquals("#c46f00", a.color)
        assertEquals(listOf("b", "a"), taskItems(tasks, lists, setOf("L2"), "2026-12-21", "2026-12-28", prg).map { it.task.id })
    }

    @Test fun anEventFromATaskTakesItsTimeForAnHourOrItsDateAsAllDay() {
        val timed = eventFromTask(task("a", date = "2026-12-21", time = "10:30:00", title = "Porada"), "2026-12-20", "Europe/Prague")
        assertEquals("2026-12-21T10:30", timed["start"]); assertEquals("2026-12-21T11:30", timed["end"])
        assertEquals("Europe/Prague", timed["start_tz"]); assertEquals("Porada", timed["title"]); assertEquals("pozn.", timed["notes"])
        val day = eventFromTask(task("b", date = "2026-12-21"), "2026-12-20", "Europe/Prague")
        assertEquals("2026-12-21", day["start"]); assertEquals("2026-12-22", day["end"]); assertNull(day["start_tz"])
        assertEquals("2026-12-20", eventFromTask(task("c"), "2026-12-20")["start"]) // no date: today
    }

    @Test fun aTaskFromAnOccurrenceFloatsInTheViewersWallTime() {
        val ev = rec("event", "E", "C1", mapOf(
            "uid" to "e@x", "title" to "Let", "notes" to "Kufr", "location" to "Letiště", "start" to "2026-12-21T09:00", "start_tz" to "UTC",
            "end" to "2026-12-21T10:00", "end_tz" to "UTC", "rdates" to emptyList<String>(), "exdates" to emptyList<String>(), "status" to "confirmed",
        ))
        val o = occurrences(listOf(ev), mapOf("C1" to cal()), utc("2026-12-21T00:00:00Z"), utc("2026-12-22T00:00:00Z"), prg).single()
        val t = taskFromEvent(o, prg)
        assertEquals("2026-12-21", t["remind_date"]); assertEquals("10:00", t["remind_time"]) // 09:00 UTC is 10:00 in Prague
        assertEquals("Kufr\nLetiště", t["notes"])
    }

    @Test fun linksAreFoundFromBothEnds() {
        val recs = listOf(
            rec("link", "K1", "K1", convertedLink("task" to "T", "event" to "E")),
            rec("link", "K2", "K2", convertedLink("event" to "E2", "task" to "T")),
            rec("link", "K3", "K3", convertedLink("task" to "T", "event" to "E3"), deleted = "5.0000.a"),
        )
        assertEquals(listOf("E", "E2"), linksOf(recs, "task", "T").map { it.id })
        assertEquals(listOf(LinkEnd("K1", "task", "T", "converted")), linksOf(recs, "event", "E"))
    }

    @Test fun eventRemindersRingForEachOccurrenceAndSkipBusyAndPastOnes() {
        val series = rec("event", "S", "C1", mapOf(
            "uid" to "s@x", "title" to "Stand-up", "start" to "2026-12-21T09:00", "start_tz" to "Europe/Prague", "end" to "2026-12-21T09:30",
            "end_tz" to "Europe/Prague", "rrule" to "FREQ=DAILY;COUNT=3", "rdates" to emptyList<String>(), "exdates" to emptyList<String>(), "status" to "confirmed",
        ))
        val allDay = rec("event", "D", "C1", mapOf(
            "uid" to "d@x", "title" to "Narozeniny", "start" to "2026-12-23", "end" to "2026-12-24", "rdates" to emptyList<String>(), "exdates" to emptyList<String>(), "status" to "confirmed",
        ))
        val busy = rec("event", "B", "C1", mapOf("uid" to "b@x", "start" to "2026-12-21T12:00", "start_tz" to "Europe/Prague", "end" to "2026-12-21T13:00", "end_tz" to "Europe/Prague")).copy(busy = true)
        val alarms = listOf(
            EventAlarm("A1", "C1", "S", -15, null, true), EventAlarm("A2", "C1", "D", -900, null, false),
            EventAlarm("A3", "C1", "B", -10, null, false),
        )
        val now = utc("2026-12-21T07:50:00Z") // 8:50 in Prague: the first stand-up alarm (8:45) has passed
        val plan = planEventReminders(listOf(series, allDay, busy), mapOf("C1" to cal()), alarms, now, prg)
        assertEquals(
            listOf(utc("2026-12-22T07:45:00Z"), utc("2026-12-22T08:00:00Z"), utc("2026-12-23T07:45:00Z")),
            plan.map { it.atMillis },
        )
        val first = plan[0]
        assertEquals(ReminderKind.EVENT, first.kind)
        assertTrue(first.urgent)
        assertEquals("event:S@2026-12-22T09:00:00", first.taskId)
        assertEquals("ev:A1:2026-12-22T09:00:00", first.key)
        assertEquals(utc("2026-12-22T08:00:00Z"), first.startMs)
        assertTrue(plan[1].allDay) // 9:00 the day before the birthday
        assertEquals("event:D@", plan[1].taskId)
        // a hidden calendar rings no more, nor does a calendar with no alarms
        assertTrue(planEventReminders(listOf(series), mapOf("C1" to cal(hidden = true)), alarms, now, prg).isEmpty())
        assertTrue(planEventReminders(listOf(series), mapOf("C1" to cal()), emptyList(), now, prg).isEmpty())
    }

    @Test fun aFixedAlarmRingsAtItsInstant() {
        val ev = rec("event", "E", "C1", mapOf(
            "uid" to "e@x", "title" to "X", "start" to "2026-12-21T09:00", "start_tz" to "Europe/Prague", "end" to "2026-12-21T10:00", "end_tz" to "Europe/Prague",
            "rdates" to emptyList<String>(), "exdates" to emptyList<String>(),
        ))
        val o = occurrences(listOf(ev), mapOf("C1" to cal()), utc("2026-12-21T00:00:00Z"), utc("2026-12-22T00:00:00Z"), prg).single()
        assertEquals(utc("2026-12-20T18:00:00Z"), alarmAt(o, EventAlarm("A", "C1", "E", null, "2026-12-20T18:00:00Z", false), prg))
        assertEquals(utc("2026-12-21T07:30:00Z"), alarmAt(o, EventAlarm("A", "C1", "E", -30, null, false), prg))
        assertNull(alarmAt(o, EventAlarm("A", "C1", "E", null, null, false), prg))
    }
}
