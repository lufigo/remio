package cz.remio.core.notes

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/** Wire types of the notes API (api/openapi.yaml, /notes/...). Unknown fields are ignored (RemioJson). */
@Serializable data class NColl(val id: String, val name: String, val color: String? = null, val icon: String? = null, val position: String = "a0", val role: String = "viewer") {
    val canEdit get() = role != "viewer"
    val isOwner get() = role == "owner"
}
@Serializable data class NNode(
    val id: String, @SerialName("collection_id") val collectionId: String, @SerialName("parent_id") val parentId: String? = null,
    val kind: String, val title: String = "", val icon: String? = null, val color: String? = null, val position: String = "a0", val template: Boolean = false,
) { val isNote get() = kind == "note" }
@Serializable data class SharedNote(val id: String, val title: String = "", val icon: String? = null, val role: String = "viewer", @SerialName("shared_by") val sharedBy: String = "")
@Serializable data class NotesTree(val collections: List<NColl> = emptyList(), val nodes: List<NNode> = emptyList(), val shared: List<SharedNote> = emptyList(), val embeds: Boolean = true)

@Serializable data class TrashedColl(val id: String, val name: String, @SerialName("deleted_at") val deletedAt: String = "")
@Serializable data class TrashedNode(val id: String, @SerialName("collection_id") val collectionId: String, val kind: String, val title: String = "", @SerialName("deleted_at") val deletedAt: String = "")
@Serializable data class NotesTrash(val collections: List<TrashedColl> = emptyList(), val nodes: List<TrashedNode> = emptyList())

@Serializable data class NoteHit(val id: String, val title: String = "", @SerialName("collection_id") val collectionId: String = "", val snippet: String = "")
@Serializable data class Mention(val id: String, val title: String = "", @SerialName("updated_at") val updatedAt: String = "")

@Serializable data class PropOption(val name: String, val color: String? = null, val was: String? = null)
@Serializable data class PropDef(
    val id: String, val name: String, val type: String, val options: List<PropOption> = emptyList(), val colored: Boolean = false,
    @SerialName("is_global") val isGlobal: Boolean = false, @SerialName("default_value") val defaultValue: JsonElement? = null,
    val position: String = "a0", val used: Int = 0, val collections: List<String> = emptyList(),
)
@Serializable data class Backlink(val id: String, val title: String = "")
@Serializable data class NoteInfo(
    @SerialName("created_at") val createdAt: String = "", @SerialName("updated_at") val updatedAt: String = "", @SerialName("created_by") val createdBy: String = "",
    val path: List<String>? = null, val words: Int = 0, val properties: List<PropDef> = emptyList(), val backlinks: List<Backlink> = emptyList(),
)
@Serializable data class PropsSettings(val collections: List<NColl> = emptyList(), val properties: List<PropDef> = emptyList())

@Serializable data class Person(@SerialName("user_id") val userId: String, @SerialName("display_name") val displayName: String = "", val role: String = "viewer")
@Serializable data class LinkRow(val id: String, @SerialName("created_at") val createdAt: String = "", @SerialName("expires_at") val expiresAt: String? = null, @SerialName("has_password") val hasPassword: Boolean = false)
@Serializable data class NewLink(val id: String, val token: String, val path: String = "")

@Serializable data class VersionRow(val id: String, val reason: String = "auto", @SerialName("created_at") val createdAt: String = "", @SerialName("created_by") val createdBy: String? = null)
@Serializable data class Anchor(val from: String, val to: String)
@Serializable data class NoteComment(
    val id: String, @SerialName("parent_id") val parentId: String? = null, @SerialName("author_id") val authorId: String? = null, val author: String? = null,
    val body: String = "", val quote: String = "", val anchor: Anchor? = null, @SerialName("created_at") val createdAt: String = "", @SerialName("resolved_at") val resolvedAt: String? = null,
)
@Serializable data class NoteFile(val id: String, val name: String, val kind: String, val size: Long = 0)
@Serializable data class TaskState(@SerialName("task_id") val taskId: String, val done: Boolean = false, val deleted: Boolean = false)
