package cz.remio.android.calendar

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import androidx.core.content.edit
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.android.auth.SessionManager
import cz.remio.android.auth.SettingsStore
import cz.remio.android.buildData
import cz.remio.android.Data
import cz.remio.core.model.CalEvent
import cz.remio.core.model.CalendarMapping
import cz.remio.core.model.CalendarMapping.Diff
import cz.remio.core.model.Task
import cz.remio.core.model.TaskList
import cz.remio.core.sync.Edit
import cz.remio.core.sync.Entities
import cz.remio.core.sync.FractionalIndex
import cz.remio.core.sync.Rec
import cz.remio.core.sync.Uuid7
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonPrimitive
import java.time.ZoneId
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Mirrors tasks with a date into the device calendar, one calendar per list, and takes edits made in the calendar back.
 * Written with the Calendar Provider, so Google Calendar and the calendars of device makers show the same events.
 *
 * Rules:
 *  - Each event carries the task id (`_SYNC_ID`) and the fingerprint of what we last wrote (`SYNC_DATA1`).
 *    A different fingerprint means somebody edited the event in a calendar app.
 *  - If only the event changed, the edit goes into the task. If the task changed too, the task wins (HLC rules decide between devices).
 *  - A new event in a list's calendar becomes a task in that list. A deleted event moves its task to the trash (D-042).
 *  - Completed tasks stay as events with a "Done:" prefix, a calendar has no done state.
 */
