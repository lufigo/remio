package cz.remio.core.db

import cz.remio.core.notes.CachedDoc
import cz.remio.core.notes.DocMeta
import cz.remio.core.notes.NotesCache
import cz.remio.core.sync.Change
import cz.remio.core.sync.Field
import cz.remio.core.sync.LocalStore
import cz.remio.core.sync.Rec
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json

class RoomLocalStore(private val db: RemioDb, private val json: Json = Json { ignoreUnknownKeys = true }) : LocalStore {
    private val dao = db.dao()
    private val fieldsSer = MapSerializer(String.serializer(), Field.serializer())

    private fun RecordRow.toRec() = Rec(entity, id, listId, seq, json.decodeFromString(fieldsSer, fields), deleted, restored, busy = busy)
    private fun Rec.toRow() = RecordRow(entity, id, listId, seq, json.encodeToString(fieldsSer, fields), deleted, restored, busy)

    override fun observeRecords(): Flow<List<Rec>> = dao.observeRecords().map { rows -> rows.map { it.toRec() } }
    override fun observeOutboxSize() = dao.observeOutboxSize()
    override suspend fun record(entity: String, id: String) = dao.record(entity, id)?.toRec()
    override suspend fun putRecords(recs: List<Rec>) = dao.putRecords(recs.map { it.toRow() })
    override suspend fun deleteList(listId: String) = dao.deleteList(listId)
    override suspend fun deleteRecord(entity: String, id: String) = dao.deleteRecord(entity, id)
    override suspend fun clearRecords() = dao.clearRecords()
    override suspend fun enqueue(changes: List<Change>) =
        dao.enqueue(changes.map { OutboxRow(changeId = it.changeId, json = json.encodeToString(Change.serializer(), it)) })
    override suspend fun outbox(limit: Int) = dao.outbox(limit).map { json.decodeFromString(Change.serializer(), it.json) }
    override suspend fun removeOutbox(changeIds: List<String>) { if (changeIds.isNotEmpty()) dao.removeOutbox(changeIds) }
    override suspend fun meta(key: String) = dao.meta(key)
    override suspend fun setMeta(key: String, value: String) = dao.putMeta(MetaRow(key, value))
    override suspend fun clearAll() { dao.clearRecords(); dao.clearOutbox(); dao.clearMeta(); dao.clearNoteDocs() }
}

/** The notes cache in the same database: tree and trash live in `meta`, documents in `note_docs`. */
class RoomNotesCache(db: RemioDb) : NotesCache {
    private val dao = db.dao()
    override suspend fun tree() = dao.meta(TREE)
    override suspend fun trash() = dao.meta(TRASH)
    override suspend fun putTree(tree: String, trash: String) { dao.putMeta(MetaRow(TREE, tree)); dao.putMeta(MetaRow(TRASH, trash)) }
    override suspend fun doc(id: String) = dao.noteDoc(id)?.let { CachedDoc(it.id, it.state, it.dirty, it.openedAt) }
    override suspend fun putDoc(doc: CachedDoc) = dao.putNoteDoc(NoteDocRow(doc.id, doc.state, doc.dirty, doc.openedAt))
    override suspend fun docMetas() = dao.noteDocMetas().map { DocMeta(it.id, it.dirty, it.openedAt) }
    override suspend fun deleteDocs(ids: List<String>) = dao.deleteNoteDocs(ids)
    private companion object { const val TREE = "notes.tree"; const val TRASH = "notes.trash" }
}
