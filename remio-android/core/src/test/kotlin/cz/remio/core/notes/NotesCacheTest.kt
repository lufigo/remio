package cz.remio.core.notes

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import uniffi.yrs_bridge.YrsDoc

private const val NOTE = "01890000-0000-7000-8000-0000000000aa"

class MemNotesCache : NotesCache {
    var tree: String? = null; var trash: String? = null
    val docs = HashMap<String, CachedDoc>()
    override suspend fun tree() = tree
    override suspend fun trash() = trash
    override suspend fun putTree(tree: String, trash: String) { this.tree = tree; this.trash = trash }
    override suspend fun doc(id: String) = docs[id]
    override suspend fun putDoc(doc: CachedDoc) { docs[doc.id] = doc }
    override suspend fun docMetas() = docs.values.map { DocMeta(it.id, it.dirty, it.openedAt) }
    override suspend fun deleteDocs(ids: List<String>) { ids.forEach(docs::remove) }
}

class NotesCacheTest {
    private val tokens = object : TokenStore { override var access: String? = "t"; override var refresh: String? = "r" }
    private val treeJson = """{"collections":[{"id":"c","name":"A","position":"a0","role":"owner"}],"nodes":[{"id":"n1","collection_id":"c","kind":"note","title":"One","position":"a0"}]}"""

    private fun api(srv: MockWebServer) = NotesApi(ApiFactory.connect(srv.url("/").toString().trimEnd('/'), tokens, {}))
    private fun ok(b: String) = MockResponse.Builder().code(200).addHeader("content-type", "application/json").body(b).build()

    @Test fun treeIsSavedAndShownAgainWithoutAConnection() = runBlocking {
        val cache = MemNotesCache()
        MockWebServer().use { srv ->
            srv.dispatcher = object : mockwebserver3.Dispatcher() {
                override fun dispatch(request: mockwebserver3.RecordedRequest) = ok(if (request.url.encodedPath.endsWith("/tree")) treeJson else """{"collections":[],"nodes":[]}""")
            }
            srv.start()
            val s = NotesStore(api(srv), cache); s.refresh()
            assertFalse(s.offline.value)
            assertNotNull(cache.tree)
        }
        // a new session with the server gone: the saved copy is shown, no error toast, the offline flag is on
        val dead = MockWebServer().apply { start() }.also { it.close() }
        val s2 = NotesStore(api(dead), cache); s2.refresh()
        assertEquals("One", s2.tree.value!!.node("n1")!!.title)
        assertTrue(s2.offline.value)
        assertNull(s2.error.value)
    }

    @Test fun withoutACopyOfflineIsAnError() = runBlocking {
        val dead = MockWebServer().apply { start() }.also { it.close() }
        val s = NotesStore(api(dead), MemNotesCache()); s.refresh()
        assertNull(s.tree.value)
        assertEquals("network", s.error.value)
    }

    @Test fun evictsLeastRecentlyOpenedButNeverUnsyncedNotes() {
        val metas = listOf(DocMeta("old-dirty", true, 1), DocMeta("old", false, 2), DocMeta("mid", false, 3), DocMeta("new", false, 4))
        assertEquals(listOf("old"), evictions(metas, 2)) // beyond 2: "old-dirty" and "old", the dirty one stays
        assertEquals(emptyList<String>(), evictions(metas, 4))
    }

    private fun edited(): YrsDoc = YrsDoc().also { it.insertElement("default", emptyList(), 0u, "paragraph", emptyList()); it.insertTextNode("default", listOf(0u), 0u) ; it.textInsert("default", listOf(0u, 0u), 0u, "hi", emptyList()) }

    @Test fun editsMadeOfflineSurviveARestartAndReachTheServerLater() = runBlocking {
        val cache = MemNotesCache()
        // first session: synced with the server's state once, then an edit while offline, saved on close
        val server = YrsDoc().also { it.applyUpdate(edited().encodeState()) }
        val doc1 = YrsDoc()
        val s1 = HocuspocusSession(NOTE, doc1) { }
        val p1 = NoteDocPersister(cache, NOTE, s1) { 10 }
        cache.putDoc(CachedDoc(NOTE, server.encodeState(), false, 5)) // the state of an earlier synced session
        assertTrue(p1.load())
        assertFalse(cache.docs.getValue(NOTE).dirty)
        doc1.textInsert("default", listOf(0u, 0u), 2u, " there", emptyList())
        assertTrue(s1.dirty.value)
        p1.flush()
        assertTrue(cache.docs.getValue(NOTE).dirty)

        // process restart: a fresh document gets the saved state before it connects
        val doc2 = YrsDoc()
        lateinit var s2: HocuspocusSession
        val srvAnswers = ServerStub(server)
        s2 = HocuspocusSession(NOTE, doc2) { out -> srvAnswers.answer(out) { s2.receive(it) } }
        val p2 = NoteDocPersister(cache, NOTE, s2) { 20 }
        assertTrue(p2.load())
        assertTrue(doc2.fragmentJson("default").contains("hi there"))
        assertTrue(s2.dirty.value)
        s2.onOpen() // handshake: the server gets the diff
        assertTrue(server.fragmentJson("default").contains("hi there"))
        assertFalse(s2.dirty.value) // acknowledged
        p2.flush()
        assertFalse(cache.docs.getValue(NOTE).dirty)
        assertEquals(20L, cache.docs.getValue(NOTE).openedAt)
    }

    @Test fun anEmptyShellIsNeverSaved() = runBlocking {
        val cache = MemNotesCache()
        val s = HocuspocusSession(NOTE, YrsDoc()) { }
        NoteDocPersister(cache, NOTE, s).flush()
        assertTrue(cache.docs.isEmpty())
    }
}

/** The server half of the handshake, as in HocuspocusTest. */
private class ServerStub(val doc: YrsDoc) {
    fun answer(msg: ByteArray, reply: (ByteArray) -> Unit) {
        val r = Reader(msg); r.string()
        val frame = { type: Int -> Writer().string(NOTE).uint(type) }
        if (r.uint() == 0) when (r.uint()) {
            0 -> { reply(frame(0).uint(1).bytes(doc.encodeDiff(r.bytes())).toBytes()); reply(frame(0).uint(0).bytes(doc.encodeStateVector()).toBytes()) }
            1, 2 -> { doc.applyUpdate(r.bytes()); reply(frame(8).uint(1).toBytes()) }
        }
    }
}
