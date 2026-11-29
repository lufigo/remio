package cz.remio.core.model

import cz.remio.core.sync.Rec
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

data class TaskList(val id: String, val name: String, val color: String?, val icon: String?, val position: String)

data class Task(
    val id: String, val listId: String, val title: String, val notes: String,
    val remindDate: String?, val remindTime: String?, val urgent: Boolean, val flagged: Boolean, val priority: Int,
    val completedAt: String?, val position: String, val parentId: String?, val recurring: Boolean, val rule: RepeatRule?, val assigneeId: String?,
    val createdBy: String? = null, val earlyOffsetMin: Int? = null,
)

enum class Smart { TODAY, SCHEDULED, ALL, URGENT, DONE }

private fun Rec.v(name: String): JsonElement? = fields[name]?.v?.takeIf { it !is JsonNull }
private fun Rec.str(name: String): String? = (v(name) as? JsonPrimitive)?.takeIf { it.isString }?.content

fun Rec.toList() = TaskList(id, str("name") ?: "", str("color"), str("icon"), str("position") ?: "")

fun Rec.toTask() = Task(
    id = id, listId = listId, title = str("title") ?: "", notes = str("notes") ?: "",
    remindDate = str("remind_date"), remindTime = str("remind_time"),
    urgent = (v("urgent") as? JsonPrimitive)?.booleanOrNull == true, flagged = (v("flagged") as? JsonPrimitive)?.booleanOrNull == true,
    priority = (v("priority") as? JsonPrimitive)?.intOrNull ?: 0,
    completedAt = str("completed_at"), position = str("position") ?: "", parentId = str("parent_id"),
    recurring = v("repeat_rule") != null, rule = RepeatRule.parse(v("repeat_rule")), assigneeId = str("assignee_id"), createdBy = str("created_by"), earlyOffsetMin = (v("early_offset_min") as? JsonPrimitive)?.intOrNull,
)

/** Smart lists are computed on the client from local data (DATA-MODEL.md). Subtasks are shown under their parent, not here. */
fun Task.inSmart(kind: Smart, today: String): Boolean = when {
    kind == Smart.DONE -> completedAt != null
    completedAt != null -> false
    kind == Smart.TODAY -> remindDate != null && remindDate <= today
    kind == Smart.SCHEDULED -> remindDate != null
    kind == Smart.URGENT -> urgent
    else -> true
}

val byPosition = Comparator<Pair<String, String>> { a, b -> if (a.first != b.first) a.first.compareTo(b.first) else a.second.compareTo(b.second) }

data class Membership(val userId: String, val role: String)

/** Live members per list straight from the synced `list_member` records (names come from the members endpoint). */
fun List<Rec>.memberships(): Map<String, List<Membership>> =
    filter { it.entity == "list_member" && !it.isDeleted }
        .mapNotNull { r -> (r.fields["user_id"]?.v as? JsonPrimitive)?.takeIf { it.isString }?.content?.let { r.listId to Membership(it, (r.fields["role"]?.v as? JsonPrimitive)?.content ?: "member") } }
        .groupBy({ it.first }, { it.second }).mapValues { (_, v) -> v.sortedBy { it.userId } }

fun Map<String, List<Membership>>.isOwner(listId: String, userId: String) = this[listId]?.any { it.userId == userId && it.role == "owner" } == true
