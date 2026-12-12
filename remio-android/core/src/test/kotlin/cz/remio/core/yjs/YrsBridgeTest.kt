package cz.remio.core.yjs

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import uniffi.yrs_bridge.AttrKv
import uniffi.yrs_bridge.UpdateListener
import uniffi.yrs_bridge.YrsDoc
import uniffi.yrs_bridge.YrsException

/** Smoke test of the UniFFI bindings against a document written by real Yjs (vector from yrs-bridge/tests). */
class YrsBridgeTest {
    private val vector = Json.parseToJsonElement(
        java.io.File("../../yrs-bridge/tests/vector1.json").readText(),
    ).jsonObject
    private fun hex(key: String) = vector.getValue(key).jsonPrimitive.content.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    private fun tree(d: YrsDoc): JsonArray = Json.parseToJsonElement(d.fragmentJson("default")).jsonArray

    @Test
    fun readsDocumentWrittenByYjs() {
        val d = YrsDoc()
        d.applyUpdate(hex("update"))
        val t = tree(d)
        assertEquals("heading", t[0].jsonObject["tag"]!!.jsonPrimitive.content)
        assertEquals("Title", t[0].jsonObject["children"]!!.jsonArray[0].jsonObject["runs"]!!.jsonArray[0].jsonObject["text"]!!.jsonPrimitive.content)
        val taskItem = t[2].jsonObject["children"]!!.jsonArray[0].jsonObject["attrs"] as JsonObject
        assertTrue(taskItem["checked"]!!.jsonPrimitive.boolean)
    }

    @Test
    fun localEditsReachListenerAndConverge() {
        val a = YrsDoc()
        a.applyUpdate(hex("update"))
        val seen = mutableListOf<ByteArray>()
        val sub = a.observeUpdates(object : UpdateListener {
            override fun onUpdate(update: ByteArray) { seen += update }
        })
        a.textInsert("default", listOf(0u, 0u), 5u, "!", emptyList())
        a.insertElement("default", emptyList(), 1u, "paragraph", listOf(AttrKv("align", "\"left\"")))
        assertEquals(2, seen.size)

        val b = YrsDoc()
        b.applyUpdate(hex("update"))
        seen.forEach { b.applyUpdate(it) }
        assertEquals(tree(a), tree(b))
        sub.cancel()
        a.textInsert("default", listOf(0u, 0u), 0u, "x", emptyList())
        assertEquals(2, seen.size)
    }

    @Test
    fun badInputIsAnException() {
        val d = YrsDoc()
        assertTrue(runCatching { d.applyUpdate(byteArrayOf(-1, -1, -1)) }.exceptionOrNull() is YrsException)
        assertTrue(runCatching { d.textInsert("default", listOf(3u), 0u, "x", emptyList()) }.exceptionOrNull() is YrsException)
    }
}
