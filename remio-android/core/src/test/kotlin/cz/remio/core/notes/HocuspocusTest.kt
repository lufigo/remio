package cz.remio.core.notes

import cz.remio.core.net.ApiFactory
import cz.remio.core.net.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import uniffi.yrs_bridge.YrsDoc

private const val NOTE = "01890000-0000-7000-8000-0000000000aa"

/** Plays the server side of the protocol with a Yrs document, the way Hocuspocus does it. */
private class FakeHocuspocus(val doc: YrsDoc = YrsDoc()) {
    val received = mutableListOf<List<Int>>()
    fun answer(msg: ByteArray, reply: (ByteArray) -> Unit) {
        received += listOf(Reader(msg).let { r -> r.string(); r.uint() })
        val r = Reader(msg)
        r.string()
        val frame = { type: Int -> Writer().string(NOTE).uint(type) }
        when (r.uint()) {
            0 -> when (r.uint()) {
                0 -> { // step 1: answer with step 2 and ask for the client's state
                    reply(frame(0).uint(1).bytes(doc.encodeDiff(r.bytes())).toBytes())
                    reply(frame(0).uint(0).bytes(doc.encodeStateVector()).toBytes())
                }
                1, 2 -> { doc.applyUpdate(r.bytes()); reply(frame(8).uint(1).toBytes()) }
            }
        }
    }
}

class HocuspocusTest {
    private fun hex(key: String) = Json.parseToJsonElement(java.io.File("../../yrs-bridge/tests/vector1.json").readText())
        .jsonObject.getValue(key).jsonPrimitive.content.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test fun varintsMatchLib0() {
        assertEquals(listOf<Byte>(0xAC.toByte(), 0x02), Writer().uint(300).toBytes().toList())
        assertEquals(300, Reader(Writer().uint(300).toBytes()).uint())
        assertEquals("čau", Reader(Writer().string("čau").toBytes()).string())
        assertEquals(1, Reader(byteArrayOf(1)).int())
        assertEquals(-1, Reader(byteArrayOf(0x41)).int())
        assertEquals(64, Reader(byteArrayOf(0x80.toByte(), 0x01)).int())
    }

    @Test fun handshakeThenEditsReachTheServerAndAreAcknowledged() {
        val server = FakeHocuspocus().also { it.doc.applyUpdate(hex("update")) }
        val doc = YrsDoc()
        lateinit var session: HocuspocusSession
        session = HocuspocusSession(NOTE, doc) { out -> server.answer(out) { session.receive(it) } }
        session.onOpen()

        assertTrue(session.synced.value)
        assertEquals(server.doc.fragmentJson("default"), doc.fragmentJson("default"))
        assertFalse(session.saving.value) // the step 2 we sent was acknowledged

        doc.textInsert("default", listOf(0u, 0u), 5u, "!", emptyList())
        assertEquals(server.doc.fragmentJson("default"), doc.fragmentJson("default"))
        assertTrue(server.doc.fragmentJson("default").contains("Title!"))
        assertFalse(session.saving.value)
    }

    private fun awarenessFrame(id: Int, state: String) = Writer().string(NOTE).uint(1).bytes(Writer().uint(1).uint(id).uint(1).string(state).toBytes()).toBytes()

    @Test fun presenceComesAndGoesAndWeAnnounceOurselves() {
        var t = 0L
        val sent = mutableListOf<ByteArray>()
        val session = HocuspocusSession(NOTE, YrsDoc(), Peer("Me", "#fff"), { t }) { sent += it }
        session.onOpen()
        assertTrue(sent.any { String(it).contains("\"name\":\"Me\"") }) // announced after the handshake
        session.receive(awarenessFrame(7, """{"user":{"name":"Jana","color":"#f00"}}"""))
        session.receive(awarenessFrame(8, """{"user":{"name":"Jana","color":"#f00"}}""")) // a second window of the same person
        session.receive(awarenessFrame(9, """{"cursor":null}""")) // no user: not a person to show
        assertEquals(listOf(Peer("Jana", "#f00")), session.peers.value)
        sent.clear()
        session.receive(Writer().string(NOTE).uint(3).toBytes()) // query awareness: answer with ours
        assertEquals(1, sent.size)
        t = 31_000; session.heartbeat() // quiet for 30 s: gone
        assertTrue(session.peers.value.isEmpty())
        session.receive(awarenessFrame(7, """{"user":{"name":"Jana"}}"""))
        session.receive(awarenessFrame(7, "null"))
        assertTrue(session.peers.value.isEmpty())
        sent.clear(); session.close()
        assertTrue(String(sent.single()).endsWith("null")) // leaving
    }

    @Test fun remoteUpdatesAreNotEchoedBack() {
        val server = FakeHocuspocus()
        val doc = YrsDoc()
        lateinit var session: HocuspocusSession
        val sent = mutableListOf<ByteArray>()
        session = HocuspocusSession(NOTE, doc) { out -> sent += out; server.answer(out) { session.receive(it) } }
        session.onOpen()
        val before = sent.size
        val w = YrsDoc().also { it.applyUpdate(hex("update")) }
        session.receive(Writer().string(NOTE).uint(0).uint(2).bytes(w.encodeState()).toBytes())
        assertEquals(before, sent.size)
        assertTrue(doc.fragmentJson("default").contains("Title"))
    }

    @Test fun pingIsAnsweredAndForeignDocumentsIgnored() {
        val sent = mutableListOf<ByteArray>()
        val session = HocuspocusSession(NOTE, YrsDoc()) { sent += it }
        session.receive(byteArrayOf(9))
        assertEquals(listOf<Byte>(10), sent.single().toList())
        session.receive(Writer().string("other").uint(0).uint(2).bytes(byteArrayOf(0, 0)).toBytes())
        assertEquals(1, sent.size)
    }

    @Test fun permissionDeniedIsRemembered() {
        val session = HocuspocusSession(NOTE, YrsDoc()) {}
        session.receive(Writer().string(NOTE).uint(2).uint(1).string("forbidden").toBytes())
        assertEquals("forbidden", session.denied.value)
    }

    @Test fun socketConnectsWithBearerTokenAndSyncsOverRealWebSocket() = runBlocking {
        val server = FakeHocuspocus().also { it.doc.applyUpdate(hex("update")) }
        MockWebServer().use { web ->
            var auth: String? = null
            web.enqueue(MockResponse.Builder().webSocketUpgrade(object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) { auth = response.request.header("Authorization") }
                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    server.answer(bytes.toByteArray()) { webSocket.send(it.toByteString()) }
                }
            }).build())
            web.start()
            val tokens = object : TokenStore { override var access: String? = "tok"; override var refresh: String? = "r" }
            val conn = ApiFactory.connect(web.url("/").toString().trimEnd('/'), tokens, {})
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
            val doc = YrsDoc()
            val socket = NoteSocket(conn, NOTE, doc, scope)
            withTimeout(10_000) { while (!socket.session.synced.value) delay(20) }
            assertTrue(doc.fragmentJson("default").contains("Title"))
            doc.textInsert("default", listOf(0u, 0u), 0u, "A", emptyList())
            withTimeout(10_000) { while (!server.doc.fragmentJson("default").contains("ATitle")) delay(20) }
            socket.close()
            scope.coroutineContext[kotlinx.coroutines.Job]?.cancel()
            assertEquals("Bearer tok", auth)
        }
    }
}
