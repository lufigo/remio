package cz.remio.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.remio.android.auth.Auth
import cz.remio.android.auth.SessionManager
import cz.remio.core.calendar.CAL_COLORS
import cz.remio.core.calendar.CalChange
import cz.remio.core.calendar.CalendarT
import cz.remio.core.calendar.EventAlarm
import cz.remio.core.calendar.Invite
import cz.remio.core.calendar.InvitedAt
import cz.remio.core.calendar.Response
import cz.remio.core.calendar.invitedAt
import cz.remio.core.calendar.invitesOf
import kotlinx.serialization.json.contentOrNull
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.Patch
import cz.remio.core.calendar.Scope
import cz.remio.core.calendar.deleteOccurrence
import cz.remio.core.calendar.editOccurrence
import cz.remio.core.calendar.isAllDay
import cz.remio.core.calendar.json
import cz.remio.core.calendar.moveEvent
import cz.remio.core.calendar.patchOf
import cz.remio.core.calendar.shiftWall
import cz.remio.core.calendar.toAlarm
import cz.remio.core.calendar.toCalendar
import cz.remio.core.calendar.wallDiff
import cz.remio.core.calendar.LinkEnd
import cz.remio.core.calendar.convertedLink
import cz.remio.core.calendar.eventFromTask
import cz.remio.core.calendar.linksOf
import cz.remio.core.calendar.taskFromEvent
import cz.remio.core.calendar.taskItems
import cz.remio.core.calendar.toPatch
import cz.remio.core.model.Task
import cz.remio.core.model.TaskList
import cz.remio.core.model.toList
import cz.remio.core.model.toTask
import cz.remio.core.model.toggleDoneEdits
import cz.remio.core.net.CalMemberDto
import cz.remio.core.net.IcsFeed
import cz.remio.core.net.ImportPreview
import cz.remio.core.net.ImportResult
import cz.remio.core.sync.Edit
import cz.remio.core.sync.Entities
import cz.remio.core.sync.Field
import cz.remio.core.sync.FractionalIndex
import cz.remio.core.sync.Rec
import cz.remio.core.sync.Uuid7
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import cz.remio.core.calendar.str
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import javax.inject.Inject

/** What the calendar screens read: calendars in their order, the event and alarm records, who I am. */
data class CalData(
    val userId: String, val calendars: List<CalendarT>, val events: List<Rec>, val alarms: List<EventAlarm>,
    val lists: List<TaskList> = emptyList(), val tasks: List<Task> = emptyList(), val links: List<Rec> = emptyList(),
    /** Lists whose tasks the calendar leaves out (D-094), kept on this device only. */
    val tasksOff: Set<String> = emptySet(),
    /** My invitations to other people's events, by event id (D-091). */
    val invites: Map<String, Invite> = emptyMap(),
    /** Guests invited by e-mail, by event id (D-107). */
    val guests: Map<String, List<cz.remio.core.calendar.Guest>> = emptyMap(),
) {
    val calMap: Map<String, CalendarT> = calendars.associateBy { it.id }
    /** Where a new event goes: the first visible calendar the user may write to (never a subscription or holidays). */
    val defaultCalendar: CalendarT? = calendars.firstOrNull { !it.hidden && it.canEdit } ?: calendars.firstOrNull { it.canEdit }
    fun canEdit(calendarId: String) = calMap[calendarId]?.canEdit == true
    /** An occurrence: as a member by the calendar, as an invited guest only when the organizer lets attendees edit. */
    fun canEditOcc(o: Occ): Boolean = when {
        o.ev.busy -> false
        o.master.calendarId in calMap -> canEdit(o.master.calendarId)
        else -> o.invite != null && o.master.attendeesEdit
    }
    /** Where invited events show; [invitedAll] also has the declined ones, which only open in the detail. */
    val invited: Map<String, InvitedAt> = invitedAt(invites, calMap, defaultCalendar ?: calendars.firstOrNull(), all = false)
    val invitedAll: Map<String, InvitedAt> = invitedAt(invites, calMap, defaultCalendar ?: calendars.firstOrNull(), all = true)
    /** Invitations still waiting for an answer, nearest first. */
    val pendingInvites: List<Pair<Invite, Rec>> = invites.values.filter { it.response == Response.NEEDS_ACTION }
        .mapNotNull { i -> events.find { it.id == i.eventId && !it.isDeleted }?.let { i to it } }
        .sortedBy { (it.second.fields["start"]?.v as? JsonPrimitive)?.content ?: "" }
    fun alarmsOf(eventId: String) = alarms.filter { it.eventId == eventId }.sortedBy { it.offsetMin ?: 0 }
    /** Where a new task from an event goes: the first list. */
    val defaultList: TaskList? get() = lists.firstOrNull()
    fun taskLayer(from: java.time.LocalDate, toExclusive: java.time.LocalDate) = taskItems(tasks, lists, tasksOff, from.toString(), toExclusive.toString())
    /** Live records joined to this one; a link to a record the user cannot see stays hidden. */
    fun linked(type: String, id: String): List<LinkEnd> = linksOf(links, type, id).filter { l ->
        when (l.type) {
            "task" -> tasks.any { it.id == l.id }
            "event" -> events.any { it.id == l.id && !it.isDeleted }
            else -> false
        }
    }
}

