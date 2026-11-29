package cz.remio.core.model

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import java.time.LocalDate
import java.time.YearMonth

sealed interface RepeatEnd {
    data object Never : RepeatEnd
    data class OnDate(val date: String) : RepeatEnd
    /** Occurrences still to come INCLUDING the current one: completing the last one (count 1) finishes the task. */
    data class Count(val count: Int) : RepeatEnd
}

/** `repeat_rule`, see DATA-MODEL.md. `weekdays` are ISO numbers (1 = Monday .. 7 = Sunday). Port of web/src/lib/recurrence.ts. */
data class RepeatRule(
    val freq: String, val interval: Int = 1, val weekdays: List<Int>? = null, val monthday: Int? = null,
    val completionMode: Boolean = false, val end: RepeatEnd = RepeatEnd.Never,
) {
    fun toJson(): JsonElement = buildJsonObject {
        put("freq", freq); put("interval", interval)
        weekdays?.let { put("weekdays", buildJsonArray { it.forEach { d -> add(JsonPrimitive(d)) } }) }
        monthday?.let { put("monthday", it) }
        put("mode", if (completionMode) "completion" else "schedule")
        put("end", buildJsonObject {
            when (end) {
                RepeatEnd.Never -> put("type", "never")
                is RepeatEnd.OnDate -> { put("type", "date"); put("date", end.date) }
                is RepeatEnd.Count -> { put("type", "count"); put("count", end.count) }
            }
        })
    }

    companion object {
        private val DATE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
        private fun int(v: JsonElement?, min: Int, max: Int): Int? = (v as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.takeIf { it in min..max }

        /** Reads a rule written by any client; anything unusable gives null (the task then counts as "recurring, unsupported"). */
        fun parse(v: JsonElement?): RepeatRule? {
            val r = v as? JsonObject ?: return null
            val freq = (r["freq"] as? JsonPrimitive)?.contentOrNull?.takeIf { it in setOf("day", "week", "month", "year") } ?: return null
            val interval = if (r["interval"] == null) 1 else int(r["interval"], 1, 999) ?: return null
            var weekdays: List<Int>? = null
            (r["weekdays"] as? JsonArray)?.let { arr ->
                val w = arr.map { int(it, 1, 7) ?: return null }.toSortedSet().toList()
                if (w.isNotEmpty()) weekdays = w
            }
            val monthday = if (r["monthday"] == null || r["monthday"] is JsonNull) null else int(r["monthday"], 1, 31) ?: return null
            val e = r["end"] as? JsonObject
            val end = when ((e?.get("type") as? JsonPrimitive)?.contentOrNull) {
                "date" -> RepeatEnd.OnDate((e["date"] as? JsonPrimitive)?.contentOrNull?.takeIf { DATE.matches(it) } ?: return null)
                "count" -> RepeatEnd.Count(int(e["count"], 1, 9999) ?: return null)
                else -> RepeatEnd.Never
            }
            return RepeatRule(freq, interval, weekdays, monthday, (r["mode"] as? JsonPrimitive)?.contentOrNull == "completion", end)
        }
    }
}

private fun date(s: String) = LocalDate.parse(s)
private fun LocalDate.addDays(n: Int) = plusDays(n.toLong()).toString()
private fun weekNo(d: LocalDate) = Math.floorDiv(d.toEpochDay() + 3, 7L) // weeks start on Monday

/** First occurrence strictly after `from`. Month ends clamp (31st -> 28th/30th) without drifting, because the day comes from the rule. */
fun step(rule: RepeatRule, from: String): String {
    val d = date(from)
    when (rule.freq) {
        "day" -> return d.addDays(rule.interval)
        "week" -> {
            val wd = rule.weekdays
            if (wd.isNullOrEmpty()) return d.addDays(7 * rule.interval)
            for (i in 1..7 * rule.interval + 7) {
                val n = d.plusDays(i.toLong())
                if (n.dayOfWeek.value in wd && (weekNo(n) - weekNo(d)) % rule.interval == 0L) return n.toString()
            }
        }
        "month" -> {
            val ym = YearMonth.of(d.year, d.monthValue).plusMonths(rule.interval.toLong())
            return ym.atDay(minOf(rule.monthday ?: d.dayOfMonth, ym.lengthOfMonth())).toString()
        }
    }
    val ym = YearMonth.of(d.year + rule.interval, d.monthValue)
    return ym.atDay(minOf(d.dayOfMonth, ym.lengthOfMonth())).toString()
}

data class Advanced(val date: String, val rule: RepeatRule)

/**
 * What completing an occurrence does. `due` is the task's current date (null: treat today as the occurrence).
 * "schedule" keeps the rhythm and skips occurrences already in the past, "completion" counts from today.
 * Returns null when the series is over, then the task is completed for real.
 */
fun advance(rule: RepeatRule, due: String?, today: String): Advanced? {
    var next = step(rule, if (rule.completionMode) today else (due ?: today))
    if (!rule.completionMode) { var i = 0; while (next <= today && i++ < 1000) next = step(rule, next) }
    val end = rule.end
    if (end is RepeatEnd.OnDate && next > end.date) return null
    if (end is RepeatEnd.Count) {
        if (end.count <= 1) return null
        return Advanced(next, rule.copy(end = RepeatEnd.Count(end.count - 1)))
    }
    return Advanced(next, rule)
}


/**
 * The rule the editor produces. `freq` null means no repeat. Weekdays belong to weekly rules only, the day of the month is taken from
 * the date the series starts on (a rule on the 31st clamps in short months without drifting), numbers are kept inside what the server accepts.
 */
fun buildRule(freq: String?, interval: Int, weekdays: Set<Int>, completionMode: Boolean, end: RepeatEnd, anchorDate: String): RepeatRule? {
    if (freq == null || freq !in setOf("day", "week", "month", "year")) return null
    val cleanEnd = when (end) {
        is RepeatEnd.Count -> RepeatEnd.Count(end.count.coerceIn(1, 9999))
        is RepeatEnd.OnDate -> if (end.date >= anchorDate) end else RepeatEnd.Never // an end before the start would stop the series at once
        RepeatEnd.Never -> end
    }
    return RepeatRule(
        freq, interval.coerceIn(1, 999), weekdays.filter { it in 1..7 }.toSortedSet().toList().takeIf { freq == "week" && it.isNotEmpty() },
        if (freq == "month") LocalDate.parse(anchorDate).dayOfMonth else null, completionMode, cleanEnd,
    )
}

/** Early reminder choices in minutes before the due time (null: none). */
val EARLY_OFFSETS = listOf(null, 5, 15, 30, 60, 1440)
