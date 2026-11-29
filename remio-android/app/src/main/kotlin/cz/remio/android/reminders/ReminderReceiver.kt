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

    override fun onReceive(ctx: Context, intent: Intent) {
        val r = Reminder(
            intent.getStringExtra(KEY) ?: return, intent.getStringExtra(TASK_ID) ?: return,
            if (intent.getBooleanExtra(EARLY, false)) ReminderKind.EARLY else ReminderKind.DUE,
            intent.getLongExtra(AT, 0), intent.getBooleanExtra(URGENT, false), intent.getStringExtra(TITLE).orEmpty(),
        )
        when (intent.action) {
            FIRE, REPEAT -> fire(ctx, r)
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
        val b = NotificationCompat.Builder(ctx, if (r.urgent) Channels.URGENT else Channels.REMINDERS)
            .setSmallIcon(R.drawable.ic_notification).setContentTitle(r.title).setContentIntent(open).setAutoCancel(true)
            .setContentText(ctx.getString(if (r.kind == ReminderKind.EARLY) R.string.notification_early else R.string.notification_due))
            .setCategory(if (r.urgent) Notification.CATEGORY_ALARM else Notification.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(action(R.string.complete, DONE)).addAction(action(R.string.snooze, SNOOZE))
        if (r.urgent) {
            val full = PendingIntent.getActivity(ctx, r.key.hashCode(), AlarmActivity.intent(ctx, r), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.setFullScreenIntent(full, true).setOngoing(true)
            // the alarm comes back until the user completes or snoozes it
            scheduler.set(r.copy(atMillis = System.currentTimeMillis() + REPEAT_MS), REPEAT)
        }
        nm.notify(r.key.hashCode(), b.build())
    }

    private suspend fun act(ctx: Context, r: Reminder, complete: Boolean) {
        ctx.getSystemService(NotificationManager::class.java).cancel(r.key.hashCode())
        scheduler.cancel(r) // stops the repeat of an urgent alarm
        if (r.taskId == TEST_TASK) return
        val a = session.auth.value as? Auth.LoggedIn ?: return
        val rec = a.repo.records.first().find { it.entity == Entities.TASK && it.id == r.taskId && !it.isDeleted } ?: return
        val t = rec.toTask()
        val edits = if (complete) toggleDoneEdits(t, a.userId, LocalDate.now().toString()) else listOf(snoozeEdit(t, SNOOZE_MIN, ZoneId.systemDefault()))
        a.repo.commit(edits)
        a.repo.sync()
    }

    companion object {
        const val FIRE = "cz.remio.android.REMINDER_FIRE"
        const val REPEAT = "cz.remio.android.REMINDER_REPEAT"
        const val DONE = "cz.remio.android.REMINDER_DONE"
        const val SNOOZE = "cz.remio.android.REMINDER_SNOOZE"
        const val KEY = "key"; const val TASK_ID = "task"; const val TITLE = "title"; const val URGENT = "urgent"; const val EARLY = "early"; const val AT = "at"
        const val TEST_TASK = "test"
        const val SNOOZE_MIN = 10
        const val REPEAT_MS = 2 * 60_000L

        fun copy(ctx: Context, r: Reminder, action: String) = Intent(ctx, ReminderReceiver::class.java).setAction(action)
            .setData(android.net.Uri.parse("remio://reminder/${r.key}"))
            .putExtra(KEY, r.key).putExtra(TASK_ID, r.taskId).putExtra(TITLE, r.title).putExtra(URGENT, r.urgent).putExtra(EARLY, r.kind == ReminderKind.EARLY).putExtra(AT, r.atMillis)
    }
}
