package cz.remio.android

import android.app.Application
import cz.remio.android.reminders.Channels
import cz.remio.android.reminders.ReminderEngine
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

@HiltAndroidApp
class RemioApp : Application() {
    @Inject lateinit var engine: ReminderEngine
    @Inject lateinit var calendar: cz.remio.android.calendar.CalendarSync

    override fun onCreate() {
        super.onCreate()
        CrashLog.install(this)
        Thread { java.io.File(cacheDir, "attachments").deleteRecursively() }.start() // opened attachments and exports are private data, they do not outlive the process
        Channels.ensure(this)
        calendar.start()
        SyncWorker.schedule(this)
        engine.start() // also after a reboot: the process starts for the boot receiver and plans the alarms again
    }
}
