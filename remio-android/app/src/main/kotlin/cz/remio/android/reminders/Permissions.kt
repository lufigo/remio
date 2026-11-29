package cz.remio.android.reminders

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings

/** What Android lets remio do for reminders. Each of these is granted separately by the user. */
data class PermissionState(val notifications: Boolean, val exactAlarms: Boolean, val fullScreen: Boolean, val unrestrictedBattery: Boolean) {
    val allGranted get() = notifications && exactAlarms && fullScreen && unrestrictedBattery
    val criticalMissing get() = !notifications || !exactAlarms
}

object Permissions {
    fun state(ctx: Context) = PermissionState(
        notifications = ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
        exactAlarms = ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms(),
        // before Android 14 the full-screen permission is granted at install
        fullScreen = Build.VERSION.SDK_INT < 34 || ctx.getSystemService(NotificationManager::class.java).canUseFullScreenIntent(),
        unrestrictedBattery = ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName),
    )

    private fun pkg(ctx: Context) = Uri.parse("package:${ctx.packageName}")
    fun exactAlarmsIntent(ctx: Context) = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg(ctx))
    @androidx.annotation.RequiresApi(34)
    fun fullScreenIntent(ctx: Context) = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg(ctx))
    /** The list of apps, not the direct request dialog: that one needs a permission Google Play restricts. */
    fun batteryIntent() = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
    fun notificationsIntent(ctx: Context) = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
}
