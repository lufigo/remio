package cz.remio.core.model

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** A task as a calendar event, in the terms of the Android Calendar Provider (all times in epoch millis). */
data class CalEvent(
    val title: String, val description: String, val allDay: Boolean,
    val startMillis: Long, val endMillis: Long?, val duration: String?, val timezone: String, val rrule: String?,
) {
    /** Content fingerprint, kept in the event next to what we wrote: a different value later means somebody edited the event. */
    fun hash(): String = MessageDigest.getInstance("SHA-256")
        .digest(listOf(title, description, allDay, startMillis, endMillis, duration, timezone, rrule).joinToString("\u0001").toByteArray())
        .joinToString("") { "%02x".format(it) }.take(24)
}

object CalendarMapping {
    const val MARKER = "-- remio --" // what follows is generated (tags, priority, subtasks) and never read back
    private const val DEFAULT_MINUTES = 30L
    private val DONE_PREFIXES = listOf("Hotovo: ", "Done: ")

    /** Null when the task has no date: it is not in the calendar. `doneLabel` is the localized word in front of a completed task. */
    fun taskToEvent(t: Task, zone: ZoneId, doneLabel: String, footer: List<String>): CalEvent? {
        val date = t.remindDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return null
        val time = t.remindTime?.let { runCatching { LocalTime.parse(it) }.getOrNull() }
        val title = (if (t.completedAt != null) "$doneLabel: " else "") + t.title
        val desc = buildString {
            append(t.notes.trimEnd())
            if (footer.isNotEmpty()) { if (isNotEmpty()) append("\n\n"); append(MARKER).append('\n').append(footer.joinToString("\n")) }
        }
        val rule = t.rule?.let { toRrule(it, zone, allDay = time == null) }
        return if (time == null) {
            val start = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
            CalEvent(title, desc, true, start, if (rule == null) start + 86_400_000 else null, if (rule != null) "P1D" else null, "UTC", rule)
        } else {
            val start = date.atTime(time).atZone(zone).toInstant().toEpochMilli() // floating: read in the zone the device is in now (D-009)
            CalEvent(title, desc, false, start, if (rule == null) start + DEFAULT_MINUTES * 60_000 else null, if (rule != null) "PT${DEFAULT_MINUTES}M" else null, zone.id, rule)
        }
    }

    private val DAYS = listOf("MO", "TU", "WE", "TH", "FR", "SA", "SU")
    private val UNTIL_DATE = DateTimeFormatter.ofPattern("yyyyMMdd")
    private val UNTIL_UTC = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'")

    fun toRrule(r: RepeatRule, zone: ZoneId, allDay: Boolean): String = buildList {
        add("FREQ=" + when (r.freq) { "day" -> "DAILY"; "week" -> "WEEKLY"; "month" -> "MONTHLY"; else -> "YEARLY" })
        add("INTERVAL=${r.interval}")
        r.weekdays?.takeIf { r.freq == "week" }?.let { add("BYDAY=" + it.joinToString(",") { d -> DAYS[d - 1] }) }
        r.monthday?.takeIf { r.freq == "month" }?.let { add("BYMONTHDAY=$it") }
        when (val e = r.end) {
            RepeatEnd.Never -> {}
            is RepeatEnd.Count -> add("COUNT=${e.count}")
            is RepeatEnd.OnDate -> {
                val d = LocalDate.parse(e.date)
                add("UNTIL=" + if (allDay) d.format(UNTIL_DATE) else d.plusDays(1).atStartOfDay(zone).minusSeconds(1).withZoneSameInstant(ZoneOffset.UTC).format(UNTIL_UTC))
            }
        }
    }.joinToString(";")

