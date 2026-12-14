package cz.remio.core.notes

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import cz.remio.core.sync.Uuid7
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * The tree, trash and every tree edit of the notes module (step 2). Edits that only change what is already shown
 * (rename, colour, move within a collection, template, delete) show at once; the server owns the rules (roles, cycles,
 * trash), so the tree is reloaded after every write and a refused one is undone, with its code in [error].
 */
class NotesStore(val api: NotesApi, val cache: NotesCache? = null) {
    private val json = cz.remio.core.net.RemioJson
    private val _tree = MutableStateFlow<NoteTree?>(null)
    private val _trash = MutableStateFlow(NotesTrash())
    private val _error = MutableStateFlow<String?>(null)
    val tree: StateFlow<NoteTree?> = _tree
    val trash: StateFlow<NotesTrash> = _trash
    /** Code of the last refused write (`forbidden`, `cycle`, `parent_trashed`, `network`...), cleared by [clearError]. */
    val error: StateFlow<String?> = _error
    fun clearError() { _error.value = null }
    /** Shows a failure of a call made outside the store (history, comments) the same way. */
    fun report(e: Throwable) { _error.value = (e as? NotesException)?.code ?: if (e is java.io.IOException) "network" else "error" }

    private val _offline = MutableStateFlow(false)
    /** True while the shown tree comes from the device because the last reload could not reach the server. */
    val offline: StateFlow<Boolean> = _offline

    private val fresh = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    /** True once for a note this session just made: it should get the defaults of its properties. */
    fun takeFresh(id: String) = fresh.remove(id)

    suspend fun refresh() {
        if (_tree.value == null) cache?.let { c -> // the saved copy first: the tree shows at once, and without a connection
            runCatching {
                val t = c.tree()
                if (t != null) { _tree.value = NoteTree(json.decodeFromString<NotesTree>(t)); _trash.value = c.trash()?.let { json.decodeFromString<NotesTrash>(it) } ?: NotesTrash() }
            }
        }
        try {
            coroutineScope {
                val t = async { api.tree() }; val tr = async { api.trash() }
                val tree = t.await(); val trash = tr.await()
                _tree.value = NoteTree(tree); _trash.value = trash; _offline.value = false
                runCatching { cache?.putTree(json.encodeToString(tree), json.encodeToString(trash)) }
            }
        } catch (e: NotesException) { _error.value = e.code } catch (_: java.io.IOException) {
            _offline.value = true
            if (_tree.value == null) _error.value = "network" // with a saved copy on screen the offline label says it
        }
    }

    /** Runs a write, reloads, and returns whether it went through. */
    private suspend fun write(block: suspend () -> Unit): Boolean {
        val ok = try { block(); true } catch (e: NotesException) { _error.value = e.code; false } catch (_: java.io.IOException) { _error.value = "network"; false }
        refresh()
        return ok
    }

    /**
     * A write the user sees at once (Doherty threshold): the tree changes here first, the server's answer and the reload
     * after it confirm the change, and a refused one is undone (the reload brings the server's tree, or, without a
     * connection, the tree from before).
     */
    private suspend fun write(showing: (NotesTree) -> NotesTree, block: suspend () -> Unit): Boolean {
        val before = _tree.value
        val shown = before?.let { NoteTree(showing(it.data)) }
        if (shown != null) _tree.value = shown
        val ok = write(block)
        if (!ok && shown != null && _tree.value === shown) _tree.value = before
        return ok
    }
    private fun NotesTree.updating(id: String, change: (NNode) -> NNode) = copy(nodes = nodes.map { if (it.id == id) change(it) else it })
    private fun NotesTree.removing(id: String): NotesTree {
        val gone = mutableSetOf(id)
        while (true) { if (!gone.addAll(nodes.filter { it.parentId in gone }.map { it.id })) break }
        return copy(nodes = nodes.filter { it.id !in gone })
    }

