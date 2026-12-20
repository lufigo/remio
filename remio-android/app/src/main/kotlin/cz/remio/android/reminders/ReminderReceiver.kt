package cz.remio.android.reminders

import android.Manifest
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import cz.remio.android.MainActivity
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.android.auth.SessionManager
import cz.remio.core.model.Reminder
import cz.remio.core.model.ReminderKind
import cz.remio.core.model.planReminders
import cz.remio.core.model.snoozeEdit
import cz.remio.core.model.toTask
import cz.remio.core.model.toggleDoneEdits
import cz.remio.core.sync.Entities
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject

/** Fires reminders and handles the Complete and Snooze actions of their notifications. An urgent one repeats until it is confirmed (D-011). */
@AndroidEntryPoint
class ReminderReceiver : BroadcastReceiver() {
    @Inject lateinit var scheduler: ReminderScheduler
    @Inject lateinit var session: SessionManager
    @Inject lateinit var settings: cz.remio.android.auth.SettingsStore

    override fun onReceive(ctx: Context, intent: Intent) {
        val r = read(intent) ?: return
        when (intent.action) {
            FIRE -> fire(ctx, r)
            REPEAT -> {
                val pr = goAsync()
                CoroutineScope(Dispatchers.Default).launch {
                    try { if (stillDue(r)) fire(ctx, r) else stop(ctx, r) } finally { pr.finish() }
                }
            }
            DONE, SNOOZE -> {
                val pr = goAsync()
                CoroutineScope(Dispatchers.Default).launch {
                    try { act(ctx, r, intent.action == DONE) } finally { pr.finish() }
                }
            }
        }
    }

