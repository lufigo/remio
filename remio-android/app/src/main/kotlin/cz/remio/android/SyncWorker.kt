package cz.remio.android

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import cz.remio.android.auth.Auth
import cz.remio.android.auth.SessionManager
import cz.remio.android.calendar.CalendarSync
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import java.util.concurrent.TimeUnit

@EntryPoint
@InstallIn(SingletonComponent::class)
interface SyncDeps {
    fun session(): SessionManager
    fun calendar(): CalendarSync
    fun settings(): cz.remio.android.auth.SettingsStore
}

/**
 * Pulls changes while the app is closed. Without a server push (FCM, or a build without google-services.json) this is what keeps the planned
 * reminders and the calendar mirror fresh: the sync updates the records, and the reminder engine and the calendar
 * mirror in the app process re-plan from them.
 */
class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val deps = EntryPointAccessors.fromApplication(applicationContext, SyncDeps::class.java)
        if (!deps.settings().autoSync.value) return Result.success()
        val a = deps.session().awaitReady() as? Auth.LoggedIn ?: return Result.success() // signed out: nothing to do
        a.repo.sync()
        deps.calendar().nudge() // picks up edits made in a calendar app while remio was closed
        return Result.success()
    }

    companion object {
        /** Android runs periodic work at best every 15 minutes, and later in Doze. */
        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("sync", ExistingPeriodicWorkPolicy.KEEP, req)
        }
    }
}