@OptIn(FlowPreview::class, ExperimentalCoroutinesApi::class)
@Singleton
class CalendarSync @Inject constructor(
    @ApplicationContext private val ctx: Context, private val session: SessionManager, private val settings: SettingsStore,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutex = Mutex()
    private val nudge = Channel<Unit>(Channel.CONFLATED)
    private val prefs = ctx.getSharedPreferences("calendar", Context.MODE_PRIVATE)
    private var started = false

    /** A message for the UI (an edit remio could not keep). */
    val notice = MutableStateFlow<Int?>(null)

    fun hasPermission() = ctx.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED &&
        ctx.checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED

    private fun syncAdapter(uri: Uri): Uri = uri.buildUpon().appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
        .appendQueryParameter(Calendars.ACCOUNT_NAME, ACCOUNT).appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL).build()

    @Synchronized
    fun start() {
        if (started) return
        started = true
        val handler = Handler(Looper.getMainLooper())
        // an edit in a calendar app arrives here; our own writes come back too and are recognised by their fingerprint
        runCatching { ctx.contentResolver.registerContentObserver(Events.CONTENT_URI, true, object : ContentObserver(handler) { override fun onChange(selfChange: Boolean) { nudge.trySend(Unit) } }) }
        scope.launch {
            session.auth.flatMapLatest { a ->
                if (a !is Auth.LoggedIn) {
                    if (a is Auth.LoggedOut && !a.expired) runCatching { removeAll() } // signed out on purpose: no events of that account stay behind
                    emptyFlow()
                }
                else merge(a.repo.records.map { Unit }, nudge.receiveAsFlow(), settings.calendarEnabled.map { Unit }).debounce(1_500).map { a }
            }.collect { a -> runCatching { reconcile(a) } }
        }
    }

    fun nudge() { nudge.trySend(Unit) }

    /** Turning the mirror off removes our calendars from the device. The tasks are untouched. */
    suspend fun removeAll() = mutex.withLock {
        if (hasPermission()) ctx.contentResolver.delete(syncAdapter(Calendars.CONTENT_URI), null, null)
        prefs.edit { clear() }
    }

    private suspend fun reconcile(a: Auth.LoggedIn) = mutex.withLock {
        if (!settings.calendarEnabled.value || !hasPermission()) return
        val data = buildData(a.repo.records.first(), a.userId, a.name)
        val zone = ZoneId.systemDefault()
        val created = mutableSetOf<String>()
        val calendars = ensureCalendars(data.lists, created)
        val known = prefs.getStringSet(KNOWN, emptySet())!!.toMutableSet()
        val edits = mutableListOf<Edit>()
        var createdTask = false
        val doneLabel = ctx.getString(R.string.cal_done)
        val untitled = ctx.getString(R.string.cal_untitled)

        // read everything first: an event the user moved to another list's calendar must go back, not cost the task
        val byList = data.lists.mapNotNull { l -> calendars[l.id]?.let { l to readEvents(it).toMutableList() } }
        val taskListOf = data.tasks.associate { it.id to it.listId }
        val everSeen = byList.flatMap { (_, evs) -> evs.mapNotNull { it.syncId?.takeIf(String::isNotEmpty) } }.toMutableSet()
        for ((list, evs) in byList) {
            val stray = evs.filter { e -> e.syncId?.let { taskListOf[it] }?.let { it != list.id } == true }
            for (e in stray) {
                val t = data.tasks.first { it.id == e.syncId }
                val home = calendars[t.listId] ?: continue
                ctx.contentResolver.update(syncAdapter(ContentUris.withAppendedId(Events.CONTENT_URI, e.id)), ContentValues().apply { put(Events.CALENDAR_ID, home) }, null, null)
                evs.remove(e)
            }
        }

        for ((list, events) in byList) {
            val calId = calendars[list.id] ?: continue
            val mine = data.tasks.filter { it.listId == list.id && ownedByMe(it, a.userId) }.associateBy { it.id }
            val seen = everSeen
            // a calendar wiped by the system must not delete the tasks it mirrored
            val mirrored = known.filter { it in mine }
            val wiped = list.id in created || (mirrored.size >= 3 && mirrored.none { it in everSeen })

            for (e in events) {
                val id = e.syncId
                if (id.isNullOrEmpty()) { // created in the calendar app: a new task in this list
                    val taskId = Uuid7.generate()
                    val pos = FractionalIndex.between(data.tasks.filter { it.listId == list.id && it.parentId == null }.maxOfOrNull { it.position }, null)
                    // the task is stored before the event is tied to it: a crash in between must not leave an event pointing at nothing
                    a.repo.commit(Edit(Entities.TASK, taskId, list.id, CalendarMapping.newTaskFields(e.event, zone, untitled) + ("position" to JsonPrimitive(pos))))
                    adopt(e.id, taskId)
                    known += taskId
                    createdTask = true
                    continue
                }
                val task = mine[id]
                val expected = task?.let { CalendarMapping.taskToEvent(it, zone, doneLabel, footer(it, data)) }
                if (task == null || expected == null) { delete(e.id); known -= id; continue }
                val expHash = expected.hash()
                val actHash = e.event.hash()
                when {
                    actHash == e.lastWritten -> if (expHash != e.lastWritten) update(e.id, expected) // only the task changed
                    expHash != e.lastWritten -> update(e.id, expected) // both changed: the task wins
                    else -> when (val d = CalendarMapping.diff(task, expected, e.event, zone)) {
                        Diff.UnsupportedRepeat -> { update(e.id, expected); notice.value = R.string.cal_repeat_unsupported }
                        is Diff.Changes -> if (d.fields.isEmpty()) update(e.id, expected) else edits += Edit(Entities.TASK, task.id, task.listId, d.fields)
                    }
                }
            }
            for ((id, task) in mine) {
                if (id in seen) continue
                if (id in known && !wiped) { edits += Edit(Entities.TASK, id, list.id, delete = true); known -= id; continue } // deleted in the calendar app
                val expected = CalendarMapping.taskToEvent(task, zone, doneLabel, footer(task, data)) ?: continue
                if (insert(calId, id, expected)) known += id // only what really got an event can later count as deleted by the user
            }
        }
        prefs.edit { putStringSet(KNOWN, known) }
        if (edits.isNotEmpty()) a.repo.commit(edits)
        if (edits.isNotEmpty() || createdTask) a.repo.sync()
    }

    private fun ownedByMe(t: Task, me: String): Boolean { val owner = t.assigneeId ?: t.createdBy; return owner == null || owner == me } // D-023

    private fun footer(t: Task, d: Data): List<String> = buildList {
        d.lists.find { it.id == t.listId }?.let { add(ctx.getString(R.string.cal_list, it.name)) }
        if (t.priority > 0) add(ctx.getString(R.string.priority) + ": " + ctx.getString(listOf(R.string.none, R.string.priority_low, R.string.priority_medium, R.string.priority_high)[t.priority.coerceIn(0, 3)]))
        if (t.urgent) add(ctx.getString(R.string.urgent))
        if (t.flagged) add(ctx.getString(R.string.flag))
        d.tagsOf[t.id]?.takeIf { it.isNotEmpty() }?.let { add(it.joinToString(" ") { g -> "#" + g.name }) }
        d.tasks.filter { it.parentId == t.id }.sortedBy { it.position }.forEach { add((if (it.completedAt != null) "[x] " else "[ ] ") + it.title) }
    }

    // ---- Calendar Provider ----

    private fun ensureCalendars(lists: List<TaskList>, created: MutableSet<String>): Map<String, Long> {
        val cr = ctx.contentResolver
        val have = mutableMapOf<String, Long>()
        cr.query(Calendars.CONTENT_URI, arrayOf(Calendars._ID, Calendars.NAME), "${Calendars.ACCOUNT_NAME}=? AND ${Calendars.ACCOUNT_TYPE}=?", arrayOf(ACCOUNT, CalendarContract.ACCOUNT_TYPE_LOCAL), null)?.use { c ->
            while (c.moveToNext()) have[c.getString(1) ?: ""] = c.getLong(0)
        }
        val out = mutableMapOf<String, Long>()
        for (l in lists) {
            val color = runCatching { android.graphics.Color.parseColor(l.color) }.getOrDefault(0xFF0A5DC2.toInt())
            val vals = ContentValues().apply { put(Calendars.CALENDAR_DISPLAY_NAME, l.name); put(Calendars.CALENDAR_COLOR, color) }
            val existing = have[l.id]
            if (existing != null) { cr.update(syncAdapter(ContentUris.withAppendedId(Calendars.CONTENT_URI, existing)), vals, null, null); out[l.id] = existing }
            else {
                vals.put(Calendars.ACCOUNT_NAME, ACCOUNT); vals.put(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL); vals.put(Calendars.NAME, l.id)
                vals.put(Calendars.OWNER_ACCOUNT, ACCOUNT); vals.put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_OWNER)
                vals.put(Calendars.VISIBLE, 1); vals.put(Calendars.SYNC_EVENTS, 1); vals.put(Calendars.CALENDAR_TIME_ZONE, ZoneId.systemDefault().id)
                cr.insert(syncAdapter(Calendars.CONTENT_URI), vals)?.let { out[l.id] = ContentUris.parseId(it); created += l.id }
            }
        }
        for ((listId, calId) in have) if (listId !in out) cr.delete(syncAdapter(ContentUris.withAppendedId(Calendars.CONTENT_URI, calId)), null, null) // the list is gone
        return out
    }

    private class Row(val id: Long, val syncId: String?, val lastWritten: String?, val event: CalEvent)

    private fun readEvents(calId: Long): List<Row> {
        val out = mutableListOf<Row>()
        ctx.contentResolver.query(
            Events.CONTENT_URI,
            arrayOf(Events._ID, Events._SYNC_ID, Events.SYNC_DATA1, Events.TITLE, Events.DESCRIPTION, Events.ALL_DAY, Events.DTSTART, Events.DTEND, Events.DURATION, Events.EVENT_TIMEZONE, Events.RRULE),
            "${Events.CALENDAR_ID}=? AND ${Events.ORIGINAL_ID} IS NULL AND ${Events.ORIGINAL_SYNC_ID} IS NULL AND ${Events.STATUS} IS NOT ${Events.STATUS_CANCELED}", arrayOf(calId.toString()), null,
        )?.use { c ->
            while (c.moveToNext()) {
                val allDay = c.getInt(5) == 1
                out += Row(
                    c.getLong(0), c.getString(1), c.getString(2),
                    CalEvent(
                        c.getString(3).orEmpty(), c.getString(4).orEmpty(), allDay, c.getLong(6), if (c.isNull(7)) null else c.getLong(7),
                        c.getString(8), c.getString(9) ?: if (allDay) "UTC" else ZoneId.systemDefault().id, c.getString(10),
                    ),
                )
            }
        }
        return out
    }

    private fun values(e: CalEvent) = ContentValues().apply {
        put(Events.TITLE, e.title); put(Events.DESCRIPTION, e.description); put(Events.ALL_DAY, if (e.allDay) 1 else 0)
        put(Events.DTSTART, e.startMillis); put(Events.EVENT_TIMEZONE, e.timezone); put(Events.RRULE, e.rrule)
        put(Events.DTEND, e.endMillis); put(Events.DURATION, e.duration)
        put(Events.HAS_ALARM, 0) // reminders stay with remio, a second alarm from the calendar would ring twice
        put(Events.AVAILABILITY, Events.AVAILABILITY_FREE)
        put(Events.SYNC_DATA1, e.hash())
    }

    private fun insert(calId: Long, taskId: String, e: CalEvent): Boolean =
        ctx.contentResolver.insert(syncAdapter(Events.CONTENT_URI), values(e).apply { put(Events.CALENDAR_ID, calId); put(Events._SYNC_ID, taskId) }) != null

    private fun update(eventId: Long, e: CalEvent) {
        ctx.contentResolver.update(syncAdapter(ContentUris.withAppendedId(Events.CONTENT_URI, eventId)), values(e), null, null)
    }

    private fun delete(eventId: Long) {
        ctx.contentResolver.delete(syncAdapter(ContentUris.withAppendedId(Events.CONTENT_URI, eventId)), null, null)
    }

    /** Ties an event created in the calendar app to its new task; the empty fingerprint makes the next pass normalise the event. */
    private fun adopt(eventId: Long, taskId: String) {
        ctx.contentResolver.update(syncAdapter(ContentUris.withAppendedId(Events.CONTENT_URI, eventId)), ContentValues().apply { put(Events._SYNC_ID, taskId); put(Events.SYNC_DATA1, "") }, null, null)
    }

    companion object {
        private const val ACCOUNT = "remio"
        private const val KNOWN = "known"
    }
}
