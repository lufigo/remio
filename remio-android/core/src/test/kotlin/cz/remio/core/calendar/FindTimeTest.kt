package cz.remio.core.calendar

import cz.remio.core.calendar.FindTime.Block
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class FindTimeTest {
    private val zone = ZoneId.of("Europe/Prague")
    private val day = LocalDate.of(2026, 12, 21) // a Monday
    private fun at(h: Int, m: Int = 0, d: LocalDate = day) = d.atTime(h, m).atZone(zone).toInstant().toEpochMilli()
    private val work = mapOf("1" to listOf(listOf("09:00", "17:00")), "2" to listOf(listOf("09:00", "12:00"), listOf("13:00", "17:00")))

    @Test fun freeIsHalfOpen() {
        val busy = listOf(listOf(Block(at(10), at(11))))
        assertTrue(FindTime.free(busy, at(9), at(10)))
        assertTrue(FindTime.free(busy, at(11), at(12)))
        assertFalse(FindTime.free(busy, at(10, 30), at(11, 30)))
    }

    @Test fun skipsBusyBlocksOfEveryoneKnown() {
        val a = listOf(Block(at(9), at(10)))
        val b = listOf(Block(at(10), at(11)))
        val s = FindTime.suggestions(listOf(a, b), day, zone, 60, work, true, true, at(0))
        assertEquals(listOf(at(11), at(11, 30), at(12)), s)
    }

    @Test fun keepsInsideWorkingRangesAndSkipsDaysOff() {
        // Monday full, Tuesday has a lunch break, the weekend is off
        val busy = listOf(listOf(Block(at(9), at(17))))
        val s = FindTime.suggestions(busy, day, zone, 180, work, true, true, at(0), max = 5)
        assertEquals(listOf(at(9, 0, day.plusDays(1)), at(13, 0, day.plusDays(1)), at(13, 30, day.plusDays(1))), s.take(3))
        // Wednesday to Sunday are off: the fifth is the following Monday
        assertEquals(at(14, 0, day.plusDays(1)), s[3])
        assertEquals(at(9, 0, day.plusDays(7)), s[4])
    }

    @Test fun noTimesBeforeNowAndOutsideHoursWhenNotWorkOnly() {
        val s = FindTime.suggestions(emptyList(), day, zone, 30, work, true, false, at(19), max = 3)
        assertEquals(listOf(at(19, 30), at(8, 0, day.plusDays(1)), at(8, 30, day.plusDays(1))), s)
    }

    @Test fun unknownHoursFallBackToEightToSix() {
        val s = FindTime.suggestions(emptyList(), day, zone, 600, null, false, true, at(0), max = 20)
        assertEquals(at(8), s.first())
        assertEquals(8, s.size) // one 10-hour slot a day for the 8 days
    }

    @Test fun badRangesAreIgnored() {
        val bad = mapOf("1" to listOf(listOf("17:00", "09:00"), listOf("x", "10:00"), listOf("09:00")))
        assertTrue(FindTime.rangesOf(bad, day).isEmpty())
    }
}
