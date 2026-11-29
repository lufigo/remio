package cz.remio.core

import cz.remio.core.model.parseSmart
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as web/test/smart.test.ts (a Saturday, 2026-11-28). */
class SmartTest {
    private val today = "2026-11-28"
    private fun p(s: String) = parseSmart(s, today)
    private fun date(s: String) = p(s).fields["remind_date"]?.jsonPrimitive?.content

    @Test fun designExample() {
        val r = p("Dobít O2 zítra v 12 každý rok #live")
        assertEquals("Dobít O2", r.title)
        assertEquals(listOf("live"), r.tags)
        assertEquals(JsonPrimitive("2026-11-29"), r.fields["remind_date"])
        assertEquals(JsonPrimitive("12:00"), r.fields["remind_time"])
        val rule = r.fields["repeat_rule"] as JsonObject
        assertEquals("year", rule["freq"]!!.jsonPrimitive.content)
        assertEquals(1, rule["interval"]!!.jsonPrimitive.int)
    }

    @Test fun english() {
        val r = p("Call dentist tomorrow at 5pm every 2 weeks")
        assertEquals("Call dentist", r.title)
        assertEquals(JsonPrimitive("17:00"), r.fields["remind_time"])
        val rule = r.fields["repeat_rule"] as JsonObject
        assertEquals("week", rule["freq"]!!.jsonPrimitive.content)
        assertEquals(2, rule["interval"]!!.jsonPrimitive.int)
    }

    @Test fun priorityAndPlainText() {
        assertEquals("Koupit mléko", p("Koupit mléko !!").title)
        assertEquals(JsonPrimitive(2), p("Koupit mléko !!").fields["priority"])
        val plain = p("Koupit mléko")
        assertEquals("Koupit mléko", plain.title); assertEquals(emptyMap<String, Any>(), plain.fields); assertEquals(emptyList<String>(), plain.tags)
    }

    @Test fun weekdaysAreStrictlyAfterToday() {
        assertEquals("2026-12-05", date("schůzka v sobotu"))
        assertEquals("2026-11-30", date("schůzka v pondělí"))
        assertEquals("2026-12-04", date("meeting on friday"))
    }

    @Test fun dayMonthRollsToNextYearAndRejectsImpossibleDates() {
        assertEquals("2026-12-05", date("faktura 5. 12."))
        assertEquals("2027-03-01", date("daně 1.3."))
        assertEquals("31.2. nic", p("31.2. nic").title)
    }

    @Test fun isoRelativeAndMonthly() {
        assertEquals("2027-01-15", date("x 2027-01-15"))
        assertEquals("2026-12-01", date("x za 3 dny"))
        val r = p("nájem každý měsíc")
        assertEquals("2026-11-28", r.fields["remind_date"]!!.jsonPrimitive.content)
        val rule = r.fields["repeat_rule"] as JsonObject
        assertEquals("month", rule["freq"]!!.jsonPrimitive.content)
        assertEquals(28, rule["monthday"]!!.jsonPrimitive.int)
    }

    @Test fun timeAloneMeansTodayAndBadTimeStays() {
        val r = p("zavolat 9:30")
        assertEquals(JsonPrimitive(today), r.fields["remind_date"])
        assertEquals(JsonPrimitive("09:30"), r.fields["remind_time"])
        assertEquals("kód v 99", p("kód v 99").title)
    }

    @Test fun onlyKeywordsKeepsTheOriginalTitle() {
        assertEquals("zítra", p("zítra").title)
    }
}
