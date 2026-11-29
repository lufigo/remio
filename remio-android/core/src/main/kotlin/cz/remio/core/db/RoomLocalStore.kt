package cz.remio.core.db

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

    private fun RecordRow.toRec() = Rec(entity, id, listId, seq, json.decodeFromString(fieldsSer, fields), deleted, restored)
    private fun Rec.toRow() = RecordRow(entity, id, listId, seq, json.encodeToString(fieldsSer, fields), deleted, restored)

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
    override suspend fun clearAll() { dao.clearRecords(); dao.clearOutbox(); dao.clearMeta() }
}
