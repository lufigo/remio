package cz.remio.core.notes

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class NotesApiTest {
    private val tokens = object : TokenStore { override var access: String? = "tok"; override var refresh: String? = "r" }
    private fun api(srv: MockWebServer) = NotesApi(ApiFactory.connect(srv.url("/").toString().trimEnd('/'), tokens, {}))
    private fun json(body: String, code: Int = 200) = MockResponse.Builder().code(code).addHeader("content-type", "application/json").body(body).build()

    @Test fun treeDecodesAndSendsTheBearerToken() = runBlocking {
        MockWebServer().use { srv ->
            srv.enqueue(json("""{"collections":[{"id":"c1","name":"A","position":"a0","role":"editor","future":1}],"nodes":[{"id":"n1","collection_id":"c1","parent_id":null,"kind":"note","title":"T","position":"a0","template":true}],"shared":[{"id":"s","title":"S","role":"viewer","shared_by":"Jana"}],"embeds":false}"""))
            srv.start()
            val t = api(srv).tree()
            assertEquals("Bearer tok", srv.takeRequest().headers["Authorization"])
            assertTrue(t.collections.single().canEdit && !t.collections.single().isOwner)
            assertTrue(t.nodes.single().template && t.nodes.single().isNote)
            assertEquals("Jana", t.shared.single().sharedBy)
            assertEquals(false, t.embeds)
        }
    }

    @Test fun serverErrorsCarryStatusAndCode() = runBlocking {
        MockWebServer().use { srv ->
            srv.enqueue(json("""{"code":"cycle","message":"x"}""", 409))
            srv.start()
            try { api(srv).patchNode("n", kotlinx.serialization.json.JsonObject(emptyMap())); fail() } catch (e: NotesException) { assertEquals(409, e.status); assertEquals("cycle", e.code) }
        }
    }

    @Test fun anIdWithDotsNeverReachesTheNetwork() = runBlocking {
        MockWebServer().use { srv ->
            srv.start()
            val a = api(srv)
            for (bad in listOf("../files/x", "a/../../b", "a b", "x/%2e%2e")) {
                try { a.fileBytes(bad); fail(bad) } catch (e: NotesException) { assertEquals("bad_id", e.code) }
            }
            assertEquals(0, srv.requestCount)
            assertTrue(UUID_FORMAT.matches("0190aaaa-0000-7000-8000-000000000001") && !UUID_FORMAT.matches("../../x"))
        }
    }

    @Test fun requestsHaveTheDocumentedShape() = runBlocking {
        MockWebServer().use { srv ->
            repeat(5) { srv.enqueue(MockResponse.Builder().code(201).body("""{"id":"i","token":"t","path":"/p/t","name":"a","kind":"image","size":2}""").build()) }
            srv.start()
            val a = api(srv)
            a.createNode("n", "c", null, "note", "Hi", "a0")
            val r1 = srv.takeRequest()
            assertEquals("/api/v1/notes/nodes", r1.url.encodedPath)
            assertTrue(r1.body!!.utf8().let { "\"parent_id\":null" in it && "\"kind\":\"note\"" in it })
            a.createLink("n", "secret12", null)
            assertTrue(srv.takeRequest().body!!.utf8().contains("\"password\":\"secret12\""))
            a.uploadFile("n", "a b.png", byteArrayOf(1, 2))
            val r3 = srv.takeRequest()
            assertEquals("/api/v1/notes/nodes/n/files?name=a+b.png", r3.url.encodedPath + "?" + r3.url.encodedQuery)
            assertEquals("application/octet-stream", r3.headers["Content-Type"])
            a.setRole(true, "c", "u", "editor")
            val r4 = srv.takeRequest()
            assertEquals("PUT", r4.method); assertEquals("/api/v1/notes/collections/c/members/u", r4.url.encodedPath)
            a.restoreNode("n")
            assertEquals("POST", srv.takeRequest().method)
        }
    }
}
