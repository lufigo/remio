package cz.remio.core.notes

import cz.remio.core.net.Connection
import cz.remio.core.net.RemioJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** A refused request: `code` is the server's error code (`forbidden`, `cycle`, `parent_trashed`, ...). */
class NotesException(val status: Int, val code: String) : IOException("notes $status $code")

/** The REST side of notes (D-060): everything except the live document, which goes over [NoteSocket]. */
class NotesApi(private val conn: Connection) {
    private val base = "${conn.base}notes/"
    private val json = "application/json".toMediaType()

    private suspend fun raw(method: String, path: String, body: RequestBody? = null): ByteArray = withContext(Dispatchers.IO) {
        // Ids also come from note text a collaborator wrote: a `..` in one must not steer the bearer token to another endpoint.
        if (!SAFE_PATH.matches(path.substringBefore('?'))) throw NotesException(400, "bad_id")
        val req = Request.Builder().url(base + path).method(method, body ?: if (method == "GET" || method == "DELETE") null else ByteArray(0).toRequestBody(null)).build()
        conn.client.newCall(req).execute().use { r ->
            val bytes = r.body?.bytes() ?: ByteArray(0)
            if (!r.isSuccessful) throw NotesException(r.code, runCatching { RemioJson.parseToJsonElement(String(bytes)).jsonObject["code"]?.jsonPrimitive?.contentOrNull }.getOrNull() ?: "error")
            bytes
        }
    }
    private suspend fun send(method: String, path: String, body: JsonElement? = null) =
        raw(method, path, body?.let { RemioJson.encodeToString(JsonElement.serializer(), it).toRequestBody(json) })
    private suspend inline fun <reified T> get(path: String): T = RemioJson.decodeFromString(String(raw("GET", path)))
    private fun obj(build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit) = buildJsonObject(build)

    // --- tree, trash, search ---
    suspend fun tree(): NotesTree = get("tree")
    suspend fun trash(): NotesTrash = get("trash")
    suspend fun search(q: String): List<NoteHit> = get("search?q=${java.net.URLEncoder.encode(q, "UTF-8")}")

    suspend fun createCollection(id: String, name: String, position: String, color: String? = null, icon: String? = null) =
        send("POST", "collections", obj { put("id", id); put("name", name); put("position", position); color?.let { put("color", it) }; icon?.let { put("icon", it) } })
    suspend fun patchCollection(id: String, fields: JsonObject) = send("PATCH", "collections/$id", fields)
    suspend fun deleteCollection(id: String) = send("DELETE", "collections/$id")
    suspend fun restoreCollection(id: String) = send("POST", "collections/$id/restore")

    suspend fun createNode(id: String, collectionId: String, parentId: String?, kind: String, title: String, position: String) =
        send("POST", "nodes", obj { put("id", id); put("collection_id", collectionId); put("parent_id", parentId?.let(::JsonPrimitive) ?: kotlinx.serialization.json.JsonNull); put("kind", kind); put("title", title); put("position", position) })
    suspend fun patchNode(id: String, fields: JsonObject) = send("PATCH", "nodes/$id", fields)
    suspend fun deleteNode(id: String) = send("DELETE", "nodes/$id")
    suspend fun restoreNode(id: String) = send("POST", "nodes/$id/restore")
    suspend fun duplicate(id: String, newId: String, position: String, title: String) = send("POST", "nodes/$id/duplicate", obj { put("id", newId); put("position", position); put("title", title) })
    suspend fun instantiate(templateId: String, newId: String, parentId: String?, position: String, title: String? = null) =
        send("POST", "nodes/$templateId/instantiate", obj { put("id", newId); put("parent_id", parentId?.let(::JsonPrimitive) ?: kotlinx.serialization.json.JsonNull); put("position", position); title?.let { put("title", it) } })

