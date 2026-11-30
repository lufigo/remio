package cz.remio.android.reminders

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import cz.remio.android.R

object Channels {
    const val REMINDERS = "reminders"
    const val URGENT = "urgent"
    /** The id the server puts into the push for a task assigned to the user. */
    const val ASSIGNED = "assigned"

    /** Urgent uses the alarm audio usage, so it sounds through the silent mode like a clock alarm (D-011). */
    fun ensure(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(REMINDERS, ctx.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(ASSIGNED, ctx.getString(R.string.channel_assigned), NotificationManager.IMPORTANCE_DEFAULT))
        nm.createNotificationChannel(
            NotificationChannel(URGENT, ctx.getString(R.string.channel_urgent), NotificationManager.IMPORTANCE_HIGH).apply {
                description = ctx.getString(R.string.channel_urgent_desc)
                setSound(
                    RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
                )
                enableVibration(true)
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            },
        )
    }
}
