package cz.remio.core.model

import cz.remio.core.sync.Hlc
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

data class Tag(val id: String, val listId: String, val name: String, val color: String?) { val key get() = name.lowercase() }
data class Attachment(val id: String, val taskId: String, val filename: String, val mime: String, val size: Long, val uploaded: Boolean)

fun Rec.toTag() = Tag(id, listId, str("name") ?: "", str("color"))
fun Rec.toAttachment() = Attachment(
    id, str("task_id") ?: "", str("filename") ?: "", str("mime") ?: "application/octet-stream",
    (v("size_bytes") as? JsonPrimitive)?.content?.toLongOrNull() ?: 0, str("status") == "uploaded",
)

const val MAX_UPLOAD = 25L * 1024 * 1024 // D-008, the server enforces its own limit
const val TRASH_DAYS = 30 // D-015

data class TrashItem(val kind: String, val id: String, val title: String, val where: String, val deletedAtMs: Long, val daysLeft: Int, val subtasks: Int)

/** Deleted tasks and lists younger than 30 days (D-015, D-042). Subtasks deleted together with their parent are shown under it. */
fun trashItems(recs: List<Rec>, nowMs: Long): List<TrashItem> {
    val lists = recs.filter { it.entity == "list" }
    val liveLists = lists.filter { !it.isDeleted }.associateBy { it.id }
    val tasks = recs.filter { it.entity == "task" }
    val byId = tasks.associateBy { it.id }
    fun wall(r: Rec) = r.deleted?.let { Hlc.parse(it)?.wall } ?: 0L
    fun item(kind: String, r: Rec, title: String, where: String, subtasks: Int): TrashItem? {
        val age = ((nowMs - wall(r)) / 86_400_000).toInt()
        return if (age < TRASH_DAYS) TrashItem(kind, r.id, title, where, wall(r), TRASH_DAYS - age, subtasks) else null
    }
    val out = mutableListOf<TrashItem>()
    for (l in lists.filter { it.isDeleted }) item("list", l, l.toList().name, "", tasks.count { !it.isDeleted && it.listId == l.id })?.let(out::add)
    for (t in tasks.filter { it.isDeleted && it.listId in liveLists }) {
        val parent = byId[(t.fields["parent_id"]?.v as? JsonPrimitive)?.content]
        if (parent != null && parent.isDeleted) continue // listed under its parent
        item("task", t, t.toTask().title, liveLists[t.listId]!!.toList().name, deletedKids(tasks, t).size)?.let(out::add)
    }
    return out.sortedByDescending { it.deletedAtMs }
}

/** Subtasks deleted together with their parent (within 5 s), restored with it. */
fun deletedKids(tasks: List<Rec>, parent: Rec): List<Rec> {
    val t0 = parent.deleted?.let { Hlc.parse(it)?.wall } ?: 0L
    return tasks.filter { k ->
        k.isDeleted && (k.fields["parent_id"]?.v as? JsonPrimitive)?.content == parent.id &&
            kotlin.math.abs((k.deleted?.let { Hlc.parse(it)?.wall } ?: 0L) - t0) <= 5000
    }
}

enum class SearchScope { ALL, OPEN, DONE }

private fun fold(s: String) = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()

/** Searches titles, notes and tag names, ignoring case and diacritics ("kava" finds "Káva"). Subtasks match too and are shown as tasks. */
fun searchTasks(tasks: List<Task>, tagsOf: Map<String, List<Tag>>, query: String, scope: SearchScope): List<Task> {
    val q = fold(query.trim())
    if (q.isEmpty()) return emptyList()
    return tasks.filter { t ->
        (scope == SearchScope.ALL || (scope == SearchScope.DONE) == (t.completedAt != null)) &&
            (fold(t.title).contains(q) || fold(t.notes).contains(q) || tagsOf[t.id].orEmpty().any { fold(it.name).contains(q.removePrefix("#")) })
    }.sortedWith(compareBy({ it.completedAt != null }, { it.remindDate ?: "9999" }, { it.title }))
}
