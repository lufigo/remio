package cz.remio.core.notes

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

/**
 * One note document over the Hocuspocus protocol (server/src/modules/notes/ws.ts). Transport-free: bytes in through
 * [receive], bytes out through [send]. Frame: varString document name, varUint message type, payload.
 * Awareness (presence) is read and ignored for now (step 4).
 */
class HocuspocusSession(private val name: String, val doc: YrsDoc, private val send: (ByteArray) -> Unit) {
    private val lock = Any()
    private var remote = false
    private var open = false
    private val subscription = doc.observeUpdates(object : UpdateListener {
        override fun onUpdate(update: ByteArray) {
            _version.update { it + 1 }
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
    private val _saving = MutableStateFlow(false)
    /** True once the server's state has arrived (step 2). */
    val synced: StateFlow<Boolean> = _synced.asStateFlow()
    /** True while local changes are not yet acknowledged by the server ("Saving…"). */
    val saving: StateFlow<Boolean> = _saving.asStateFlow()
    /** The server's reason when it refused access; reconnecting is pointless then. */
    val denied: StateFlow<String?> = _denied.asStateFlow()

    private fun frame(type: Int) = Writer().string(name).uint(type)
    private fun publish() { _saving.value = unsynced.value > 0 }

    /** The socket opened: authenticate (the server takes the identity from the HTTP upgrade, the token field stays empty) and start the sync. */
    fun onOpen() = synchronized(lock) {
        open = true
        _synced.value = false
        _denied.value = null
        unsynced.value = 1
        publish()
        send(frame(MSG_AUTH).uint(AUTH_TOKEN).string("").toBytes())
        send(frame(MSG_SYNC).uint(SYNC_STEP1).bytes(doc.encodeStateVector()).toBytes())
    }

    fun onClosed() = synchronized(lock) {
        open = false
        _synced.value = false
        unsynced.value = 0
        publish()
    }

    fun close() { subscription.cancel(); onClosed() }

    fun receive(msg: ByteArray) = synchronized(lock) {
        if (msg.size == 1 && msg[0].toInt() == MSG_PING) { send(byteArrayOf(MSG_PONG.toByte())); return }
        val r = Reader(msg)
        if (r.string().substringBefore('\u0000') != name) return
        when (r.uint()) {
            MSG_SYNC -> when (r.uint()) {
                SYNC_STEP1 -> send(frame(MSG_SYNC).uint(SYNC_STEP2).bytes(doc.encodeDiff(r.bytes())).toBytes())
                SYNC_STEP2 -> { applyRemote(r.bytes()); _synced.value = true }
                SYNC_UPDATE -> applyRemote(r.bytes())
            }
            MSG_AUTH -> when (r.uint()) {
                AUTH_DENIED -> _denied.value = r.string()
                AUTH_TOKEN -> send(frame(MSG_AUTH).uint(AUTH_TOKEN).string("").toBytes())
            }
            MSG_SYNC_STATUS -> { if (r.int() == 1) unsynced.update { maxOf(0, it - 1) }; publish() }
            MSG_CLOSE -> _denied.value = r.string()
            // MSG_AWARENESS, MSG_QUERY_AWARENESS and stateless messages: nothing to do yet
        }
    }

    private fun applyRemote(update: ByteArray) {
        remote = true
        try { doc.applyUpdate(update) } finally { remote = false }
    }

    private companion object {
        const val MSG_SYNC = 0; const val MSG_AUTH = 2; const val MSG_SYNC_STATUS = 8; const val MSG_CLOSE = 7
        const val MSG_PING = 9; const val MSG_PONG = 10
        const val SYNC_STEP1 = 0; const val SYNC_STEP2 = 1; const val SYNC_UPDATE = 2
        const val AUTH_TOKEN = 0; const val AUTH_DENIED = 1
    }
}
