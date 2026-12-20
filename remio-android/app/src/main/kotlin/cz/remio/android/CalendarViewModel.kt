package cz.remio.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.remio.android.auth.Auth
import cz.remio.android.auth.SessionManager
import cz.remio.core.calendar.CAL_COLORS
import cz.remio.core.calendar.CalChange
import cz.remio.core.calendar.CalendarT
import cz.remio.core.calendar.EventAlarm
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
) {
    val calMap: Map<String, CalendarT> = calendars.associateBy { it.id }
    /** Where a new event goes: the first visible calendar the user may write to. */
    val defaultCalendar: CalendarT? = calendars.firstOrNull { !it.hidden && it.role.canEdit } ?: calendars.firstOrNull { it.role.canEdit }
    fun canEdit(calendarId: String) = calMap[calendarId]?.role?.canEdit == true
    fun alarmsOf(eventId: String) = alarms.filter { it.eventId == eventId }.sortedBy { it.offsetMin ?: 0 }
}

fun buildCalData(recs: List<Rec>, userId: String): CalData {
    val members = recs.filter { it.entity == Entities.CALENDAR_MEMBER && !it.isDeleted }
    val mine = members.filter { (it.fields["user_id"]?.v as? JsonPrimitive)?.content == userId }.associateBy { it.listId }
    val counts = members.groupingBy { it.listId }.eachCount()
    val cals = recs.filter { it.entity == Entities.CALENDAR && !it.isDeleted }.map { toCalendar(it, mine[it.id], counts[it.id] ?: 1) }
    fun pos(c: CalendarT) = (mine[c.id]?.fields?.get("position")?.v as? JsonPrimitive)?.content ?: c.position
    val sorted = cals.sortedWith(compareBy<CalendarT> { it.role != cz.remio.core.calendar.Role.OWNER }.thenBy { pos(it) }.thenBy { it.id })
    val live = sorted.map { it.id }.toSet()
    return CalData(
        userId, sorted,
        recs.filter { it.entity == Entities.EVENT && it.listId in live },
        recs.filter { it.entity == Entities.EVENT_ALARM && !it.isDeleted && it.listId in live }.map(::toAlarm),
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
class CalendarViewModel @Inject constructor(private val session: SessionManager) : ViewModel() {
    private val loggedIn get() = session.auth.value as? Auth.LoggedIn

    val data: StateFlow<CalData?> = session.auth.map { it as? Auth.LoggedIn }.flatMapLatest { a ->
        if (a == null) flowOf(null) else a.repo.records.map { buildCalData(it, a.userId) }.flowOn(Dispatchers.Default)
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
}
