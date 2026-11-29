package cz.remio.core

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException

class ApiAuthTest {
    private class Tokens : TokenStore { override var access: String? = "old"; override var refresh: String? = "r1" }

    private fun pullOk() = MockResponse.Builder().addHeader("content-type", "application/json").body("""{"records":[],"next_cursor":0,"has_more":false}""").build()
    private fun unauthorized() = MockResponse.Builder().code(401).body("{}").build()

    /** One pull that is answered 401, then the scripted refresh answer, then (if given) the answer to the retried pull. */
    private fun run(refresh: MockResponse, afterRefresh: MockResponse? = null) = runBlocking {
        MockWebServer().use { srv ->
            srv.enqueue(unauthorized()); srv.enqueue(refresh); afterRefresh?.let(srv::enqueue)
            srv.start()
            val tokens = Tokens()
            var lost = false
            val api = ApiFactory.create(srv.url("/").toString().trimEnd('/'), tokens, { lost = true })
            lastResult = runCatching { api.pull(0) }; lastTokens = tokens; lastLost = lost
        }
    }

    private var lastResult: Result<*>? = null
    private var lastTokens: Tokens? = null
    private var lastLost = false

    @Test fun refreshedTokensAreStoredTogetherAndTheRequestIsRetried() {
        run(MockResponse.Builder().addHeader("content-type", "application/json").body("""{"access_token":"new","refresh_token":"r2","expires_in":900}""").build(), pullOk())
        assertTrue(lastResult!!.isSuccess)
        assertEquals("new", lastTokens!!.access); assertEquals("r2", lastTokens!!.refresh)
        assertFalse(lastLost)
    }

    @Test fun aRefusedRefreshTokenEndsTheSession() {
        run(MockResponse.Builder().code(401).body("{}").build())
        assertTrue(lastLost); assertNull(lastTokens!!.access); assertNull(lastTokens!!.refresh)
        assertThrows(HttpException::class.java) { lastResult!!.getOrThrow() }
    }

    @Test fun aRateLimitedOrBrokenRefreshDoesNotLogTheUserOut() {
        for (resp in listOf(MockResponse.Builder().code(429).body("{}").build(), MockResponse.Builder().code(404).build(), MockResponse.Builder().body("not json").build())) {
            run(resp)
            assertFalse(lastLost); assertEquals("r1", lastTokens!!.refresh) // still signed in, the next request can try again
        }
    }
}
