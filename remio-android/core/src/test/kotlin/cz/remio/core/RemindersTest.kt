package cz.remio.core

import cz.remio.core.model.ReminderKind
import cz.remio.core.model.RepeatEnd
import cz.remio.core.model.RepeatRule
import cz.remio.core.model.Task
import cz.remio.core.model.planReminders
import cz.remio.core.model.snoozeEdit
import cz.remio.core.model.toggleDoneEdits
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class RemindersTest {
    private val prague = ZoneId.of("Europe/Prague")
    private val tokyo = ZoneId.of("Asia/Tokyo")
    private val now = Instant.parse("2027-07-30T08:00:00Z").toEpochMilli()

    private fun task(id: String = "t1", date: String? = "2027-07-30", time: String? = "12:00", urgent: Boolean = false, done: Boolean = false,
                     assignee: String? = null, creator: String? = null, early: Int? = null, rule: RepeatRule? = null) =
        Task(id, "l1", "Úkol $id", "", date, time, urgent, false, 0, if (done) "2027-01-01T00:00:00Z" else null, "a0", null, rule != null, rule, assignee, creator, early)

    private fun plan(vararg t: Task, zone: ZoneId = prague, now: Long = this.now) = planReminders(t.toList(), "me", zone, now)

    @Test fun floatingTimeIsReadInTheCurrentZone() {
        val early = Instant.parse("2027-07-30T00:00:00Z").toEpochMilli()
        val p = plan(task(), now = early)[0].atMillis
        val j = plan(task(), zone = tokyo, now = early)[0].atMillis
        assertEquals(Instant.parse("2027-07-30T10:00:00Z").toEpochMilli(), p) // 12:00 Prague (CEST)
        assertEquals(Instant.parse("2027-07-30T03:00:00Z").toEpochMilli(), j) // 12:00 Tokyo
    }

    @Test fun allDayTaskUsesTheDefaultTimeAndPastOrDoneOnesAreSkipped() {
        assertEquals(Instant.parse("2027-07-30T07:00:00Z").toEpochMilli(), plan(task(time = null), now = now - 7_200_000)[0].atMillis)
        assertTrue(plan(task(time = "07:00")).isEmpty()) // overdue is not announced again
        assertTrue(plan(task(done = true)).isEmpty())
        assertTrue(plan(task(date = null)).isEmpty())
    }

    @Test fun earlyReminderAndUrgentFlag() {
        val p = plan(task(early = 60, urgent = true))
        assertEquals(listOf(ReminderKind.EARLY, ReminderKind.DUE), p.map { it.kind })
        assertEquals(listOf(false, true), p.map { it.urgent }) // only the due moment is an alarm
        assertTrue(plan(task(time = "10:30", early = 120)).none { it.kind == ReminderKind.EARLY }) // early moment already passed
    }

    @Test fun assignedToSomeoneElseIsSilent() {
        assertTrue(plan(task(assignee = "jana")).isEmpty())
        assertEquals(1, plan(task(assignee = "me", creator = "jana")).size)
        assertTrue(plan(task(creator = "jana")).isEmpty())
        assertEquals(1, plan(task(creator = "me")).size)
        assertEquals(1, plan(task()).size) // unknown creator still notifies
    }

    @Test fun dstGapResolvesForwardAndLimitKeepsTheNearest() {
        val gap = planReminders(listOf(task(date = "2027-03-28", time = "02:30")), "me", prague, Instant.parse("2027-03-27T00:00:00Z").toEpochMilli())
        assertEquals(Instant.parse("2027-03-28T01:30:00Z").toEpochMilli(), gap[0].atMillis) // 03:30 CEST
        val many = (1..80).map { task("t$it", time = "%02d:%02d".format(12 + it / 60, it % 60)) }
        val p = planReminders(many, "me", prague, now, limit = 5)
        assertEquals(5, p.size)
        assertEquals(p.sortedBy { it.atMillis }, p)
    }

    @Test fun completingRecurringWritesCompletionAndMovesDate() {
        val rule = RepeatRule("day", 1, end = RepeatEnd.Never)
        val e = toggleDoneEdits(task(rule = rule, date = "2027-07-30"), "me", "2027-07-30", newId = { "c1" })
        assertEquals(listOf("completion", "task"), e.map { it.entity })
        assertEquals(JsonPrimitive("2027-07-31"), e[1].fields["remind_date"])
        assertEquals(1, toggleDoneEdits(task(), "me", "2027-07-30").size)
        assertEquals(kotlinx.serialization.json.JsonNull, toggleDoneEdits(task(done = true), "me", "2027-07-30")[0].fields["completed_at"])
    }

    @Test fun snoozeSetsALaterLocalDateAndTime() {
        val e = snoozeEdit(task(), 10, prague, Instant.parse("2027-07-30T10:00:00Z"))
        assertEquals(JsonPrimitive("2027-07-30"), e.fields["remind_date"])
        assertEquals(JsonPrimitive("12:10"), e.fields["remind_time"])
    }
}
