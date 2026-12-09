package cz.remio.core.notes

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import kotlinx.coroutines.runBlocking
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotesStoreTest {
    private val tokens = object : TokenStore { override var access: String? = "t"; override var refresh: String? = "r" }
    private val treeJson = """{"collections":[{"id":"c","name":"A","position":"a0","role":"owner"}],"nodes":[{"id":"n1","collection_id":"c","kind":"note","title":"One","position":"a0"}]}"""
    private val log = mutableListOf<String>()
    private var refuse: String? = null

    private fun server() = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val key = "${request.method} ${request.url.encodedPath.removePrefix("/api/v1/notes")}"
                log += key + (request.body?.utf8()?.takeIf { it.isNotEmpty() }?.let { " $it" } ?: "")
                fun j(code: Int, b: String) = MockResponse.Builder().code(code).addHeader("content-type", "application/json").body(b).build()
                return when {
                    key == "GET /tree" -> j(200, treeJson)
                    key == "GET /trash" -> j(200, """{"collections":[],"nodes":[]}""")
                    refuse != null -> j(409, """{"code":"$refuse","message":"x"}""")
                    else -> j(201, "{}")
                }
            }
        }
        start()
    }
    private fun store(srv: MockWebServer) = NotesStore(NotesApi(ApiFactory.connect(srv.url("/").toString().trimEnd('/'), tokens, {})))

    @Test fun createPlacesAtTheEndAndReloads() = runBlocking {
        server().use { srv ->
            val s = store(srv); s.refresh()
            val id = s.create("c", null, "note", "New")
            assertNotNull(id)
            val post = log.first { it.startsWith("POST /nodes") }
            assertTrue(post.contains("\"id\":\"$id\"") && post.contains("\"parent_id\":null"))
            assertEquals("GET /tree", log.last { it.startsWith("GET") && "trash" !in it })
            assertEquals(1, s.tree.value!!.kids("c", null).size) // reloaded from the server's state
        }
    }

    @Test fun refusalSurfacesTheCodeAndReturnsNull() = runBlocking {
        server().use { srv ->
            val s = store(srv); s.refresh()
            refuse = "parent_trashed"
            assertFalse(s.restoreNode("n1"))
            assertEquals("parent_trashed", s.error.value)
            s.clearError(); assertNull(s.error.value)
            assertNull(s.create("c", "gone", "note", "x"))
        }
    }

    @Test fun moveToAnotherCollectionSendsItAndOwnerOnlyFieldsStayOutOtherwise() = runBlocking {
        server().use { srv ->
            val s = store(srv); s.refresh()
            val n = s.tree.value!!.node("n1")!!
            s.move(n, "c", null)
            assertFalse(log.last { it.startsWith("PATCH") }.contains("collection_id"))
            s.move(n, "other", null)
            assertTrue(log.last { it.startsWith("PATCH") }.contains("\"collection_id\":\"other\""))
        }
    }
}
