package cz.remio.core.sync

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
}

@Serializable
data class Field(val v: JsonElement, val hlc: String)

/** A synced record as the server sends it: every field has its own HLC (D-005). */
@Serializable
data class Rec(
    val entity: String,
    val id: String,
    @SerialName("list_id") val listId: String,
    val seq: Long = 0,
    val fields: Map<String, Field> = emptyMap(),
    val deleted: String? = null,
    val restored: String? = null,
) {
    /** D-042: in the trash while the delete is newer than the last restore. */
    val isDeleted get() = deleted != null && (restored == null || Hlc.compare(deleted, restored) > 0)
}

private fun newer(a: String?, b: String?): String? = when {
    a == null -> b
    b == null -> a
    else -> if (Hlc.compare(a, b) > 0) a else b
}

/** Per-field last-write-wins, delete and restore as two newest-wins registers: the same rule as the server, so a stale pull never undoes a newer local change. */
fun mergeRec(existing: Rec?, incoming: Rec): Rec {
    if (existing == null) return incoming
    val fields = existing.fields.toMutableMap()
    for ((n, f) in incoming.fields) {
        val cur = fields[n]
        if (cur == null || Hlc.compare(f.hlc, cur.hlc) > 0) fields[n] = f
    }
    return existing.copy(
        fields = fields, deleted = newer(existing.deleted, incoming.deleted),
        restored = newer(existing.restored, incoming.restored), seq = maxOf(existing.seq, incoming.seq),
    )
}

/** A local change waiting for push (outbox), idempotent through `changeId` (D-029). */
@Serializable
data class Change(
    @SerialName("change_id") val changeId: String,
    val entity: String,
    val id: String,
    @SerialName("list_id") val listId: String,
    val fields: Map<String, Field> = emptyMap(),
    val deleted: String? = null,
    val restored: String? = null,
) {
    fun asRec() = Rec(entity, id, listId, 0, fields, deleted, restored)
}
