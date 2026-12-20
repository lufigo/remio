package cz.remio.core.model

import cz.remio.core.sync.Edit
import cz.remio.core.sync.Entities
import cz.remio.core.sync.Uuid7
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

enum class ReminderKind { DUE, EARLY, EVENT }

/**
 * One local notification to schedule. `key` is stable per task and kind, so re-planning replaces rather than duplicates.
 * For an event (D-092) `taskId` is the destination of the occurrence and [startMs] its start.
 */
data class Reminder(
    val key: String, val taskId: String, val kind: ReminderKind, val atMillis: Long, val urgent: Boolean, val title: String,
    val startMs: Long = 0, val allDay: Boolean = false,
)

/**
 * Plans the nearest reminders from local data (D-006). Reminder time is floating (D-009): the stored local date and time
 * are read in the zone the device is in NOW, so 12:00 is 12:00 wherever the user is. Overdue tasks are not re-announced.
 * A task assigned to someone else, or created by someone else when unassigned, notifies only that person (D-023).
 */
fun planReminders(
    tasks: List<Task>, userId: String, zone: ZoneId, nowMs: Long,
    allDayTime: LocalTime = LocalTime.of(9, 0), horizonMs: Long = 14L * 86_400_000, limit: Int = 60,
): List<Reminder> {
    val out = mutableListOf<Reminder>()
    for (t in tasks) {
        if (t.completedAt != null) continue
        val owner = t.assigneeId ?: t.createdBy
        if (owner != null && owner != userId) continue
        val date = t.remindDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: continue
        val time = t.remindTime?.let { runCatching { LocalTime.parse(it) }.getOrNull() } ?: allDayTime
        val due = date.atTime(time).atZone(zone).toInstant().toEpochMilli() // a DST gap resolves forward
        if (due > nowMs) out += Reminder("${t.id}:due", t.id, ReminderKind.DUE, due, t.urgent, t.title)
        val off = t.earlyOffsetMin
        if (off != null && off > 0) {
            val early = due - off * 60_000L
            if (early > nowMs) out += Reminder("${t.id}:early", t.id, ReminderKind.EARLY, early, false, t.title)
        }
    }
    return out.filter { it.atMillis <= nowMs + horizonMs }.sortedBy { it.atMillis }.take(limit)
}

/**
 * What completing or reopening a task writes. A recurring task gets a completion record for the occurrence plus the move to the next
 * date in one batch (SYNC.md), the last occurrence completes the task for real.
 */
fun toggleDoneEdits(t: Task, userId: String, today: String, now: Instant = Instant.now(), newId: () -> String = Uuid7::generate): List<Edit> {
    if (t.completedAt != null) return listOf(Edit(Entities.TASK, t.id, t.listId, mapOf("completed_at" to JsonNull, "completed_by" to JsonNull)))
    val done = mapOf("completed_at" to JsonPrimitive(now.toString()), "completed_by" to JsonPrimitive(userId))
    val rule = t.rule
    if (!t.recurring || rule == null) return listOf(Edit(Entities.TASK, t.id, t.listId, done))
    val next = advance(rule, t.remindDate, today)
    return listOf(
        Edit(Entities.COMPLETION, newId(), t.listId, mapOf("task_id" to JsonPrimitive(t.id), "occurrence_date" to JsonPrimitive(t.remindDate ?: today)) + done),
        Edit(Entities.TASK, t.id, t.listId, if (next != null) mapOf("remind_date" to JsonPrimitive(next.date), "repeat_rule" to next.rule.toJson()) else done),
    )
}

/** Snooze moves the reminder to a later local date and time; the task keeps its other fields. */
fun snoozeEdit(t: Task, minutes: Int, zone: ZoneId, now: Instant = Instant.now()): Edit {
    val at = now.plusSeconds(minutes * 60L).atZone(zone)
    return Edit(Entities.TASK, t.id, t.listId, mapOf("remind_date" to JsonPrimitive(at.toLocalDate().toString()), "remind_time" to JsonPrimitive("%02d:%02d".format(at.hour, at.minute))))
}
