package cz.remio.core.db

import androidx.room3.Dao
import androidx.room3.Database
import androidx.room3.Entity
import androidx.room3.Insert
import androidx.room3.OnConflictStrategy
import androidx.room3.PrimaryKey
import androidx.room3.Query
import androidx.room3.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "records", primaryKeys = ["entity", "id"])
data class RecordRow(
    val entity: String, val id: String, val listId: String, val seq: Long,
    val fields: String, val deleted: String?, val restored: String?,
)

@Entity(tableName = "outbox")
data class OutboxRow(@PrimaryKey(autoGenerate = true) val n: Long = 0, val changeId: String, val json: String)

@Entity(tableName = "meta")
data class MetaRow(@PrimaryKey val k: String, val v: String)

@Dao
interface RemioDao {
    @Query("SELECT * FROM records")
    fun observeRecords(): Flow<List<RecordRow>>

    @Query("SELECT * FROM records WHERE entity = :entity AND id = :id")
    suspend fun record(entity: String, id: String): RecordRow?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putRecords(rows: List<RecordRow>)

    @Query("DELETE FROM records WHERE listId = :listId")
    suspend fun deleteList(listId: String)

    @Query("DELETE FROM records WHERE entity = :entity AND id = :id")
    suspend fun deleteRecord(entity: String, id: String)

    @Query("DELETE FROM records")
    suspend fun clearRecords()

    @Insert
    suspend fun enqueue(rows: List<OutboxRow>)

    @Query("SELECT * FROM outbox ORDER BY n LIMIT :limit")
    suspend fun outbox(limit: Int): List<OutboxRow>

    @Query("SELECT COUNT(*) FROM outbox")
    fun observeOutboxSize(): Flow<Int>

    @Query("DELETE FROM outbox WHERE changeId IN (:ids)")
    suspend fun removeOutbox(ids: List<String>)

    @Query("DELETE FROM outbox")
    suspend fun clearOutbox()

    @Query("SELECT v FROM meta WHERE k = :k")
    suspend fun meta(k: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun putMeta(row: MetaRow)

    @Query("DELETE FROM meta")
    suspend fun clearMeta()
}

@Database(entities = [RecordRow::class, OutboxRow::class, MetaRow::class], version = 1, exportSchema = true)
abstract class RemioDb : RoomDatabase() {
    abstract fun dao(): RemioDao
}
