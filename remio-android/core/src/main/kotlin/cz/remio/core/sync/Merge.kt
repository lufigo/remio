package cz.remio.core.sync

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

object Entities {
    const val LIST = "list"
    const val LIST_MEMBER = "list_member"
    const val TAG = "tag"
    const val TASK = "task"
    const val TASK_TAG = "task_tag"
    const val COMPLETION = "completion"
    const val ATTACHMENT = "attachment"
    const val CALENDAR = "calendar"
    const val CALENDAR_MEMBER = "calendar_member"
    const val EVENT = "event"
    const val EVENT_ALARM = "event_alarm"
    /** My invitation to an event (D-091): kept in the organizer's calendar. */
    const val EVENT_ATTENDEE = "event_attendee"
    /** A guest outside remio, invited by e-mail (D-107); the server mails them, they answer on a remio page. */
    const val EVENT_GUEST = "event_guest"
    const val LINK = "link"

    /** Entities whose container is a calendar: they travel with `calendar_id`, locally kept as `listId` like the rest (D-098). */
    val CALENDAR_ENTITIES = setOf(CALENDAR, CALENDAR_MEMBER, EVENT, EVENT_ALARM, EVENT_ATTENDEE, EVENT_GUEST)
}

@Serializable
data class Field(val v: JsonElement, val hlc: String)

/**
 * A synced record as the server sends it: every field has its own HLC (D-005). Calendar entities come with
 * `calendar_id` instead of `list_id` ([normalized] moves it over), `busy` marks an event seen only as busy time (D-091).
 */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class Rec(
    val entity: String,
    val id: String,
    @SerialName("list_id") val listId: String = "",
    val seq: Long = 0,
    val fields: Map<String, Field> = emptyMap(),
    val deleted: String? = null,
    val restored: String? = null,
    @SerialName("calendar_id") @EncodeDefault(EncodeDefault.Mode.NEVER) val calendarId: String? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val busy: Boolean = false,
) {
    /** D-042: in the trash while the delete is newer than the last restore. */
    val isDeleted get() = deleted != null && (restored == null || Hlc.compare(deleted, restored) > 0)

    /** The container as `listId` whatever its kind; a link has none and stands in with its own id. */
    fun normalized() = if (listId.isNotEmpty() && calendarId == null) this else copy(listId = listId.ifEmpty { calendarId ?: id }, calendarId = null)
}

private fun newer(a: String?, b: String?): String? = when {
    a == null -> b
    b == null -> a
    else -> if (Hlc.compare(a, b) > 0) a else b
}

/** Per-field last-write-wins, delete and restore as two newest-wins registers: the same rule as the server, so a stale pull never undoes a newer local change. */
fun mergeRec(existing: Rec?, incoming: Rec): Rec {
    if (existing == null) return incoming
    // a role lowered to Busy (or an event made private): what the member could read before must not stay on the device
    val dropped = incoming.busy && !existing.busy && incoming.seq >= existing.seq
    val fields = if (dropped) mutableMapOf() else existing.fields.toMutableMap()
    for ((n, f) in incoming.fields) {
        val cur = fields[n]
        if (cur == null || Hlc.compare(f.hlc, cur.hlc) > 0) fields[n] = f
    }
    return existing.copy(
        fields = fields, deleted = newer(existing.deleted, incoming.deleted),
        restored = newer(existing.restored, incoming.restored), seq = maxOf(existing.seq, incoming.seq),
        // the server decides, its newest page wins; a local edit (seq 0) keeps what it knew
        busy = if (incoming.seq > 0 && incoming.seq >= existing.seq) incoming.busy else existing.busy,
    )
}

/**
 * A local change waiting for push (outbox), idempotent through `changeId` (D-029). Calendar entities also carry
 * `calendar_id`, which the server reads as their container; a link's container is its own id (D-101).
 */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class Change(
    @SerialName("change_id") val changeId: String,
    val entity: String,
    val id: String,
    @SerialName("list_id") val listId: String,
    val fields: Map<String, Field> = emptyMap(),
    val deleted: String? = null,
    val restored: String? = null,
    @SerialName("calendar_id") @EncodeDefault(EncodeDefault.Mode.NEVER) val calendarId: String? = null,
) {
    fun asRec() = Rec(entity, id, listId, 0, fields, deleted, restored)
}
