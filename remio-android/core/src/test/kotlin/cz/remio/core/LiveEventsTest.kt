package cz.remio.core

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import cz.remio.core.net.liveEvents
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveEventsTest {
    private val tokens = object : TokenStore { override var access: String? = "tok"; override var refresh: String? = "r" }

    @Test fun everySeqEventIsAHintAndPingsAreIgnored() = runBlocking {
        MockWebServer().use { srv ->
            srv.enqueue(MockResponse.Builder().addHeader("content-type", "text/event-stream")
                .body("retry: 5000\n\n: ping\n\nevent: seq\ndata: {\"seq\":3}\n\nevent: seq\ndata: {\"seq\":4}\n\n").build())
            srv.start()
            val conn = ApiFactory.connect(srv.url("/").toString().trimEnd('/'), tokens, {})
            val hints = withTimeout(5_000) { liveEvents(conn).toList() } // the server closes after the body, so the flow ends
            assertEquals(2, hints.size)
            val req = srv.takeRequest()
            assertEquals("/api/v1/sync/events", req.url.encodedPath)
            assertEquals("Bearer tok", req.headers["Authorization"])
        }
    }
}