    /** Creates a note or folder at the end of its parent; returns the new id, or null when refused. */
    suspend fun create(collectionId: String, parentId: String?, kind: String, title: String): String? {
        val t = _tree.value ?: return null
        val id = Uuid7.generate()
        if (kind == "note") fresh += id
        return if (write { api.createNode(id, collectionId, parentId, kind, title, t.positionLast(collectionId, parentId)) }) id else { fresh -= id; null }
    }
    suspend fun createCollection(name: String): String? {
        val t = _tree.value ?: return null
        val id = Uuid7.generate()
        return if (write { api.createCollection(id, name, t.collectionPositionLast()) }) id else null
    }
    suspend fun rename(n: NNode, title: String) = write({ it.updating(n.id) { x -> x.copy(title = title) } }) { api.patchNode(n.id, JsonObject(mapOf("title" to JsonPrimitive(title)))) }
    suspend fun renameCollection(c: NColl, name: String) = write({ t -> t.copy(collections = t.collections.map { if (it.id == c.id) it.copy(name = name) else it }) }) { api.patchCollection(c.id, JsonObject(mapOf("name" to JsonPrimitive(name)))) }
    private fun style(color: String?, icon: String?) = JsonObject(mapOf("color" to (color?.let(::JsonPrimitive) ?: JsonNull), "icon" to (icon?.let(::JsonPrimitive) ?: JsonNull)))
    suspend fun styleCollection(c: NColl, color: String?, icon: String?) = write({ t -> t.copy(collections = t.collections.map { if (it.id == c.id) it.copy(color = color, icon = icon) else it }) }) { api.patchCollection(c.id, style(color, icon)) }
    suspend fun styleNode(n: NNode, color: String?, icon: String?) = write({ it.updating(n.id) { x -> x.copy(color = color, icon = icon) } }) { api.patchNode(n.id, style(color, icon)) }
    suspend fun setTemplate(n: NNode, on: Boolean) = write({ it.updating(n.id) { x -> x.copy(template = on) } }) { api.patchNode(n.id, JsonObject(mapOf("template" to JsonPrimitive(on)))) }

    /** Moves under another parent (null = collection root) at the end; only owners may change collection. */
    suspend fun move(n: NNode, collectionId: String, parentId: String?): Boolean {
        val t = _tree.value ?: return false
        val body = mutableMapOf<String, kotlinx.serialization.json.JsonElement>(
            "parent_id" to (parentId?.let(::JsonPrimitive) ?: JsonNull), "position" to JsonPrimitive(t.positionLast(collectionId, parentId)),
        )
        if (collectionId != n.collectionId) body["collection_id"] = JsonPrimitive(collectionId)
        // a move to another collection takes the folder's contents along on the server: it shows after the answer
        val pos = t.positionLast(collectionId, parentId)
        return write({ if (collectionId == n.collectionId) it.updating(n.id) { x -> x.copy(parentId = parentId, position = pos) } else it }) { api.patchNode(n.id, JsonObject(body)) }
    }
    /** Reorders among the current siblings (drop at `index`). */
    suspend fun reorder(n: NNode, index: Int): Boolean {
        val t = _tree.value ?: return false
        val pos = t.positionAt(n.collectionId, n.parentId, index, moving = n.id)
        return write({ it.updating(n.id) { x -> x.copy(position = pos) } }) { api.patchNode(n.id, JsonObject(mapOf("position" to JsonPrimitive(pos)))) }
    }

    suspend fun duplicate(n: NNode, title: String): String? {
        val t = _tree.value ?: return null
        val id = Uuid7.generate()
        return if (write { api.duplicate(n.id, id, t.positionAfter(n), title) }) id else null
    }
    suspend fun fromTemplate(template: NNode, parentId: String?): String? {
        val t = _tree.value ?: return null
        val id = Uuid7.generate()
        return if (write { api.instantiate(template.id, id, parentId, t.positionLast(template.collectionId, parentId)) }) id else null
    }

    suspend fun delete(n: NNode) = write({ it.removing(n.id) }) { api.deleteNode(n.id) }
    suspend fun deleteCollection(c: NColl) = write({ t -> t.copy(collections = t.collections.filter { it.id != c.id }, nodes = t.nodes.filter { it.collectionId != c.id }) }) { api.deleteCollection(c.id) }
    suspend fun restoreNode(id: String) = write { api.restoreNode(id) }
    suspend fun restoreCollection(id: String) = write { api.restoreCollection(id) }
}

