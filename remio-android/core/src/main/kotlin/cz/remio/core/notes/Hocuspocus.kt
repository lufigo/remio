package cz.remio.core.notes

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import uniffi.yrs_bridge.UpdateListener
import uniffi.yrs_bridge.YrsDoc

/** lib0 varint framing, the wire format of Yjs and Hocuspocus. */
internal class Writer {
    private val out = java.io.ByteArrayOutputStream()
    fun uint(value: Int) = apply {
        var v = value
        while (v > 0x7f) { out.write((v and 0x7f) or 0x80); v = v ushr 7 }
        out.write(v)
    }
    fun bytes(b: ByteArray) = apply { uint(b.size); out.write(b) }
    fun string(s: String) = bytes(s.toByteArray(Charsets.UTF_8))
    fun toBytes(): ByteArray = out.toByteArray()
}

internal class Reader(private val b: ByteArray) {
    private var i = 0
    fun uint(): Int {
        var result = 0
        var shift = 0
        while (true) {
            val x = b[i++].toInt() and 0xff
            result = result or ((x and 0x7f) shl shift)
            if (x < 0x80) return result
            shift += 7
        }
    }
    /** lib0 signed varint: bit 6 of the first byte is the sign. */
    fun int(): Int {
        var x = b[i++].toInt() and 0xff
        var result = x and 0x3f
        val negative = x and 0x40 != 0
        var shift = 6
        while (x and 0x80 != 0) {
            x = b[i++].toInt() and 0xff
            result = result or ((x and 0x7f) shl shift)
            shift += 7
        }
        return if (negative) -result else result
    }
    fun bytes(): ByteArray { val n = uint(); return b.copyOfRange(i, i + n).also { i += n } }
    fun string(): String = String(bytes(), Charsets.UTF_8)
}

/** Someone with a note open: their display name and the cursor colour they announce. */
data class Peer(val name: String, val color: String = "")

/**
 * One note document over the Hocuspocus protocol (server/src/modules/notes/ws.ts). Transport-free: bytes in through
 * [receive], bytes out through [send]. Frame: varString document name, varUint message type, payload.
 * Awareness (presence): who else has the note open, from their `user` state; [me] is announced the same way.
 */