fun buildCalData(recs: List<Rec>, userId: String): CalData {
    val members = recs.filter { it.entity == Entities.CALENDAR_MEMBER && !it.isDeleted }
    val mine = members.filter { (it.fields["user_id"]?.v as? JsonPrimitive)?.content == userId }.associateBy { it.listId }
    val counts = members.groupingBy { it.listId }.eachCount()
    val cals = recs.filter { it.entity == Entities.CALENDAR && !it.isDeleted }.map { toCalendar(it, mine[it.id], counts[it.id] ?: 1) }
    fun pos(c: CalendarT) = (mine[c.id]?.fields?.get("position")?.v as? JsonPrimitive)?.content ?: c.position
    val sorted = cals.sortedWith(compareBy<CalendarT> { it.role != cz.remio.core.calendar.Role.OWNER }.thenBy { pos(it) }.thenBy { it.id })
    val live = sorted.map { it.id }.toSet()
    // invited events live in the organizer's calendar, which is not mine: they come with my attendee row (D-091)
    val invites = invitesOf(recs, userId)
    fun invitedEvent(r: Rec) = ((r.fields["series_id"]?.v as? JsonPrimitive)?.contentOrNull ?: r.id) in invites
    val lists = recs.filter { it.entity == Entities.LIST && !it.isDeleted }.map { it.toList() }.sortedWith(compareBy({ it.position }, { it.id }))
    val liveLists = lists.map { it.id }.toSet()
    return CalData(
        userId, sorted,
        recs.filter { it.entity == Entities.EVENT && (it.listId in live || invitedEvent(it)) },
        recs.filter { it.entity == Entities.EVENT_ALARM && !it.isDeleted }.map(::toAlarm).filter { it.calendarId in live || it.eventId in invites },
        lists, recs.filter { it.entity == Entities.TASK && !it.isDeleted && it.listId in liveLists }.map { it.toTask() },
        recs.filter { it.entity == Entities.LINK && !it.isDeleted },
        invites = invites,
        guests = cz.remio.core.calendar.guestsOf(recs.filter { it.listId in live || invitedEvent(it) || ((it.fields["event_id"]?.v as? JsonPrimitive)?.contentOrNull in invites) }),
    )
}

enum class CalTab { AGENDA, DAY, MONTH }

