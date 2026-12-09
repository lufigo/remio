package cz.remio.core.notes

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import uniffi.yrs_bridge.YrsDoc

/** Against a real Hocuspocus 4 server: start tools/hocuspocus-dev-server.mjs and set REMIO_HOCUS_DEV=http://localhost:1234. */
class HocuspocusLiveTest {
    @Test fun syncsWithRealHocuspocus() = runBlocking<Unit> {
        val url = System.getenv("REMIO_HOCUS_DEV")
        assumeTrue(url != null)
        val tokens = object : TokenStore { override var access: String? = "tok"; override var refresh: String? = "r" }
        val conn = ApiFactory.connect(url!!, tokens, {})
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val doc = YrsDoc()
        val socket = NoteSocket(conn, "01890000-0000-7000-8000-0000000000aa", doc, scope)
        withTimeout(10_000) { while (!socket.session.synced.value) delay(20) }
        assertTrue(doc.fragmentJson("default").contains("Title"))
        doc.textInsert("default", listOf(0u, 0u), 5u, " from Android", emptyList())
        withTimeout(10_000) { while (socket.session.saving.value) delay(20) } // acknowledged by the real server
        delay(500)
        socket.close()
        scope.coroutineContext[kotlinx.coroutines.Job]?.cancel()
    }
}
