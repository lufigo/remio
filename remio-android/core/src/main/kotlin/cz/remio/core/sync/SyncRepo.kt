package cz.remio.core.sync

import cz.remio.core.net.PullResponse
import cz.remio.core.net.PushRequest
import cz.remio.core.net.RemioApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonElement
import retrofit2.HttpException
import java.io.IOException

sealed interface SyncState {
    data object Idle : SyncState
    data object Syncing : SyncState
    data object Offline : SyncState
    data object AuthRequired : SyncState
    data class Failed(val code: String) : SyncState
}

/** A write to one record: the fields to set, or a delete (D-042 trash), or a restore. */
data class Edit(
    val entity: String, val id: String, val listId: String,
    val fields: Map<String, JsonElement> = emptyMap(), val delete: Boolean = false, val restore: Boolean = false,
)

/**
 * Offline-first sync (SYNC.md): local edits are merged into the local records at once and queued in the outbox;
 * `sync()` pushes the outbox and pulls from the cursor. The merge rule is the server's, so a stale pull never undoes a newer local edit.
 */
class SyncRepo(
    private val store: LocalStore,
    private val api: RemioApi,
    private val deviceId: String,
    private val userId: String,
    private val clock: HlcClock = HlcClock(deviceId),
    private val newId: () -> String = Uuid7::generate,
) {
    private val mutex = Mutex()
    private val _state = MutableStateFlow<SyncState>(SyncState.Idle)
    val state: StateFlow<SyncState> = _state.asStateFlow()
    val records: Flow<List<Rec>> = store.observeRecords()
    val pending: Flow<Int> = store.observeOutboxSize()

    /** Applies the edits locally and queues them. Returns once stored, the network is not needed. */
    suspend fun commit(edits: List<Edit>) {
        if (edits.isEmpty()) return
        val changes = edits.map { e ->
            val hlc = clock.tick()
            Change(
                changeId = newId(), entity = e.entity, id = e.id, listId = e.listId,
                fields = e.fields.mapValues { (_, v) -> Field(v, hlc) },
                deleted = if (e.delete) hlc else null, restored = if (e.restore) hlc else null,
            )
        }
        for (c in changes) store.putRecords(listOf(mergeRec(store.record(c.entity, c.id), c.asRec())))
        store.enqueue(changes)
        store.setMeta(META_HLC, "${clock.wall}.${clock.counter}")
    }

    suspend fun commit(edit: Edit) = commit(listOf(edit))

    suspend fun sync() = mutex.withLock {
        _state.value = SyncState.Syncing
        try {
            push()
            pull()
            _state.value = SyncState.Idle
        } catch (e: HttpException) {
            _state.value = if (e.code() == 401) SyncState.AuthRequired else SyncState.Failed(e.code().toString())
        } catch (_: IOException) {
            _state.value = SyncState.Offline
        }
    }

    private suspend fun push() {
        while (true) {
            val batch = store.outbox(BATCH)
            if (batch.isEmpty()) return
            val res = api.push(PushRequest(deviceId, batch))
            res.serverHlc?.let(clock::observe)
            var rejected = false
            batch.forEachIndexed { i, c ->
                val r = res.results.getOrNull(i)
                when {
                    r?.error?.code == "duplicate" && c.entity == Entities.COMPLETION -> store.deleteRecord(c.entity, c.id) // another device already has it
                    r?.status == "rejected" -> rejected = true
                }
            }
            store.removeOutbox(batch.map { it.changeId })
            if (rejected) resync() // roll back the optimistic edit by reloading (web does the same)
        }
    }

    private suspend fun pull() {
        var cursor = store.meta(META_CURSOR)?.toLongOrNull() ?: 0
        while (true) {
            val r = try { api.pull(cursor) } catch (e: HttpException) {
                if (e.code() == 410) { resync(); cursor = 0; continue } // cursor_expired, full resync (D-037)
                throw e
            }
            apply(r)
            cursor = r.nextCursor
            store.setMeta(META_CURSOR, cursor.toString())
            if (!r.hasMore) return
        }
    }

    private suspend fun apply(r: PullResponse) {
        r.serverHlc?.let(clock::observe)
        // records and removals interleave by seq: a re-added list must not be wiped by an older removal
        val items = r.records.map { it.seq to it } + r.listRemoved.map { it.seq to it.listId }
        for ((_, x) in items.sortedBy { it.first }) {
            if (x is Rec) store.putRecords(listOf(mergeRec(store.record(x.entity, x.id), x))) else store.deleteList(x as String)
        }
    }

    /** Forgets local records and the cursor, then lays still-queued edits back on top of what the server sends. */
    private suspend fun resync() {
        store.clearRecords()
        store.setMeta(META_CURSOR, "0")
        for (c in store.outbox(Int.MAX_VALUE)) store.putRecords(listOf(mergeRec(store.record(c.entity, c.id), c.asRec())))
    }

    companion object {
        /** Restores the clock saved after the last local edit, so HLCs never go backwards across restarts. */
        suspend fun open(store: LocalStore, api: RemioApi, deviceId: String, userId: String): SyncRepo {
            val (w, c) = (store.meta(META_HLC) ?: "0.0").split(".").map { it.toLongOrNull() ?: 0L }
            return SyncRepo(store, api, deviceId, userId, HlcClock(deviceId, wall = w, counter = c.toInt()))
        }

        const val META_CURSOR = "cursor"
        const val META_HLC = "hlc"
        const val BATCH = 200 // the server accepts 500 changes and 1 MB
    }
}