    /** Reads an RRULE back. Null for anything remio cannot express (BYSETPOS, several month days, "second Tuesday", ...). */
    fun parseRrule(rrule: String, zone: ZoneId): RepeatRule? {
        val p = rrule.removePrefix("RRULE:").split(";").filter { it.isNotBlank() }.associate { kv -> kv.substringBefore("=") to kv.substringAfter("=", "") }
        val freq = when (p["FREQ"]) { "DAILY" -> "day"; "WEEKLY" -> "week"; "MONTHLY" -> "month"; "YEARLY" -> "year"; else -> return null }
        if (p.keys.any { it !in setOf("FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "COUNT", "UNTIL", "WKST") }) return null
        val interval = if (p["INTERVAL"] == null) 1 else p["INTERVAL"]!!.toIntOrNull()?.takeIf { it in 1..999 } ?: return null
        val weekdays = p["BYDAY"]?.let { v ->
            val idx = v.split(",").map { DAYS.indexOf(it) + 1 }
            if (freq != "week" || idx.any { it == 0 }) return null // "2TU" and friends have a prefix and are not in DAYS
            idx.toSortedSet().toList()
        }
        val monthday = p["BYMONTHDAY"]?.let { v -> if (freq != "month") return null else v.toIntOrNull()?.takeIf { it in 1..31 } ?: return null }
        if (p["COUNT"] != null && p["UNTIL"] != null) return null
        val end = when {
            p["COUNT"] != null -> RepeatEnd.Count(p["COUNT"]!!.toIntOrNull()?.takeIf { it in 1..9999 } ?: return null)
            p["UNTIL"] != null -> RepeatEnd.OnDate(untilToDate(p["UNTIL"]!!, zone) ?: return null)
            else -> RepeatEnd.Never
        }
        return RepeatRule(freq, interval, weekdays, monthday, false, end)
    }

    private fun untilToDate(v: String, zone: ZoneId): String? = runCatching {
        if (v.contains("T")) {
            val utc = if (v.endsWith("Z")) LocalDateTime.parse(v.removeSuffix("Z"), DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss")).atZone(ZoneOffset.UTC)
            else LocalDateTime.parse(v, DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss")).atZone(zone)
            utc.withZoneSameInstant(zone).toLocalDate().toString()
        } else LocalDate.parse(v, UNTIL_DATE).toString()
    }.getOrNull()

    private fun stripDone(title: String): String { for (p in DONE_PREFIXES) if (title.startsWith(p)) return title.removePrefix(p); return title }
    private fun notesOf(description: String) = description.substringBefore(MARKER).trimEnd()

    sealed interface Diff {
        /** Fields to write on the task, empty when the event matches the task. */
        data class Changes(val fields: Map<String, JsonElement>) : Diff
        /** The recurrence the user set in the calendar is one remio cannot keep. */
        data object UnsupportedRepeat : Diff
    }

    /** What a calendar edit changes in the task. `expected` is the event as we would write it for the task now. */
    fun diff(t: Task, expected: CalEvent, actual: CalEvent, zone: ZoneId): Diff {
        val out = linkedMapOf<String, JsonElement>()
        val title = stripDone(actual.title).trim()
        if (title.isNotEmpty() && title != t.title) out["title"] = JsonPrimitive(title)
        val notes = notesOf(actual.description)
        if (notes != t.notes.trimEnd()) out["notes"] = JsonPrimitive(notes)

        val (date, time) = whenOf(actual, zone)
        if (date != t.remindDate || time != t.remindTime) {
            out["remind_date"] = JsonPrimitive(date)
            out["remind_time"] = time?.let { JsonPrimitive(it) } ?: JsonNull
        }
        if (actual.rrule != expected.rrule) {
            if (actual.rrule.isNullOrBlank()) out["repeat_rule"] = JsonNull
            else {
                val parsed = parseRrule(actual.rrule, zone) ?: return Diff.UnsupportedRepeat
                // same shape as before: keep the task's mode (schedule or completion) instead of resetting it
                val keep = t.rule?.takeIf { it.copy(completionMode = false) == parsed }
                if (keep == null) out["repeat_rule"] = parsed.toJson()
            }
        }
        return Diff.Changes(out)
    }

    /** Local date and time of an event; an all-day event has a date only. */
    fun whenOf(e: CalEvent, zone: ZoneId): Pair<String, String?> {
        if (e.allDay) return Instant.ofEpochMilli(e.startMillis).atZone(ZoneOffset.UTC).toLocalDate().toString() to null
        val z = runCatching { ZoneId.of(e.timezone) }.getOrDefault(zone)
        val l = Instant.ofEpochMilli(e.startMillis).atZone(z).toLocalDateTime()
        return l.toLocalDate().toString() to "%02d:%02d".format(l.hour, l.minute)
    }

    /** A new event in a list's calendar becomes a task with these fields (title falls back to a placeholder the caller supplies). */
    fun newTaskFields(e: CalEvent, zone: ZoneId, untitled: String): Map<String, JsonElement> {
        val (date, time) = whenOf(e, zone)
        val out = linkedMapOf<String, JsonElement>(
            "title" to JsonPrimitive(stripDone(e.title).trim().ifEmpty { untitled }), "remind_date" to JsonPrimitive(date),
        )
        time?.let { out["remind_time"] = JsonPrimitive(it) }
        notesOf(e.description).takeIf { it.isNotEmpty() }?.let { out["notes"] = JsonPrimitive(it) }
        e.rrule?.takeIf { it.isNotBlank() }?.let { r -> parseRrule(r, zone)?.let { out["repeat_rule"] = it.toJson() } }
        return out
    }
}
