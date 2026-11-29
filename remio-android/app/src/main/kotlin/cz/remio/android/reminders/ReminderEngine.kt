package cz.remio.android.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import cz.remio.android.auth.Auth
import cz.remio.android.auth.SessionManager
import cz.remio.android.buildData
import cz.remio.core.model.Task
import cz.remio.core.model.planReminders
import cz.remio.core.model.toTask
import cz.remio.core.sync.Entities
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.time.ZoneId
import javax.inject.Inject
import javax.inject.Singleton

/** Keeps alarms in step with the local data: every change of the records, a sync, a restart or a time zone change re-plans (SYNC.md, "Připomínky po syncu"). */
@OptIn(FlowPreview::class, kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@Singleton
class ReminderEngine @Inject constructor(private val session: SessionManager, private val scheduler: ReminderScheduler, private val settings: cz.remio.android.auth.SettingsStore) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    @Volatile private var last: Pair<List<Task>, String>? = null

    private var started = false

    @Synchronized
    fun start() {
        if (started) return
        started = true
        scope.launch {
            session.auth.flatMapLatest { a ->
                if (a !is Auth.LoggedIn) {
                    if (a is Auth.LoggedOut && !a.expired) { last = null; scheduler.apply(emptyList()) } // signed out on purpose: no alarms of that account
                    emptyFlow()
                } else a.repo.records.debounce(1_000).map { recs -> buildData(recs, a.userId, a.name).tasks to a.userId } // live tasks of live lists only
            }.collect { last = it; replan() }
        }
        scope.launch { settings.allDayTime.collect { replan() } }
    }

    fun replan() {
        val (tasks, user) = last ?: return
        val allDay = runCatching { java.time.LocalTime.parse(settings.allDayTime.value) }.getOrDefault(java.time.LocalTime.of(9, 0))
        scheduler.apply(planReminders(tasks, user, ZoneId.systemDefault(), System.currentTimeMillis(), allDayTime = allDay))
    }
}

/** After a restart, an update or a clock or zone change Android drops our alarms, so they are planned again. */
@AndroidEntryPoint
class SystemEventsReceiver : BroadcastReceiver() {
    @Inject lateinit var engine: ReminderEngine

    override fun onReceive(ctx: Context, intent: Intent) {
        engine.start()
        engine.replan()
    }
}
