package cz.remio.android.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.content.edit
import cz.remio.core.model.Reminder
import cz.remio.core.model.ReminderKind
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/** Local reminders through AlarmManager (D-048). Planning gives the full wanted set, so stale alarms are cancelled and the rest replaced. */
@Singleton
class ReminderScheduler @Inject constructor(@ApplicationContext private val ctx: Context) {
    private val am = ctx.getSystemService(AlarmManager::class.java)
    private val prefs = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)

    val scheduledCount get() = prefs.getStringSet(KEYS, emptySet())!!.size

    private fun intent(r: Reminder, action: String = ReminderReceiver.FIRE) = Intent(ctx, ReminderReceiver::class.java).setAction(action)
        .setData(android.net.Uri.parse("remio://reminder/${r.key}"))
        .putExtra(ReminderReceiver.KEY, r.key).putExtra(ReminderReceiver.TASK_ID, r.taskId).putExtra(ReminderReceiver.TITLE, r.title)
        .putExtra(ReminderReceiver.URGENT, r.urgent).putExtra(ReminderReceiver.EARLY, r.kind == ReminderKind.EARLY).putExtra(ReminderReceiver.AT, r.atMillis)

    /** The repeat of an urgent alarm is a different PendingIntent from the first fire, so cancelling one never touches the other. */
    private fun pending(r: Reminder, action: String = ReminderReceiver.FIRE) = PendingIntent.getBroadcast(
        ctx, (if (action == ReminderReceiver.REPEAT) r.key + ":repeat" else r.key).hashCode(), intent(r, action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** `triggerAt` is when it rings; the reminder keeps its own due time, the repeat needs it to check that the task is still due. */
    fun set(r: Reminder, action: String = ReminderReceiver.FIRE, triggerAt: Long = r.atMillis) {
        val pi = pending(r, action)
        if (am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi) // not exact, the diagnostics screen tells the user
    }

    /** Stops the reminder and the repeat of an urgent alarm. */
    fun cancel(r: Reminder) { am.cancel(pending(r)); am.cancel(pending(r, ReminderReceiver.REPEAT)) }

    /** Replaces everything planned before. Keys are remembered so removed or completed tasks lose their alarm. */
    fun apply(plan: List<Reminder>) {
        val old = prefs.getStringSet(KEYS, emptySet())!!
        val wanted = plan.map { it.key }.toSet()
        for (key in old - wanted) {
            val stub = Reminder(key, key.substringBefore(":"), ReminderKind.DUE, 0, false, "")
            am.cancel(pending(stub))
        }
        plan.forEach(::set)
        prefs.edit { putStringSet(KEYS, wanted) }
    }

    companion object { private const val KEYS = "keys" }
}
