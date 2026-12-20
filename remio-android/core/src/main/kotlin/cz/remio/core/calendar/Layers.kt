package cz.remio.core.calendar

import cz.remio.core.model.ReminderKind
import cz.remio.core.model.Reminder
import cz.remio.core.model.Task
import cz.remio.core.model.TaskList
import cz.remio.core.sync.Entities
import cz.remio.core.sync.Rec
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// ---- tasks as a layer (D-094): on for every list by default, switched off per list on the device ----

/** A dated task in the calendar: in the all-day lane without a time, as a narrow row with one. */
data class TaskOcc(val key: String, val task: Task, val date: String, val time: String?, val startMs: Long, val endMs: Long, val color: String?, val listName: String)

const val TASK_ROW_MS = 30 * 60_000L

/** Dated tasks of the lists not switched off, between two dates (`to` exclusive); completed ones too, they stay struck through. */
fun taskItems(tasks: List<Task>, lists: List<TaskList>, off: Set<String>, from: String, to: String, zone: ZoneId = ZoneId.systemDefault()): List<TaskOcc> {
    val byId = lists.associateBy { it.id }
    val out = mutableListOf<TaskOcc>()
    for (t in tasks) {
        val d = t.remindDate ?: continue
        val l = byId[t.listId] ?: continue
        if (t.listId in off || d < from || d >= to) continue
        val time = t.remindTime?.take(5)
        val start = runCatching { if (time != null) zonedMs("${d}T$time", zone) else zonedMs(d, zone) }.getOrNull() ?: continue
        out += TaskOcc("t:${t.id}", t, d, time, start, start + if (time != null) TASK_ROW_MS else 86_400_000L, l.color, l.name)
    }
    return out.sortedWith(compareBy<TaskOcc> { it.startMs }.thenBy { it.task.completedAt != null }.thenBy { it.task.title })
}

// ---- converting between a task and an event (D-095): the original stays, a `converted` link joins them ----

/** An event from a task: its time for an hour, its date as an all-day event, no date as today. Floating task time is read in [tz]. */
fun eventFromTask(t: Task, today: String, tz: String = ZoneId.systemDefault().id): Map<String, Any?> {
    val date = t.remindDate ?: today
    val time = t.remindTime?.take(5)
    val base = if (time == null) newEventFields(t.title, date, addDays(date, 1), true, tz)
    else "${date}T$time".let { s -> newEventFields(t.title, s, shiftWall(s, 60), false, tz) }
    return base + ("notes" to t.notes)
}

/** A task from an occurrence: dated on its day, with its start time unless it is all-day (in the viewer's wall time; task time floats). */
fun taskFromEvent(o: Occ, zone: ZoneId = ZoneId.systemDefault()): Map<String, Any?> {
    val wall = if (o.allDay) o.start.take(10) else wallIn(o.startMs, zone.id, zone)
    return mapOf(
        "title" to o.ev.title, "notes" to listOf(o.ev.notes, o.ev.location.orEmpty()).filter { it.isNotBlank() }.joinToString("\n"),
        "remind_date" to wall.take(10), "remind_time" to if (o.allDay) null else wall.substring(11, 16),
    )
}

/** One end of a link seen from the other: what it points at and why. */
data class LinkEnd(val linkId: String, val type: String, val id: String, val kind: String)

/** Live links that join this record to another one, either way round. */
fun linksOf(recs: List<Rec>, type: String, id: String): List<LinkEnd> = recs.filter { it.entity == Entities.LINK && !it.isDeleted }.mapNotNull { r ->
    fun f(n: String) = (r.fields[n]?.v as? JsonPrimitive)?.content.orEmpty()
    when {
        f("source_type") == type && f("source_id") == id -> LinkEnd(r.id, f("target_type"), f("target_id"), f("kind"))
        f("target_type") == type && f("target_id") == id -> LinkEnd(r.id, f("source_type"), f("source_id"), f("kind"))
        else -> null
    }
}

fun convertedLink(from: Pair<String, String>, to: Pair<String, String>): Map<String, Any?> = mapOf(
    "source_type" to from.first, "source_id" to from.second, "target_type" to to.first, "target_id" to to.second, "kind" to "converted",
)

// ---- personal reminders of events (D-092) ----

/**
 * When an alarm of an occurrence rings: a timed event counts from its start, an all-day one from midnight of its first
 * day on the device (540 is 9:00 that day, -900 is 9:00 the day before), a fixed alarm at its instant.
 */
fun alarmAt(o: Occ, a: EventAlarm, zone: ZoneId = ZoneId.systemDefault()): Long? {
    a.at?.let { return runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }
    val off = a.offsetMin ?: return null
    val base = if (o.allDay) LocalDate.parse(o.start.take(10)).atStartOfDay(zone).toInstant().toEpochMilli() else o.startMs
    return base + off * 60_000L
}

/**
 * Reminders of the user's own event alarms within the horizon, for the local scheduler (D-092). An alarm belongs to the
 * series and rings for each of its occurrences; events seen only as busy time have no alarms to ring.
 */
fun planEventReminders(
    events: List<Rec>, cals: Map<String, CalendarT>, alarms: List<EventAlarm>, nowMs: Long, zone: ZoneId = ZoneId.systemDefault(),
    horizonMs: Long = 14L * 86_400_000, limit: Int = 60, invited: Map<String, InvitedAt> = emptyMap(),
): List<Reminder> {
    if (alarms.isEmpty()) return emptyList()
    val byEvent = alarms.groupBy { it.eventId }
    // the earliest alarm offered is a week before an all-day event, so a week back covers every alarm in the horizon
    val occ = occurrences(events, cals, nowMs - 8 * 86_400_000L, nowMs + horizonMs + 8 * 86_400_000L, zone, invited)
    val out = mutableListOf<Reminder>()
    for (o in occ) {
        if (o.ev.busy) continue
        for (a in byEvent[o.master.id].orEmpty()) {
            val at = alarmAt(o, a, zone) ?: continue
            if (at <= nowMs || at > nowMs + horizonMs) continue
            val dest = "event:${o.master.id}@${o.recurrenceId ?: ""}"
            out += Reminder("ev:${a.id}:${o.recurrenceId ?: o.start}", dest, ReminderKind.EVENT, at, a.urgent, o.ev.title, o.startMs, o.allDay)
        }
    }
    return out.sortedBy { it.atMillis }.take(limit)
}
