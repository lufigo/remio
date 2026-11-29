package cz.remio.core

import cz.remio.core.model.RepeatEnd
import cz.remio.core.model.RepeatRule
import cz.remio.core.model.advance
import cz.remio.core.model.step
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Same cases as web/test/recurrence.test.ts. */
class RecurrenceTest {
    private fun rule(freq: String = "day", interval: Int = 1, weekdays: List<Int>? = null, monthday: Int? = null, completion: Boolean = false, end: RepeatEnd = RepeatEnd.Never) =
        RepeatRule(freq, interval, weekdays, monthday, completion, end)

    @Test fun stepDaysWeeksMonthsYears() {
        assertEquals("2026-12-02", step(rule(interval = 3), "2026-11-29"))
        assertEquals("2027-01-13", step(rule("week", 2), "2026-12-30"))
        val m = rule("month", monthday = 31)
        assertEquals("2027-02-28", step(m, "2027-01-31"))
        assertEquals("2027-03-31", step(m, "2027-02-28")) // back to the 31st
        assertEquals("2027-01-15", step(rule("month"), "2026-12-15"))
        assertEquals("2027-02-10", step(rule("month", 13), "2026-01-10"))
        assertEquals("2029-02-28", step(rule("year"), "2028-02-29"))
        assertEquals("2028-02-29", step(rule("year", 4), "2024-02-29"))
    }

    @Test fun stepWeekdays() {
        val mw = rule("week", weekdays = listOf(1, 3))
        assertEquals("2026-12-02", step(mw, "2026-11-30")) // Mon -> Wed
        assertEquals("2026-12-07", step(mw, "2026-12-02")) // Wed -> next Mon
        assertEquals("2026-12-02", step(mw, "2026-12-01"))
        assertEquals("2026-12-14", step(rule("week", 2, listOf(1, 3)), "2026-12-02"))
        assertEquals("2026-12-06", step(rule("week", weekdays = listOf(7)), "2026-11-29"))
    }

    @Test fun advanceScheduleAndCompletion() {
        val today = "2026-11-28"
        assertEquals("2026-11-29", advance(rule(), "2026-11-28", today)!!.date)
        assertEquals("2026-11-29", advance(rule(), "2026-11-20", today)!!.date)
        assertEquals("2026-11-30", advance(rule("week"), "2026-11-23", today)!!.date)
        assertEquals("2026-12-06", advance(rule(), "2026-12-05", today)!!.date)
        assertEquals("2026-11-29", advance(rule(), null, today)!!.date)
        assertEquals("2026-12-05", advance(rule("week", completion = true), "2026-10-01", today)!!.date)
    }

    @Test fun advanceEnds() {
        val byDate = rule(end = RepeatEnd.OnDate("2026-11-29"))
        assertEquals("2026-11-29", advance(byDate, "2026-11-28", "2026-11-28")!!.date)
        assertNull(advance(byDate, "2026-11-29", "2026-11-29"))
        val byCount = rule(end = RepeatEnd.Count(2))
        val a = advance(byCount, "2026-11-28", "2026-11-28")!!
        assertEquals(RepeatEnd.Count(1), a.rule.end)
        assertNull(advance(a.rule, a.date, a.date)) // the last occurrence completes the task
    }

    @Test fun parseRoundTripAndRejectsGarbage() {
        val r = rule("week", 2, listOf(3, 1), end = RepeatEnd.Count(5))
        assertEquals(rule("week", 2, listOf(1, 3), end = RepeatEnd.Count(5)), RepeatRule.parse(r.toJson()))
        assertNull(RepeatRule.parse(Json.parseToJsonElement("""{"freq":"hour"}""")))
        assertNull(RepeatRule.parse(Json.parseToJsonElement("""{"freq":"day","interval":0}""")))
        assertNull(RepeatRule.parse(Json.parseToJsonElement("""{"freq":"week","weekdays":[8]}""")))
    }

    @Test fun editorRulesAreNormalised() {
        assertNull(cz.remio.core.model.buildRule(null, 1, emptySet(), false, RepeatEnd.Never, "2027-07-30"))
        val w = cz.remio.core.model.buildRule("week", 2, setOf(3, 1, 9), true, RepeatEnd.Count(0), "2027-07-30")!!
        assertEquals(listOf(1, 3), w.weekdays); assertEquals(2, w.interval); assertEquals(true, w.completionMode); assertEquals(RepeatEnd.Count(1), w.end)
        assertNull(cz.remio.core.model.buildRule("day", 1, setOf(1), false, RepeatEnd.Never, "2027-07-30")!!.weekdays) // weekdays only for weekly
        assertEquals(31, cz.remio.core.model.buildRule("month", 1, emptySet(), false, RepeatEnd.Never, "2027-01-31")!!.monthday)
        assertEquals(RepeatEnd.Never, cz.remio.core.model.buildRule("day", 1, emptySet(), false, RepeatEnd.OnDate("2027-01-01"), "2027-07-30")!!.end)
        assertEquals(999, cz.remio.core.model.buildRule("day", 5000, emptySet(), false, RepeatEnd.Never, "2027-07-30")!!.interval)
        // what the editor writes is what the parser reads back
        assertEquals(w, RepeatRule.parse(w.toJson()))
    }
}