/** A change of a series waiting for the scope question (D-103: "Just this one" by default). */
data class SeriesAsk(
    val occ: Occ, val delete: Boolean, val patch: Patch,
    val then: (List<CalChange>) -> Unit = {}, val notify: (() -> Unit) -> Unit = {},
)

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarViewModel @Inject constructor(
    private val session: SessionManager, @dagger.hilt.android.qualifiers.ApplicationContext ctx: android.content.Context,
) : ViewModel() {
    private val loggedIn get() = session.auth.value as? Auth.LoggedIn
    private val app = ctx.applicationContext
    private val prefs = ctx.getSharedPreferences("calendar", android.content.Context.MODE_PRIVATE)
    /** Lists switched off in the calendar's task layer; on this device only, nothing goes to the server (D-094). */
    val tasksOff = MutableStateFlow(prefs.getStringSet("tasksOff", emptySet())!!.toSet())
    fun setTaskLayer(listId: String, on: Boolean) {
        val next = if (on) tasksOff.value - listId else tasksOff.value + listId
        tasksOff.value = next
        prefs.edit().putStringSet("tasksOff", next).apply()
    }

    val data: StateFlow<CalData?> = session.auth.map { it as? Auth.LoggedIn }.flatMapLatest { a ->
        if (a == null) flowOf(null) else kotlinx.coroutines.flow.combine(a.repo.records.map { buildCalData(it, a.userId) }, tasksOff) { d, off -> d.copy(tasksOff = off) }.flowOn(Dispatchers.Default)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)


    val tab = MutableStateFlow(CalTab.AGENDA)
    /** The day the views look at; Today resets it. */
    val day = MutableStateFlow(LocalDate.now().toString())
    val ask = MutableStateFlow<SeriesAsk?>(null)

    private fun send(edits: List<Edit>) {
        val a = loggedIn ?: return
        if (edits.isEmpty()) return
        viewModelScope.launch { a.repo.commit(edits); a.repo.sync() }
    }
    private fun CalChange.edit() = Edit(entity, id, calendarId, fields, delete = deleted)
    fun apply(changes: List<CalChange>) = send(changes.map { it.edit() })

    // ---- calendars ----
    fun createCalendar(name: String, color: String): String {
        val d = data.value
        val last = d?.calendars?.lastOrNull { it.role == cz.remio.core.calendar.Role.OWNER }?.position
        val id = Uuid7.generate()
        send(listOf(Edit(Entities.CALENDAR, id, id, patchOf("name" to name.trim(), "color" to color, "position" to FractionalIndex.between(last, null)))))
        return id
    }
    fun updateCalendar(c: CalendarT, name: String, color: String) = send(listOf(Edit(Entities.CALENDAR, c.id, c.id, patchOf("name" to name.trim(), "color" to color))))
    /** Personal settings live on the member's own row (D-091, D-092). */
    fun setHidden(c: CalendarT, hidden: Boolean) { c.memberId?.let { send(listOf(Edit(Entities.CALENDAR_MEMBER, it, c.id, patchOf("hidden" to hidden)))) } }
    fun deleteCalendar(c: CalendarT) = send(listOf(Edit(Entities.CALENDAR, c.id, c.id, delete = true)))
    fun restoreCalendar(c: CalendarT) = send(listOf(Edit(Entities.CALENDAR, c.id, c.id, restore = true)))
    fun nextColor(): String = CAL_COLORS[(data.value?.calendars?.size ?: 0) % CAL_COLORS.size]

    // ---- events ----
    /** A new event with the alarms given (by default the member's defaults for its calendar, D-092); returns its id. */
    fun createEvent(calendarId: String, fields: Patch, alarms: List<Int>? = null): String {
        val id = Uuid7.generate()
        val allDay = (fields["start"] as? JsonPrimitive)?.content?.let(::isAllDay) == true
        val cal = data.value?.calMap?.get(calendarId)
        val offsets = alarms ?: cal?.let { if (allDay) it.defaultAlarms.allDay else it.defaultAlarms.timed }.orEmpty()
        send(listOf(Edit(Entities.EVENT, id, calendarId, fields)) +
            offsets.map { Edit(Entities.EVENT_ALARM, Uuid7.generate(), calendarId, patchOf("event_id" to id, "offset_min" to it, "urgent" to false)) })
        return id
    }

    /**
     * Edits an occurrence; a series asks first which occurrences the change is for. [then] gets the changes, so the
     * screen can follow a split series or a moved recurrence.
     */
    fun editOcc(o: Occ, patch: Patch, scope: Scope? = null, then: (List<CalChange>) -> Unit = {}) {
        if (patch.isEmpty()) return
        if (o.recurring && scope == null) { ask.value = SeriesAsk(o, false, patch, then); return }
        val recs = data.value?.events ?: return
        val changes = editOccurrence(recs, o, scope ?: Scope.THIS, patch) { Uuid7.generate() }
        apply(changes)
        then(changes)
    }

    /** Where the edited occurrence is now: a split moves it to the new series, a moved series moves its recurrence id. */
    fun followEdit(o: Occ, patch: Patch, changes: List<CalChange>, scope: Scope?): Pair<String, String?> {
        val split = changes.find { (it.fields["split_from"] as? JsonPrimitive)?.content == o.master.id }
        val start = (patch["start"] as? JsonPrimitive)?.content
        val d = start?.let { wallDiff(o.start, it) } ?: 0L
        return when {
            split != null -> split.id to (split.fields["start"] as? JsonPrimitive)?.content
            o.recurring && scope == Scope.ALL && d != 0L && o.recurrenceId != null -> o.master.id to shiftWall(o.recurrenceId!!, d)
            else -> o.master.id to o.recurrenceId
        }
    }

    /** Deletes to the trash (D-042) and hands the Undo to [notify]; a series asks for the scope first. */
    fun deleteOcc(o: Occ, scope: Scope? = null, notify: (() -> Unit) -> Unit = {}) {
        if (o.recurring && scope == null) { ask.value = SeriesAsk(o, true, emptyMap(), notify = notify); return }
        val recs = data.value?.events ?: return
        val changes = deleteOccurrence(recs, o, scope ?: Scope.THIS)
        val before = changes.associate { c -> c.id to recs.find { it.id == c.id } }
        apply(changes)
        notify {
            val undo = mutableListOf<Edit>()
            for (c in changes) {
                val old = before[c.id] ?: continue
                undo += if (c.deleted) Edit(Entities.EVENT, c.id, c.calendarId, restore = true)
                else Edit(Entities.EVENT, c.id, c.calendarId, c.fields.keys.associateWith { k -> old.fields[k]?.v ?: json(null) })
            }
            send(undo)
        }
    }

    /** The answer of the series question. */
    fun answer(scope: Scope?) {
        val a = ask.value ?: return
        ask.value = null
        if (scope == null) return
        if (a.delete) deleteOcc(a.occ, scope, a.notify) else editOcc(a.occ, a.patch, scope, a.then)
    }

    fun setAlarm(eventId: String, calendarId: String, alarmId: String?, offset: Int?, urgent: Boolean, remove: Boolean = false) {
        val id = alarmId ?: Uuid7.generate()
        send(listOf(
            if (remove) Edit(Entities.EVENT_ALARM, id, calendarId, delete = true)
            else Edit(Entities.EVENT_ALARM, id, calendarId, if (alarmId == null) patchOf("event_id" to eventId, "offset_min" to offset, "urgent" to urgent) else patchOf("offset_min" to offset, "urgent" to urgent)),
        ))
    }

    /**
     * Moves the event to another calendar (copy and trash, the server keeps records in their calendar); returns the
     * new id of the master. [pending] are edits just made and not yet in [data], so the copy carries them.
     */
    fun move(o: Occ, calendarId: String, pending: List<CalChange> = emptyList()): String? {
        val now = data.value ?: return null
        val alarms = now.alarms.map { a ->
            Rec(Entities.EVENT_ALARM, a.id, a.calendarId, fields = mapOf(
                "event_id" to Field(json(a.eventId), ""), "offset_min" to Field(json(a.offsetMin), ""),
                "at" to Field(json(a.at), ""), "urgent" to Field(json(a.urgent), ""),
            ))
        }
        val byId = (now.events + alarms).associateBy { it.id }.toMutableMap()
        for (c in pending) {
            val r = byId[c.id] ?: Rec(c.entity, c.id, c.calendarId)
            byId[c.id] = if (c.deleted) r.copy(deleted = "x") else r.copy(fields = r.fields + c.fields.mapValues { Field(it.value, "") })
        }
        val (changes, nid) = moveEvent(byId.values.toList(), o.master.id, calendarId) { Uuid7.generate() } ?: return null
        apply(changes)
        return nid
    }

    /** Moves an occurrence by whole minutes, keeping its length and zone (dragging in the day view, D-102). */
    fun moveBy(o: Occ, minutes: Long) {
        if (minutes == 0L) return
        val patch = mutableMapOf<String, Any?>("start" to shiftWall(o.start, minutes), "end" to shiftWall(o.end, minutes))
        if (!o.allDay) { patch["start_tz"] = o.startTz; patch["end_tz"] = o.endTz }
        editOcc(o, patch.toPatch())
    }

    // ---- tasks in the calendar (D-094) ----
    fun toggleTask(t: Task) {
        val d = data.value ?: return
        send(toggleDoneEdits(t, d.userId, java.time.LocalDate.now().toString()))
    }

    /** A task becomes an event too (D-095): the task stays, the event is linked to it. Returns the event's destination, or null without a writable calendar. */
    fun convertTaskToEvent(t: Task): String? {
        val d = data.value ?: return null
        val cal = d.defaultCalendar?.takeIf { it.canEdit } ?: return null
        val id = Uuid7.generate()
        val fields = eventFromTask(t, java.time.LocalDate.now().toString())
        val allDay = (fields["start"] as String).length == 10
        val offsets = if (allDay) cal.defaultAlarms.allDay else cal.defaultAlarms.timed
        val lid = Uuid7.generate()
        send(listOf(Edit(Entities.EVENT, id, cal.id, fields.toPatch())) +
            offsets.map { Edit(Entities.EVENT_ALARM, Uuid7.generate(), cal.id, patchOf("event_id" to id, "offset_min" to it, "urgent" to false)) } +
            Edit(Entities.LINK, lid, lid, convertedLink("task" to t.id, "event" to id).toPatch()))
        return "event:$id@"
    }

    /** An occurrence becomes a task too, in [list]; the event stays and the two are linked. Returns the Undo. */
    fun convertEventToTask(o: Occ, list: TaskList): () -> Unit {
        val d = data.value
        val id = Uuid7.generate(); val lid = Uuid7.generate()
        val last = d?.tasks?.filter { it.listId == list.id && it.parentId == null }?.maxOfOrNull { it.position }
        send(listOf(
            Edit(Entities.TASK, id, list.id, (taskFromEvent(o) + ("position" to FractionalIndex.between(last, null))).toPatch()),
            Edit(Entities.LINK, lid, lid, convertedLink("event" to o.master.id, "task" to id).toPatch()),
        ))
        return { send(listOf(Edit(Entities.LINK, lid, lid, delete = true), Edit(Entities.TASK, id, list.id, delete = true))) }
    }

    // ---- personal settings of a calendar (D-091, D-092) ----
    fun setNotify(c: CalendarT, on: Boolean) { c.memberId?.let { send(listOf(Edit(Entities.CALENDAR_MEMBER, it, c.id, patchOf("notify_changes" to on)))) } }
    fun setDefaultAlarm(c: CalendarT, allDay: Boolean, offset: Int?) {
        val m = c.memberId ?: return
        val timed = if (allDay) c.defaultAlarms.timed else listOfNotNull(offset)
        val day = if (allDay) listOfNotNull(offset) else c.defaultAlarms.allDay
        val obj = kotlinx.serialization.json.buildJsonObject {
            put("timed", kotlinx.serialization.json.JsonArray(timed.map { JsonPrimitive(it) }))
            put("all_day", kotlinx.serialization.json.JsonArray(day.map { JsonPrimitive(it) }))
        }
        send(listOf(Edit(Entities.CALENDAR_MEMBER, m, c.id, mapOf("default_alarms" to obj))))
    }

    // ---- sharing, the ICS link and import: REST, the result comes back through sync (D-091, D-093) ----
    private suspend fun <T> call(block: suspend (cz.remio.core.net.RemioApi) -> T): T? {
        val a = loggedIn ?: return null
        return runCatching { block(a.api) }.onFailure {
            if (it is kotlinx.coroutines.CancellationException) throw it
            val msg = when (cz.remio.core.net.apiErrorCode(it)) {
                "ics_export_disabled" -> R.string.cal_ics_disabled
                "rate" -> R.string.err_generic
                else -> if (it is java.io.IOException) R.string.cal_offline_action else R.string.err_generic
            }
            android.widget.Toast.makeText(app, msg, android.widget.Toast.LENGTH_SHORT).show()
        }.getOrNull()
    }
    private fun syncNow() { loggedIn?.let { a -> viewModelScope.launch { a.repo.sync() } } }

    suspend fun members(c: CalendarT): List<CalMemberDto>? = call { it.calMembers(c.id) }
    suspend fun searchUsers(q: String): List<cz.remio.core.net.UserRef> = loggedIn?.let { a -> runCatching { a.api.searchUsers(q) }.getOrNull() }.orEmpty()
    suspend fun invite(c: CalendarT, userId: String, role: String): Boolean = call { it.addCalMember(c.id, cz.remio.core.net.AddCalMember(userId, role)) }?.also { syncNow() } != null
    suspend fun setRole(c: CalendarT, userId: String, role: String): Boolean = call { it.setCalRole(c.id, userId, cz.remio.core.net.CalRoleBody(role)) } != null
    /** Removes a member, or leaves the calendar when it is the user. */
    suspend fun removeMember(c: CalendarT, userId: String): Boolean = call { it.removeCalMember(c.id, userId) }?.also { syncNow() } != null
    suspend fun icsFeed(c: CalendarT): IcsFeed? = call { it.icsFeed(c.id) }
    suspend fun issueIcs(c: CalendarT, detail: String): IcsFeed? = call { it.issueIcs(c.id, cz.remio.core.net.IcsDetail(detail)) }
    suspend fun patchIcs(c: CalendarT, detail: String): IcsFeed? = call { it.patchIcs(c.id, cz.remio.core.net.IcsDetail(detail)) }
    suspend fun deleteIcs(c: CalendarT): Boolean = call { it.deleteIcs(c.id) } != null

    // ---- invitations (D-091) ----
    fun respond(inv: Invite, response: Response? = null, displayCalendarId: String? = null, clearDisplay: Boolean = false) {
        val f = mutableMapOf<String, Any?>()
        response?.let { f["response"] = it.wire }
        if (displayCalendarId != null || clearDisplay) f["display_calendar_id"] = displayCalendarId
        send(listOf(Edit(Entities.EVENT_ATTENDEE, inv.id, inv.calendarId, f.toPatch())))
    }
    /** Invites a user to an event (its series), or invites again after a removal. */
    fun inviteToEvent(o: Occ, userId: String) {
        val a = loggedIn ?: return
        viewModelScope.launch {
            val all = a.repo.records.first().filter { it.entity == Entities.EVENT_ATTENDEE }
            val old = all.find { it.str("event_id") == o.master.id && it.str("user_id") == userId }
            when {
                old == null -> send(listOf(Edit(Entities.EVENT_ATTENDEE, Uuid7.generate(), o.master.calendarId, patchOf("event_id" to o.master.id, "user_id" to userId))))
                old.isDeleted -> send(listOf(Edit(Entities.EVENT_ATTENDEE, old.id, old.listId, restore = true)))
            }
        }
    }
    fun uninvite(o: Occ, userId: String) {
        val a = loggedIn ?: return
        viewModelScope.launch {
            val r = a.repo.records.first().find { it.entity == Entities.EVENT_ATTENDEE && !it.isDeleted && it.str("event_id") == o.master.id && it.str("user_id") == userId }
            if (r != null) send(listOf(Edit(Entities.EVENT_ATTENDEE, r.id, r.listId, delete = true)))
        }
    }
    // ---- guests by e-mail (D-107) ----
    suspend fun invitations(): cz.remio.core.net.Invitations? = loggedIn?.let { a -> runCatching { a.api.invitations() }.getOrNull() }
    /** Invites an address to the event's series; the server mails the invitation after a quiet minute. */
    fun inviteByEmail(o: Occ, email: String) {
        val a = loggedIn ?: return
        val e = email.trim().lowercase()
        viewModelScope.launch {
            val old = a.repo.records.first().find { it.entity == Entities.EVENT_GUEST && it.str("event_id") == o.master.id && it.str("email") == e }
            val edit = when {
                old == null -> Edit(Entities.EVENT_GUEST, Uuid7.generate(), o.master.calendarId, patchOf("event_id" to o.master.id, "email" to e))
                old.isDeleted -> Edit(Entities.EVENT_GUEST, old.id, old.listId, restore = true)
                else -> return@launch
            }
            a.repo.commit(listOf(edit)); a.repo.sync()
            // the server refuses with a reason worth telling: invitations off, the daily limit, too many guests
            val code = (a.repo.state.value as? cz.remio.core.sync.SyncState.Failed)?.code
            val msg = when (code) {
                "imip_disabled" -> R.string.cal_guests_off
                "mail_limit" -> R.string.cal_mail_limit
                "too_many_guests" -> R.string.cal_too_many_guests
                "already_invited" -> R.string.cal_already_invited
                else -> null
            }
            if (msg != null) android.widget.Toast.makeText(app, msg, android.widget.Toast.LENGTH_LONG).show()
        }
    }
    fun removeGuest(g: cz.remio.core.calendar.Guest) = send(listOf(Edit(Entities.EVENT_GUEST, g.id, g.calendarId, delete = true)))
    suspend fun attendees(o: Occ): cz.remio.core.net.Attendees? = loggedIn?.let { a -> runCatching { a.api.attendees(o.master.calendarId, o.master.id) }.getOrNull() }
    fun setAttendeesEdit(o: Occ, on: Boolean) = send(listOf(Edit(Entities.EVENT, o.master.id, o.master.calendarId, patchOf("attendees_can_edit" to on))))
    /** A copy of one occurrence in a calendar of mine (from a subscription, holidays or a calendar I only read); returns its id. */
    fun copyOcc(o: Occ, calendarId: String): String {
        val e = o.ev
        return createEvent(calendarId, patchOf(
            "uid" to "${java.util.UUID.randomUUID()}@remio", "title" to e.title, "location" to e.location, "notes" to e.notes, "url" to e.url,
            "conference_url" to e.conferenceUrl, "start" to o.start, "start_tz" to o.startTz, "end" to o.end, "end_tz" to o.endTz,
            "rdates" to emptyList<String>(), "exdates" to emptyList<String>(), "status" to if (e.status == "cancelled") "confirmed" else e.status,
            "transparency" to e.transparency, "private" to false,
        ))
    }

    /** Undo of a copy: the copy goes to the trash. */
    fun trashCopy(id: String, calendarId: String) = send(listOf(Edit(Entities.EVENT, id, calendarId, delete = true)))

    // ---- calendars from outside: subscriptions, holidays, CalDAV (D-093, D-104) ----
    /** A call whose error code goes back to the screen instead of a toast ("offline" without a network). */
    sealed interface Result<out T> { data class Ok<T>(val v: T) : Result<T>; data class Err(val code: String) : Result<Nothing> }
    private suspend fun <T> attempt(block: suspend (cz.remio.core.net.RemioApi) -> T): Result<T> {
        val a = loggedIn ?: return Result.Err("auth")
        return try { Result.Ok(block(a.api)) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
            Result.Err(cz.remio.core.net.apiErrorCode(e) ?: "offline")
        }
    }
    private suspend fun synced() { loggedIn?.repo?.sync() }
    suspend fun subscribe(url: String, name: String?) = attempt { it.subscribe(cz.remio.core.net.SubscribeBody(url, name)) }.also { if (it is Result.Ok) synced() }
    suspend fun holidayRegions() = attempt { it.holidayRegions() }
    suspend fun addHolidays(region: String) = attempt { it.addHolidays(cz.remio.core.net.RegionBody(region)) }.also { if (it is Result.Ok) synced() }
    /** App passwords for calendar apps (CalDAV server, D-105): the new password lives only in the dialog that shows it. */
    suspend fun appPasswords() = attempt { it.appPasswords() }
    suspend fun createAppPassword(name: String) = attempt { it.createAppPassword(cz.remio.core.net.AppPasswordName(name)) }
    suspend fun revokeAppPassword(id: String) = attempt { it.revokeAppPassword(id) }
    suspend fun caldavAccounts() = attempt { it.caldavAccounts() }
    /** The password goes only into this request, it is not kept (D-100). */
    suspend fun caldavSignIn(url: String, user: String, password: String) = attempt { it.caldavSignIn(cz.remio.core.net.CalDavSignIn(url, user, password)) }
    suspend fun caldavRemote(accountId: String) = attempt { it.caldavRemote(accountId) }
    /** Connects the chosen calendars one by one; the first error, or the id of the last calendar connected. */
    suspend fun caldavConnect(accountId: String, remote: List<cz.remio.core.net.CalDavRemote>): Result<String> {
        var last: String? = null; var first: String? = null
        for (r in remote) when (val x = attempt { it.caldavConnect(accountId, cz.remio.core.net.CalDavConnect(r.url, r.name.ifBlank { null }, r.color)) }) {
            is Result.Ok -> last = x.v.calendarId
            is Result.Err -> if (first == null) first = x.code
        }
        if (last != null) synced()
        return first?.let { Result.Err(it) } ?: Result.Ok(last ?: "")
    }
    suspend fun caldavPassword(accountId: String, password: String) = attempt { it.caldavPassword(accountId, cz.remio.core.net.CalDavPassword(password)) }.also { if (it is Result.Ok) synced() }
    suspend fun caldavDisconnect(accountId: String) = attempt { it.caldavDisconnect(accountId) }.also { if (it is Result.Ok) synced() }
    suspend fun caldavState(c: CalendarT) = attempt { it.caldavState(c.id) }
    suspend fun caldavSync(c: CalendarT) = attempt { it.caldavSync(c.id) }.also { if (it is Result.Ok) synced() }
    suspend fun subscription(c: CalendarT) = attempt { it.subscription(c.id) }
    suspend fun setSubscription(c: CalendarT, min: Int) = attempt { it.setSubscription(c.id, cz.remio.core.net.RefreshBody(min)) }
    suspend fun refreshSubscription(c: CalendarT) = attempt { it.refreshSubscription(c.id) }.also { if (it is Result.Ok) synced() }

    // ---- free time and booking pages (D-108) ----
    /** Requests waiting for my approval, for the badge in the calendars panel. */
    val bookingPending = MutableStateFlow(0)
    private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    /** Ids from the server go into paths only as UUIDs. */
    private suspend fun <T> withId(id: String, block: suspend (cz.remio.core.net.RemioApi) -> T): Result<T> =
        if (uuid.matches(id)) attempt(block) else Result.Err("not_found")
    /** A booking link the server gave without its address (no public URL set) gets the server's. */
    fun bookingLink(url: String): String = if (url.startsWith("https://")) url else (loggedIn?.serverUrl ?: "") + url
    val myName: String get() = loggedIn?.name.orEmpty()
    suspend fun bookingInfo() = attempt { it.bookingInfo() }
    suspend fun availability() = attempt { it.availability() }
    suspend fun saveAvailability(b: cz.remio.core.net.AvailabilityBody) = attempt { it.setAvailability(b) }
    suspend fun bookingTypes() = attempt { it.bookingTypes() }
    suspend fun saveBookingType(id: String?, b: cz.remio.core.net.BookingTypeBody) =
        if (id == null) attempt { it.createBookingType(b) } else withId(id) { it.patchBookingType(id, b.copy(timezone = null)) }
    suspend fun deleteBookingType(id: String) = withId(id) { it.deleteBookingType(id) }
    suspend fun newBookingCode(id: String) = withId(id) { it.newBookingCode(id) }
    suspend fun answerHost(id: String, accept: Boolean, calendarId: String?) = withId(id) { it.answerHost(id, cz.remio.core.net.HostAnswer(accept, calendarId)) }
    suspend fun bookings(scope: String) = attempt { it.bookings(scope) }.also { if (scope == "pending" && it is Result.Ok) bookingPending.value = it.v.size }
    /** approve, decline, propose or cancel; the event it touches comes with the next sync. */
    suspend fun decideBooking(id: String, action: String) = withId(id) { it.decideBooking(id, action) }.also { if (it is Result.Ok) synced() }
    suspend fun freeBusy(userIds: List<String>, from: String, to: String, exclude: String?) =
        attempt { it.freeBusy(cz.remio.core.net.FreeBusyBody(userIds, from, to, exclude?.takeIf { e -> uuid.matches(e) })) }
    /** The pending count only, quietly: the panel shows it when there is something. */
    fun refreshBookingPending() { viewModelScope.launch { bookings("pending") } }

    /** A picked .ics file waiting for its preview and the calendar to import into. */
    data class Pending(val name: String, val ics: String)
    val importing = MutableStateFlow<Pending?>(null)
    suspend fun importPreview(calendarId: String, ics: String): ImportPreview? = call { it.importPreview(calendarId, cz.remio.core.net.IcsBody(ics)) }
    suspend fun importIcs(calendarId: String, ics: String): ImportResult? = call { it.importIcs(calendarId, cz.remio.core.net.IcsBody(ics)) }?.also { loggedIn?.repo?.sync() }
    /** What the import created goes to the trash, the events it only updated keep the new values (D-093). */
    fun undoImport(calendarId: String, importId: String) { viewModelScope.launch { if (call { it.undoImport(calendarId, importId) } != null) loggedIn?.repo?.sync() } }
}