class HocuspocusSession(
    private val name: String, val doc: YrsDoc, private val me: Peer? = null, private val now: () -> Long = System::currentTimeMillis, private val send: (ByteArray) -> Unit,
) {
    private val clientId = (1..Int.MAX_VALUE).random()
    private var clock = 0
    private val seen = HashMap<Int, Pair<Peer, Long>>()
    private val _peers = MutableStateFlow<List<Peer>>(emptyList())
    /** Other people who have the note open right now (one entry per name). */
    val peers: StateFlow<List<Peer>> = _peers.asStateFlow()

    private val lock = Any()
    private var remote = false
    private var open = false
    private val subscription = doc.observeUpdates(object : UpdateListener {
        override fun onUpdate(update: ByteArray) {
            _version.update { it + 1 }
            if (!remote) _dirty.value = true
            if (remote || !open) return // remote updates are not echoed, and edits made offline travel in the handshake
            unsynced.update { it + 1 }
            publish()
            send(frame(MSG_SYNC).uint(SYNC_UPDATE).bytes(update).toBytes())
        }
    })

    private val _synced = MutableStateFlow(false)
    private val _version = MutableStateFlow(0L)
    /** Counts every change of the document, local or remote: the editor draws again when it moves. */
    val version: StateFlow<Long> = _version.asStateFlow()
    private val unsynced = MutableStateFlow(0)
    private val _denied = MutableStateFlow<String?>(null)
    private val _dirty = MutableStateFlow(false)
    /** True while local edits may not be on the server yet, also when offline: the cache keeps such a note until it is clean. */
    val dirty: StateFlow<Boolean> = _dirty.asStateFlow()
    private val _saving = MutableStateFlow(false)
    /** True once the server's state has arrived (step 2). */
    val synced: StateFlow<Boolean> = _synced.asStateFlow()
    /** True while local changes are not yet acknowledged by the server ("Saving…"). */
    val saving: StateFlow<Boolean> = _saving.asStateFlow()
    /** The server's reason when it refused access; reconnecting is pointless then. */
    val denied: StateFlow<String?> = _denied.asStateFlow()

    private fun frame(type: Int) = Writer().string(name).uint(type)
    private fun publish() {
        _saving.value = unsynced.value > 0
        if (open && _synced.value && unsynced.value == 0) _dirty.value = false
    }

    /** Puts a state saved earlier into the document before connecting; [dirty] says whether it held edits the server never acknowledged. */
    fun restore(state: ByteArray, dirty: Boolean) = synchronized(lock) {
        if (open) doc.applyUpdate(state) // already connected: the saved edits go out as an ordinary update
        else { applyRemote(state); _dirty.value = dirty }
    }

    /** The socket opened: authenticate (the server takes the identity from the HTTP upgrade, the token field stays empty) and start the sync. */
    fun onOpen() = synchronized(lock) {
        open = true
        _synced.value = false
        _denied.value = null
        unsynced.value = 1
        publish()
        send(frame(MSG_AUTH).uint(AUTH_TOKEN).string("").toBytes())
        send(frame(MSG_SYNC).uint(SYNC_STEP1).bytes(doc.encodeStateVector()).toBytes())
        announce()
    }

    private fun awareness(state: String) = frame(MSG_AWARENESS).bytes(Writer().uint(1).uint(clientId).uint(++clock).string(state).toBytes()).toBytes()
    private fun announce() { if (me != null && open) send(awareness("""{"user":{"name":${JsonPrimitive(me.name)},"color":${JsonPrimitive(me.color)}}}""")) }

    /** Called every ~15 s while connected: repeats our state (peers drop it after 30 s of silence) and forgets peers that went quiet. */
    fun heartbeat() = synchronized(lock) {
        announce()
        if (seen.values.removeAll { now() - it.second > AWARENESS_TIMEOUT_MS }) publishPeers()
    }
    private fun publishPeers() { _peers.value = seen.values.map { it.first }.distinctBy { it.name }.sortedBy { it.name } }
    private fun readAwareness(payload: ByteArray) {
        val r = Reader(payload)
        repeat(r.uint()) {
            val id = r.uint(); r.uint(); val state = r.string()
            val user = runCatching { (Json.parseToJsonElement(state) as? JsonObject)?.get("user") as? JsonObject }.getOrNull()
            val name = (user?.get("name") as? JsonPrimitive)?.content
            if (id == clientId) return@repeat
            if (name == null) seen.remove(id) else seen[id] = Peer(name, (user["color"] as? JsonPrimitive)?.content ?: "") to now()
        }
        publishPeers()
    }

    fun onClosed() = synchronized(lock) {
        open = false
        seen.clear(); publishPeers()
        _synced.value = false
        unsynced.value = 0
        publish()
    }

    fun close() {
        if (open && me != null) send(awareness("null")) // leaves the others' list at once
        subscription.cancel(); onClosed()
    }

    fun receive(msg: ByteArray) = synchronized(lock) {
        if (msg.size == 1 && msg[0].toInt() == MSG_PING) { send(byteArrayOf(MSG_PONG.toByte())); return }
        val r = Reader(msg)
        if (r.string().substringBefore('\u0000') != name) return
        when (r.uint()) {
            MSG_SYNC -> when (r.uint()) {
                SYNC_STEP1 -> send(frame(MSG_SYNC).uint(SYNC_STEP2).bytes(doc.encodeDiff(r.bytes())).toBytes())
                SYNC_STEP2 -> { applyRemote(r.bytes()); _synced.value = true; publish() }
                SYNC_UPDATE -> applyRemote(r.bytes())
            }
            MSG_AUTH -> when (r.uint()) {
                AUTH_DENIED -> _denied.value = r.string()
                AUTH_TOKEN -> send(frame(MSG_AUTH).uint(AUTH_TOKEN).string("").toBytes())
            }
            MSG_SYNC_STATUS -> { if (r.int() == 1) unsynced.update { maxOf(0, it - 1) }; publish() }
            MSG_CLOSE -> _denied.value = r.string()
            MSG_AWARENESS -> readAwareness(r.bytes())
            MSG_QUERY_AWARENESS -> announce()
        }
    }

    private fun applyRemote(update: ByteArray) {
        remote = true
        try { doc.applyUpdate(update) } finally { remote = false }
    }

    private companion object {
        const val MSG_SYNC = 0; const val MSG_AWARENESS = 1; const val MSG_QUERY_AWARENESS = 3; const val AWARENESS_TIMEOUT_MS = 30_000L; const val MSG_AUTH = 2; const val MSG_SYNC_STATUS = 8; const val MSG_CLOSE = 7
        const val MSG_PING = 9; const val MSG_PONG = 10
        const val SYNC_STEP1 = 0; const val SYNC_STEP2 = 1; const val SYNC_UPDATE = 2
        const val AUTH_TOKEN = 0; const val AUTH_DENIED = 1
    }
}
