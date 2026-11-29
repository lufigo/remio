package cz.remio.android

import android.app.Application
import cz.remio.android.reminders.Channels
import cz.remio.android.reminders.ReminderEngine
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

@HiltAndroidApp
class RemioApp : Application() {
    @Inject lateinit var engine: ReminderEngine

    override fun onCreate() {
        super.onCreate()
        Channels.ensure(this)
        engine.start() // also after a reboot: the process starts for the boot receiver and plans the alarms again
    }
}