    private fun fire(ctx: Context, r: Reminder) {
        Channels.ensure(ctx)
        if (ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        fun action(label: Int, what: String) = NotificationCompat.Action(
            0, ctx.getString(label),
            PendingIntent.getBroadcast(ctx, (r.key + what).hashCode(), copy(ctx, r, what), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
        )
        val event = r.kind == ReminderKind.EVENT
        val b = NotificationCompat.Builder(ctx, if (r.urgent) Channels.URGENT else Channels.REMINDERS)
            .setSmallIcon(R.drawable.ic_notification).setContentTitle(r.title.ifBlank { ctx.getString(R.string.cal_untitled) }).setContentIntent(open).setAutoCancel(true)
            .setContentText(if (event) eventText(ctx, r) else ctx.getString(if (r.kind == ReminderKind.EARLY) R.string.notification_early else R.string.notification_due))
            .setCategory(when { r.urgent -> Notification.CATEGORY_ALARM; event -> Notification.CATEGORY_EVENT; else -> Notification.CATEGORY_REMINDER })
            .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        // an event has nothing to complete: its alert is only dismissed or, when urgent, snoozed (D-092)
        if (event) { if (r.urgent) b.addAction(action(R.string.cal_alarm_ok, DONE)).addAction(action(R.string.snooze, SNOOZE)) }
        else b.addAction(action(R.string.complete, DONE)).addAction(action(R.string.snooze, SNOOZE))
        if (r.urgent) {
            val full = PendingIntent.getActivity(ctx, r.key.hashCode(), AlarmActivity.intent(ctx, r), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.setFullScreenIntent(full, true).setOngoing(true)
            // the alarm comes back until the user completes or snoozes it
            scheduler.set(r, REPEAT, triggerAt = System.currentTimeMillis() + REPEAT_MS)
        }
        nm.notify(r.key.hashCode(), b.build())
    }

    /** The repeat only rings while the task is still open and due at that moment: not after it was completed, deleted, moved or its owner signed out. */
    private suspend fun stillDue(r: Reminder): Boolean {
        if (r.taskId == TEST_TASK) return true
        val a = session.awaitReady() as? Auth.LoggedIn ?: return false
        if (r.kind == ReminderKind.EVENT) {
            // the alarm is still there and the occurrence has not moved
            val d = cz.remio.android.buildCalData(a.repo.records.first(), a.userId)
            return cz.remio.core.calendar.planEventReminders(d.events, d.calMap, d.alarms, r.atMillis - 1, ZoneId.systemDefault(), horizonMs = 60_000, limit = 100, invited = d.invited)
                .any { it.key == r.key && kotlin.math.abs(it.atMillis - r.atMillis) < 60_000 } || r.key.endsWith(":snooze")
        }
        val rec = a.repo.records.first().find { it.entity == Entities.TASK && it.id == r.taskId && !it.isDeleted } ?: return false
        val allDay = runCatching { java.time.LocalTime.parse(settings.allDayTime.value) }.getOrDefault(java.time.LocalTime.of(9, 0))
        return planReminders(listOf(rec.toTask()), a.userId, ZoneId.systemDefault(), r.atMillis - 1, allDayTime = allDay)
            .any { it.key == r.key && kotlin.math.abs(it.atMillis - r.atMillis) < 60_000 }
    }

    private fun stop(ctx: Context, r: Reminder) {
        ctx.getSystemService(NotificationManager::class.java).cancel(r.key.hashCode())
        scheduler.cancel(r)
    }

    private suspend fun act(ctx: Context, r: Reminder, complete: Boolean) {
        stop(ctx, r)
        if (r.taskId == TEST_TASK) return
        if (r.kind == ReminderKind.EVENT) {
            // snoozing an event's alert rings it again in 10 minutes; the event itself does not change
            if (!complete) scheduler.set(r.copy(key = r.key.removeSuffix(":snooze") + ":snooze", atMillis = System.currentTimeMillis() + SNOOZE_MIN * 60_000L))
            return
        }
        val a = session.awaitReady() as? Auth.LoggedIn ?: return
        val rec = a.repo.records.first().find { it.entity == Entities.TASK && it.id == r.taskId && !it.isDeleted } ?: return
        val t = rec.toTask()
        val edits = when {
            complete -> if (t.completedAt != null) return else toggleDoneEdits(t, a.userId, LocalDate.now().toString()) // a stale notification must not reopen a task done elsewhere
            r.kind == ReminderKind.EARLY -> return // snoozing the early reminder only dismisses it, the due time stays
            else -> listOf(snoozeEdit(t, SNOOZE_MIN, ZoneId.systemDefault()))
        }
        a.repo.commit(edits)
        a.repo.sync()
    }

    companion object {
        const val FIRE = "cz.remio.android.REMINDER_FIRE"
        const val REPEAT = "cz.remio.android.REMINDER_REPEAT"
        const val DONE = "cz.remio.android.REMINDER_DONE"
        const val SNOOZE = "cz.remio.android.REMINDER_SNOOZE"
        const val KEY = "key"; const val TASK_ID = "task"; const val TITLE = "title"; const val URGENT = "urgent"; const val EARLY = "early"; const val AT = "at"
        const val KIND = "kind"; const val START = "start"; const val ALL_DAY = "allDay"
        const val TEST_TASK = "test"
        const val SNOOZE_MIN = 10
        const val REPEAT_MS = 2 * 60_000L

        fun copy(ctx: Context, r: Reminder, action: String) = fill(Intent(ctx, ReminderReceiver::class.java).setAction(action).setData(android.net.Uri.parse("remio://reminder/${r.key}")), r)

        /** Everything a reminder needs travels in the intent, so firing it needs no database. */
        fun fill(i: Intent, r: Reminder): Intent = i.putExtra(KEY, r.key).putExtra(TASK_ID, r.taskId).putExtra(TITLE, r.title).putExtra(URGENT, r.urgent)
            .putExtra(EARLY, r.kind == ReminderKind.EARLY).putExtra(KIND, r.kind.name).putExtra(AT, r.atMillis).putExtra(START, r.startMs).putExtra(ALL_DAY, r.allDay)

        fun read(i: Intent): Reminder? {
            val kind = i.getStringExtra(KIND)?.let { k -> ReminderKind.entries.find { it.name == k } } ?: if (i.getBooleanExtra(EARLY, false)) ReminderKind.EARLY else ReminderKind.DUE
            return Reminder(
                i.getStringExtra(KEY) ?: return null, i.getStringExtra(TASK_ID) ?: return null, kind, i.getLongExtra(AT, 0),
                i.getBooleanExtra(URGENT, false), i.getStringExtra(TITLE).orEmpty(), i.getLongExtra(START, 0), i.getBooleanExtra(ALL_DAY, false),
            )
        }

        /** "Today at 10:30", "Tomorrow, all day": when the event starts. */
        fun eventText(ctx: Context, r: Reminder): String {
            val zone = ZoneId.systemDefault()
            val start = java.time.Instant.ofEpochMilli(r.startMs).atZone(zone)
            val today = LocalDate.now(zone)
            val day = when (start.toLocalDate()) {
                today -> ctx.getString(R.string.today)
                today.plusDays(1) -> ctx.getString(R.string.tomorrow)
                else -> start.toLocalDate().format(java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.MEDIUM))
            }
            return if (r.allDay) ctx.getString(R.string.cal_alarm_text_all_day, day)
            else ctx.getString(R.string.cal_alarm_text, day, start.toLocalTime().format(java.time.format.DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT)))
        }
    }
}
