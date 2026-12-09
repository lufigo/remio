package cz.remio.core.notes

import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.withContext

/** A note document as saved on the device: the whole Yjs state and whether it holds edits the server has not acknowledged. */
class CachedDoc(val id: String, val state: ByteArray, val dirty: Boolean, val openedAt: Long)
class DocMeta(val id: String, val dirty: Boolean, val openedAt: Long)

/** Device storage of the notes module: the tree and trash as JSON, and one Yjs state per opened note. */
interface NotesCache {
    suspend fun tree(): String?
    suspend fun trash(): String?
    suspend fun putTree(tree: String, trash: String)
    suspend fun doc(id: String): CachedDoc?
    suspend fun putDoc(doc: CachedDoc)
    suspend fun docMetas(): List<DocMeta>
    suspend fun deleteDocs(ids: List<String>)
}

const val MAX_CACHED_NOTES = 200

/** Which notes to forget so that at most [max] stay: the least recently opened ones, never a note with unsynced edits. */
fun evictions(metas: List<DocMeta>, max: Int = MAX_CACHED_NOTES): List<String> =
    metas.sortedByDescending { it.openedAt }.drop(max).filter { !it.dirty }.map { it.id }

suspend fun NotesCache.trim(max: Int = MAX_CACHED_NOTES) = evictions(docMetas(), max).let { if (it.isNotEmpty()) deleteDocs(it) }

/**
 * Keeps one open note on the device. [load] puts the saved state into the document before the socket connects (the
 * handshake then sends whatever the server lacks), [run] saves again shortly after each change, [finish] saves at once.
 * A document is only saved once it holds server state (loaded from the cache or synced), never while it is an empty shell.
 */
class NoteDocPersister(private val cache: NotesCache, private val id: String, private val session: HocuspocusSession, private val now: () -> Long = System::currentTimeMillis) {
    @Volatile var loaded = false; private set

    suspend fun load(): Boolean {
        val c = cache.doc(id) ?: return false
        session.restore(c.state, c.dirty)
        loaded = true
        cache.trim()
        return true
    }

    suspend fun flush() {
        if (!loaded && !session.synced.value) return
        loaded = true
        cache.putDoc(CachedDoc(id, session.doc.encodeState(), session.dirty.value, now()))
    }

    @OptIn(FlowPreview::class)
    suspend fun run() = combine(session.version, session.dirty, session.synced) { _, _, _ -> }.debounce(300).collectLatest { flush() }

    /** For the moment a note is closed: finishes even when the screen's scope is already cancelled. */
    suspend fun finish() = withContext(NonCancellable) { flush() }
}