    // --- people, links ---
    private fun peoplePath(collection: Boolean, id: String) = if (collection) "collections/$id/members" else "nodes/$id/shares"
    suspend fun people(collection: Boolean, id: String): List<Person> = get(peoplePath(collection, id))
    suspend fun setRole(collection: Boolean, id: String, userId: String, role: String) = send("PUT", "${peoplePath(collection, id)}/$userId", obj { put("role", role) })
    suspend fun removePerson(collection: Boolean, id: String, userId: String) = send("DELETE", "${peoplePath(collection, id)}/$userId")
    suspend fun links(nodeId: String): List<LinkRow> = get("nodes/$nodeId/links")
    suspend fun createLink(nodeId: String, password: String?, expiresAtIso: String?): NewLink =
        RemioJson.decodeFromString(String(send("POST", "nodes/$nodeId/links", obj { password?.let { put("password", it) }; expiresAtIso?.let { put("expires_at", it) } })))
    suspend fun revokeLink(id: String) = send("DELETE", "links/$id")

    // --- properties ---
    suspend fun info(nodeId: String): NoteInfo = get("nodes/$nodeId/info")
    suspend fun collectionProps(collectionId: String): List<PropDef> = get("collections/$collectionId/properties")
    suspend fun propertySettings(): PropsSettings = get("properties")
    suspend fun createProperty(body: JsonObject) = send("POST", "properties", body)
    suspend fun createCollectionProperty(collectionId: String, body: JsonObject) = send("POST", "collections/$collectionId/properties", body)
    suspend fun patchProperty(id: String, body: JsonObject) = send("PATCH", "properties/$id", body)
    suspend fun deleteProperty(id: String) = send("DELETE", "properties/$id")

    // --- history, comments, tasks ---
    suspend fun versions(nodeId: String): List<VersionRow> = get("nodes/$nodeId/versions")
    suspend fun saveVersion(nodeId: String) = send("POST", "nodes/$nodeId/versions")
    suspend fun versionPreview(id: String): JsonObject = RemioJson.parseToJsonElement(String(raw("GET", "versions/$id"))).jsonObject
    suspend fun restoreVersion(id: String) = send("POST", "versions/$id/restore")
    suspend fun comments(nodeId: String): List<NoteComment> = get("nodes/$nodeId/comments")
    suspend fun addComment(nodeId: String, id: String, body: String, parentId: String? = null, quote: String? = null, anchor: Anchor? = null) =
        send("POST", "nodes/$nodeId/comments", obj {
            put("id", id); put("body", body); parentId?.let { put("parent_id", it) }; quote?.let { put("quote", it) }
            anchor?.let { put("anchor", obj { put("from", it.from); put("to", it.to) }) }
        })
    suspend fun resolveComment(id: String, resolved: Boolean) = send("PATCH", "comments/$id", obj { put("resolved", resolved) })
    suspend fun deleteComment(id: String) = send("DELETE", "comments/$id")
    suspend fun taskStates(nodeId: String): List<TaskState> = get("nodes/$nodeId/tasks")

    // --- files, export, import ---
    suspend fun uploadFile(nodeId: String, name: String, bytes: ByteArray): NoteFile =
        RemioJson.decodeFromString(String(raw("POST", "nodes/$nodeId/files?name=${java.net.URLEncoder.encode(name, "UTF-8")}", bytes.toRequestBody("application/octet-stream".toMediaType()))))
    suspend fun fileBytes(id: String): ByteArray = raw("GET", "files/$id")
    suspend fun exportNode(nodeId: String): ByteArray = raw("GET", "nodes/$nodeId/markdown")
    suspend fun exportCollection(collectionId: String): ByteArray = raw("GET", "collections/$collectionId/markdown")
    suspend fun import(collectionId: String, parentId: String?, name: String, bytes: ByteArray) =
        raw("POST", "collections/$collectionId/import?name=${java.net.URLEncoder.encode(name, "UTF-8")}${parentId?.let { "&parent_id=${java.net.URLEncoder.encode(it, "UTF-8")}" } ?: ""}", bytes.toRequestBody("application/octet-stream".toMediaType()))
}

private val SAFE_PATH = Regex("[A-Za-z0-9/_-]+")
/** A UUID as the server writes ids. */
val UUID_FORMAT = Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
