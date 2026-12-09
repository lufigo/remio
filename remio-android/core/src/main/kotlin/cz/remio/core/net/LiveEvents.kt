package cz.remio.core.net

import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.isActive
import kotlinx.coroutines.currentCoroutineContext
import okhttp3.Request
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import java.io.IOException
import java.util.concurrent.TimeUnit

/** One SSE connection (SYNC.md): every event of `type` (`seq` for tasks, `notes` for the notes tree) is a hint to pull. Ends when the server closes the stream (token expiry) or fails. */
fun liveEvents(conn: Connection, type: String = "seq"): Flow<Unit> = callbackFlow {
    val client = conn.client.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).build() // the stream stays open, pings keep proxies awake
    val req = Request.Builder().url("${conn.base}sync/events").header("Accept", "text/event-stream").build()
    val source = EventSources.createFactory(client).newEventSource(req, object : EventSourceListener() {
        override fun onEvent(eventSource: EventSource, id: String?, t: String?, data: String) { if (t == type) trySend(Unit) }
        override fun onClosed(eventSource: EventSource) { close() }
        override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) { close(t ?: IOException("sse ${response?.code}")) }
    })
    awaitClose { source.cancel() }
}

/** Keeps a live connection while the caller is active: runs [onHint] for every event and reconnects after a pause. */
suspend fun runLiveSync(conn: Connection, retryMs: Long = 5_000, type: String = "seq", onHint: suspend () -> Unit) {
    while (currentCoroutineContext().isActive) {
        try { liveEvents(conn, type).collect { onHint() } }
        catch (e: kotlinx.coroutines.CancellationException) { throw e }
        catch (_: Exception) { /* offline, refused or a failed sync: try again below, the loop must not die */ }
        delay(retryMs)
    }
}
