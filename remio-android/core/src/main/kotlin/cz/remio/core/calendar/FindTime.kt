package cz.remio.core.calendar

import cz.remio.core.net.WeekHours
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * "Najít čas" (D-108): times when everyone whose busy time is known is free. People who do not share it are left out
 * of the check, the screen says so. The same rules as the web (`FindTime.svelte`).
 */
object FindTime {
    /** A half-open busy block in epoch milliseconds. */
    data class Block(val start: Long, val end: Long)

    /** Free for everyone known between [a] and [b]. */
    fun free(known: List<List<Block>>, a: Long, b: Long): Boolean = known.all { bs -> bs.none { it.start < b && it.end > a } }

    /** The working ranges of a day as (start, end) local times; null or a missing day is a day off. */
    fun rangesOf(hours: WeekHours?, day: LocalDate): List<Pair<LocalTime, LocalTime>> =
        hours?.get(day.dayOfWeek.value.toString()).orEmpty().mapNotNull { r ->
            val a = r.getOrNull(0)?.let { runCatching { LocalTime.parse(it) }.getOrNull() }
            val b = r.getOrNull(1)?.let { runCatching { LocalTime.parse(it) }.getOrNull() }
            if (a != null && b != null && a < b) a to b else null
        }

    /**
     * Up to [max] starts in the [days] days from [from], every 30 minutes, after [now]. With [workOnly] only inside the
     * working [hours] (8:00–18:00 when they are not known), otherwise 8:00–20:00.
     */
    fun suggestions(
        known: List<List<Block>>, from: LocalDate, zone: ZoneId, durationMin: Int, hours: WeekHours?, hoursKnown: Boolean,
        workOnly: Boolean, now: Long, max: Int = 3, days: Int = 8,
    ): List<Long> {
        val out = mutableListOf<Long>()
        val len = durationMin * 60_000L
        for (i in 0 until days) {
            val d = from.plusDays(i.toLong())
            val ranges = when {
                !workOnly -> listOf(LocalTime.of(8, 0) to LocalTime.of(20, 0))
                hoursKnown -> rangesOf(hours, d)
                else -> listOf(LocalTime.of(8, 0) to LocalTime.of(18, 0))
            }
            for ((a, b) in ranges) {
                val end = d.atTime(b).atZone(zone).toInstant().toEpochMilli()
                var m = d.atTime(a).atZone(zone).toInstant().toEpochMilli()
                while (m + len <= end) {
                    if (m > now && free(known, m, m + len)) { out += m; if (out.size >= max) return out }
                    m += 30 * 60_000L
                }
            }
        }
        return out
    }
}
