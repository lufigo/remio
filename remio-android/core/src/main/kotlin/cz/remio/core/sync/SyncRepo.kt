package cz.remio.core.sync

import cz.remio.core.net.PullResponse
import cz.remio.core.net.PushRequest
import cz.remio.core.net.RemioApi
import kotlinx.coroutines.CancellationException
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
    private val mutex = Mutex() // one sync at a time (holds across the network)
    private val localLock = Mutex() // short: local record writes of commit, apply and resync never interleave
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
                calendarId = e.listId.takeIf { e.entity in Entities.CALENDAR_ENTITIES },
                fields = e.fields.mapValues { (_, v) -> Field(v, hlc) },
                deleted = if (e.delete) hlc else null, restored = if (e.restore) hlc else null,
            )
        }
        localLock.withLock {
            store.enqueue(changes) // queued first: if the process dies now the edit is still sent, the record catches up with the next pull
            for (c in changes) store.putRecords(listOf(mergeRec(store.record(c.entity, c.id), c.asRec())))
            persistClock()
        }
    }

    suspend fun commit(edit: Edit) = commit(listOf(edit))

    private suspend fun persistClock() = store.setMeta(META_HLC, "${clock.wall}.${clock.counter}")

    suspend fun sync() = mutex.withLock {
        _state.value = SyncState.Syncing
        try {
            val rejected = push()
            pull()
            persistClock() // also what we learned from the server's clock, so a restart does not go back behind it
            _state.value = if (rejected != null) SyncState.Failed(rejected) else SyncState.Idle
        } catch (e: CancellationException) {
            _state.value = SyncState.Idle
            throw e
        } catch (e: HttpException) {
            _state.value = if (e.code() == 401) SyncState.AuthRequired else SyncState.Failed(e.code().toString())
        } catch (_: IOException) {
            _state.value = SyncState.Offline
        } catch (e: Exception) { // a bad payload or a storage error must not leave the state on Syncing or crash the caller
            _state.value = SyncState.Failed(e::class.simpleName ?: "error")
        }
    }

    /** Returns the error code of the first change the server rejected, so the UI can say that an edit was dropped. */
    private suspend fun push(): String? {
        var firstRejection: String? = null
        while (true) {
            val batch = store.outbox(BATCH)
            if (batch.isEmpty()) return firstRejection
            val res = api.push(PushRequest(deviceId, batch))
            res.serverHlc?.let(clock::observe)
            var rejected = false
            batch.forEachIndexed { i, c ->
                val r = res.results.getOrNull(i)
                when {
                    r?.error?.code == "duplicate" && c.entity == Entities.COMPLETION -> localLock.withLock { store.deleteRecord(c.entity, c.id) } // another device already has it
                    r?.status == "rejected" -> { rejected = true; if (firstRejection == null) firstRejection = r.error?.code ?: "rejected" }
                }
            }
            store.removeOutbox(batch.map { it.changeId })
            if (rejected) resync() // roll back the optimistic edit by reloading (web does the same)
        }
    }

    private suspend fun pull() {
        // a device that synced only tasks never got the records of a new module below its cursor: pull from the start once
        // (D-098); what is already here stays, the merge keeps whichever side is newer
        if (store.meta(META_MODULES) != MODULES) { store.setMeta(META_CURSOR, "0"); store.setMeta(META_MODULES, MODULES) }
        var cursor = store.meta(META_CURSOR)?.toLongOrNull() ?: 0
        while (true) {
            val r = try { api.pull(cursor, modules = MODULES) } catch (e: HttpException) {
                if (e.code() == 410) { resync(); cursor = 0; continue } // cursor_expired, full resync (D-037)
                throw e
            }
            apply(r)
            cursor = r.nextCursor
            store.setMeta(META_CURSOR, cursor.toString())
            if (!r.hasMore) return
        }
    }

    /** One write per page instead of one per record: every write re-emits the whole table to the screens, alarms and calendar. */
    private suspend fun apply(r: PullResponse) = localLock.withLock {
        r.serverHlc?.let(clock::observe)
        // records and removals interleave by seq: a re-added list must not be wiped by an older removal
        val items = r.records.map { it.seq to it.normalized() } + r.listRemoved.map { it.seq to it.listId } + r.calendarRemoved.map { it.seq to it.calendarId }
        val batch = LinkedHashMap<Pair<String, String>, Rec>()
        suspend fun flush() { if (batch.isNotEmpty()) { store.putRecords(batch.values.toList()); batch.clear() } }
        for ((_, x) in items.sortedBy { it.first }) {
            if (x is Rec) { val key = x.entity to x.id; batch[key] = mergeRec(batch[key] ?: store.record(x.entity, x.id), x) }
            else { flush(); store.deleteList(x as String) }
        }
        flush()
    }

    /** Forgets local records and the cursor, then lays still-queued edits back on top of what the server sends. */
    private suspend fun resync() = localLock.withLock {
        store.clearRecords()
        store.setMeta(META_CURSOR, "0")
        val queued = LinkedHashMap<Pair<String, String>, Rec>()
        for (c in store.outbox(Int.MAX_VALUE)) { val key = c.entity to c.id; queued[key] = mergeRec(queued[key], c.asRec()) }
        if (queued.isNotEmpty()) store.putRecords(queued.values.toList())
    }

    companion object {
        /** Restores the clock saved after the last local edit, so HLCs never go backwards across restarts. */
        suspend fun open(store: LocalStore, api: RemioApi, deviceId: String, userId: String, now: () -> Long = System::currentTimeMillis): SyncRepo {
            val (w, c) = (store.meta(META_HLC) ?: "0.0").split(".").map { it.toLongOrNull() ?: 0L }
            // a clock that was once set far ahead must not drag every later edit past the server's 5 minute limit (hlc_too_far_ahead)
            val future = w > now() + 5 * 60_000
            // the HLC tag reaches every member of a shared list, so it is a random id of this install, never the server's device id
            // (knowing a device id was enough to sign that device out)
            val tag = store.meta(META_HLC_TAG) ?: java.util.UUID.randomUUID().toString().replace("-", "").take(16).also { store.setMeta(META_HLC_TAG, it) }
            return SyncRepo(store, api, deviceId, userId, HlcClock(tag, now, wall = if (future) now() else w, counter = if (future) 0 else c.toInt()))
        }

        const val META_CURSOR = "cursor"
        const val META_HLC = "hlc"
        const val META_HLC_TAG = "hlc_tag"
        const val META_MODULES = "modules"
        /** What this app pulls: the calendar module and links between modules came with D-098 and D-101. */
        const val MODULES = "tasks,calendar,links"
        const val BATCH = 200 // the server accepts 500 changes and 1 MB
    }
}
