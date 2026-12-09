package cz.remio.core.notes

import cz.remio.core.net.Connection
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.util.concurrent.TimeUnit
import uniffi.yrs_bridge.YrsDoc

/**
 * Keeps one note's [doc] connected to `/notes/ws` and reconnects with a growing pause. The bearer token comes from the
 * shared client (refreshed on 401); with an `Authorization` header the server needs no `Origin`.
 */
class NoteSocket(conn: Connection, noteId: String, doc: YrsDoc, scope: CoroutineScope, me: Peer? = null, private val retryMs: Long = 1_000) {
    private val client = conn.client.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(30, TimeUnit.SECONDS).build()
    private val request = Request.Builder().url("${conn.base}notes/ws").build()
    private var socket: WebSocket? = null
    val session = HocuspocusSession(noteId, doc, me) { socket?.send(it.toByteString()) }
    private val beat = scope.launch { while (isActive) { delay(15_000); session.heartbeat() } }
    private val job: Job = scope.launch {
        var pause = retryMs
        while (isActive && session.denied.value == null) {
            val ended = CompletableDeferred<Int>()
            socket = client.newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) { session.onOpen() }
                override fun onMessage(webSocket: WebSocket, bytes: ByteString) { session.receive(bytes.toByteArray()) }
                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { ended.complete(code) }
                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { ended.complete(response?.code ?: 0) }
            })
            try {
                val code = ended.await()
                if (code == 403 || code == 404) return@launch // no access to this note: retrying cannot help
                if (session.synced.value) pause = retryMs
            } finally {
                socket?.cancel()
                socket = null
                session.onClosed()
            }
            delay(pause)
            pause = (pause * 2).coerceAtMost(30_000)
        }
    }

    fun close() { beat.cancel(); job.cancel(); session.close() }
}
