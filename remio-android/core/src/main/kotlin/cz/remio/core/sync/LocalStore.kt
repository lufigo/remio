package cz.remio.core.sync

import kotlinx.coroutines.flow.Flow

/** What the sync engine needs from local storage. Room implements it, tests use an in-memory one. */
interface LocalStore {
    fun observeRecords(): Flow<List<Rec>>
    fun observeOutboxSize(): Flow<Int>
    suspend fun record(entity: String, id: String): Rec?
    suspend fun putRecords(recs: List<Rec>)
    suspend fun deleteList(listId: String)
    suspend fun deleteRecord(entity: String, id: String)
    suspend fun clearRecords()
    suspend fun enqueue(changes: List<Change>)
    suspend fun outbox(limit: Int): List<Change>
    suspend fun removeOutbox(changeIds: List<String>)
    suspend fun meta(key: String): String?
    suspend fun setMeta(key: String, value: String)
    suspend fun clearAll()
}
