package cz.remio.core.notes

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import uniffi.yrs_bridge.YrsDoc

/** The document of yrs-bridge/tests/vector1.json: heading, "Hello **bold** and link", task list "Buy milk", "See " + noteLink. */
class NoteOpsTest {
    private val vector = Json.parseToJsonElement(java.io.File("../../yrs-bridge/tests/vector1.json").readText()).jsonObject
    private fun fresh(): Pair<YrsDoc, NoteOps> {
        val d = YrsDoc()
        d.applyUpdate(vector.getValue("update").jsonPrimitive.content.chunked(2).map { it.toInt(16).toByte() }.toByteArray())
        return d to NoteOps(d)
    }
    private fun block(ops: NoteOps, path: List<Int>): Pair<List<XNode>, Inline> {
        val t = ops.tree()
        return t to inlineOf(t.at(path) as XEl)
    }
    private fun texts(t: List<XNode>): List<String> = t.map { n ->
        when (n) { is XText -> n.text; is XEl -> if (n.tag in TEXT_BLOCKS) inlineOf(n).text else "${n.tag}[" + texts(n.children).joinToString("|") + "]" }
    }

    @Test fun atomSplitsTheTextAndKeepsTheMarksAfterIt() {
        val (_, ops) = fresh()
        val (_, inl) = block(ops, listOf(1))
        val attrs = mapOf("userId" to kotlinx.serialization.json.JsonPrimitive("u1"), "name" to kotlinx.serialization.json.JsonPrimitive("Jana"))
        assertTrue(ops.insertAtom(inl, "Hello bo".length, "mention", attrs))
        val (t, after) = block(ops, listOf(1))
        assertEquals("Hello bo@Janald and link", after.text.replace("\u2060", ""))
        val runs = (t.at(listOf(1)) as XEl).children.filterIsInstance<XText>().flatMap { it.runs }
        assertEquals("bo", runs.first { it.text.startsWith("bo") }.text); assertEquals("ld", runs.first { it.text.startsWith("ld") }.text)
        assertTrue("bold" in runs.first { it.text == "ld" }.marks) // the tail kept its bold
        assertEquals(1, (t.at(listOf(1)) as XEl).children.count { it is XEl && it.tag == "mention" })
        // inside the new atom nothing can be put
        val (_, inl2) = block(ops, listOf(1))
        assertFalse(ops.insertAtom(inl2, "Hello bo".length + 2, "mention", attrs))
    }

    @Test fun blocksGoAfterTheTopLevelBlockAndLinksAreListed() {
        val (_, ops) = fresh()
        assertEquals(listOf(3), ops.insertBlockAfter(listOf(2, 0, 0), "image", mapOf("src" to kotlinx.serialization.json.JsonPrimitive("/api/v1/notes/files/f"))))
        assertEquals("taskList[taskItem[Buy milk]]", texts(ops.tree())[2])
        assertEquals("image[]", texts(ops.tree())[3])
        assertEquals(listOf("01890000-0000-7000-8000-000000000001" to "Other"), ops.noteLinks(ops.tree()))
    }

    @Test fun anEmptyNoteGetsOneParagraphToTypeIn() {
        val ops = NoteOps(YrsDoc())
        ops.ensureBlock(); ops.ensureBlock()
        val t = ops.tree()
        assertEquals(1, t.size); assertEquals("paragraph", (t[0] as XEl).tag)
        val (_, inl) = block(ops, listOf(0))
        assertTrue(ops.edit(inl, TextEdit(0, 0, "hi")))
        assertEquals(listOf("hi"), texts(ops.tree()))
    }

    @Test fun parsesTheWebSchema() {
        val (_, ops) = fresh()
        val t = ops.tree()
        assertEquals(listOf("Title", "Hello bold and link", "taskList[taskItem[Buy milk]]", "See Other"), texts(t))
        assertEquals(2, (t[0] as XEl).int("level"))
        assertTrue((t.at(listOf(2, 0)) as XEl).bool("checked"))
        val runs = ((t[1] as XEl).children[0] as XText).runs
        assertEquals(listOf("Hello ", "bold", " and ", "link"), runs.map { it.text })
        assertTrue("bold" in runs[1].marks)
        assertEquals("\"https://x.cz\"", runs[3].marks.getValue("link").jsonObject.getValue("href").toString())
    }

    @Test fun diffFindsOneContiguousEdit() {
        assertEquals(TextEdit(2, 0, "x"), diffText("abcd", "abxcd"))
        assertEquals(TextEdit(1, 2, ""), diffText("abcd", "ad"))
        assertEquals(TextEdit(1, 1, "XY"), diffText("abc", "aXYc"))
        assertEquals(TextEdit(0, 0, "😀"), diffText("a", "😀a"))
    }

    @Test fun typingAndDeletingInsideAndAcrossRuns() {
        val (d, ops) = fresh()
        var (_, inl) = block(ops, listOf(1))
        assertTrue(ops.edit(inl, TextEdit(8, 0, "X"))) // inside "bold"
        inl = block(ops, listOf(1)).second
        assertEquals("Hello boXld and link", inl.text)
        assertTrue(ops.edit(inl, TextEdit(4, 8, ""))) // "o boXld a" spans three runs
        assertEquals("Helland link", block(ops, listOf(1)).second.text)
    }

    @Test fun typingIntoAnEmptyBlockCreatesTheTextNode() {
        val (_, ops) = fresh()
        val (_, inl0) = block(ops, listOf(0))
        val newPath = ops.enter(ops.tree(), inl0, inl0.text.length)!! // heading end: becomes a paragraph
        assertEquals(listOf(1), newPath)
        val (t, inl) = block(ops, newPath)
        assertEquals("paragraph", inl.block.tag)
        assertEquals("", inl.text)
        assertTrue(inl.block.children.isEmpty())
        assertTrue(ops.edit(inl, TextEdit(0, 0, "čau")))
        assertEquals("čau", block(ops, listOf(1)).second.text)
        assertNotNull(t)
    }

    @Test fun editsThatTouchAnAtomAreRefused() {
        val (_, ops) = fresh()
        val (_, inl) = block(ops, listOf(3)) // "See " + noteLink "Other"
        assertEquals("See Other", inl.text)
        assertFalse(ops.edit(inl, TextEdit(5, 2, ""))) // deletes inside the chip
        assertFalse(ops.edit(inl, TextEdit(6, 0, "x"))) // types inside the chip
        assertTrue(ops.edit(inl, TextEdit(9, 0, "!"))) // after it
        assertEquals("See Other!", block(ops, listOf(3)).second.text)
        assertTrue(ops.edit(inl.let { block(ops, listOf(3)).second }, TextEdit(0, 1, ""))) // before it
        assertEquals("ee Other!", block(ops, listOf(3)).second.text)
    }

    @Test fun enterSplitsKeepingTheMarksOfTheTail() {
        val (_, ops) = fresh()
        val (t, inl) = block(ops, listOf(1))
        assertEquals(listOf(2), ops.enter(t, inl, 8)) // "Hello bo|ld and link"
        val t2 = ops.tree()
        assertEquals("Hello bo", inlineOf(t2[1] as XEl).text)
        val tail = (t2[2] as XEl).children
        assertEquals(listOf("ld", " and ", "link"), tail.flatMap { (it as XText).runs.map(Run::text) })
        assertTrue("bold" in (tail[0] as XText).runs[0].marks)
        assertTrue("bold" !in (tail[0] as XText).runs[1].marks)
        assertTrue("link" in (tail[0] as XText).runs[2].marks)
    }

    @Test fun enterCarriesAnAtomToTheNewBlock() {
        val (_, ops) = fresh()
        val (t, inl) = block(ops, listOf(3))
        assertEquals(listOf(4), ops.enter(t, inl, 4)) // "See |Other"
        val t2 = ops.tree()
        assertEquals("See ", inlineOf(t2[3] as XEl).text)
        val moved = inlineOf(t2[4] as XEl)
        assertEquals("Other", moved.text)
        assertEquals("noteLink", (moved.parts.single().child as XEl).tag)
        assertEquals("01890000-0000-7000-8000-000000000001", (moved.parts.single().child as XEl).str("noteId"))
    }

    @Test fun enterInATaskItemAddsAnUncheckedItemAndAnEmptyLastItemEndsTheList() {
        val (_, ops) = fresh()
        val (t, inl) = block(ops, listOf(2, 0, 0))
        val np = ops.enter(t, inl, inl.text.length)!!
        assertEquals(listOf(2, 1, 0), np)
        val t2 = ops.tree()
        assertEquals(2, (t2[2] as XEl).children.size)
        assertFalse((t2.at(listOf(2, 1)) as XEl).bool("checked"))
        assertTrue((t2.at(listOf(2, 0)) as XEl).bool("checked"))
        val (t3, empty) = block(ops, np)
        assertEquals(listOf(3), ops.enter(t3, empty, 0)) // empty last item: out of the list
        val t4 = ops.tree()
        assertEquals(1, (t4[2] as XEl).children.size)
        assertEquals("paragraph", (t4[3] as XEl).tag)
    }

    @Test fun backspaceAtTheStartJoinsWithThePreviousBlock() {
        val (_, ops) = fresh()
        val (t, inl) = block(ops, listOf(1))
        val caret = ops.backspaceAtStart(t, inl)!!
        assertEquals(listOf(0) to 5, caret) // the heading "Title" absorbed the paragraph? heading is a text block
        val t2 = ops.tree()
        assertEquals("TitleHello bold and link", inlineOf(t2[0] as XEl).text)
        assertEquals(3, t2.size)
        assertNull(ops.backspaceAtStart(t2, inlineOf(t2[0] as XEl))) // first block: nothing before it
    }

    @Test fun everyEditConvergesOnAnotherDocument() {
        val (d, ops) = fresh()
        val mirror = YrsDoc().also { it.applyUpdate(d.encodeState()) }
        val sub = d.observeUpdates(object : uniffi.yrs_bridge.UpdateListener { override fun onUpdate(update: ByteArray) { mirror.applyUpdate(update) } })
        val (t, inl) = block(ops, listOf(1))
        ops.enter(t, inl, 8)
        val (t2, i2) = block(ops, listOf(2))
        ops.edit(i2, TextEdit(0, 0, "čeština "))
        ops.backspaceAtStart(ops.tree(), block(ops, listOf(2)).second)
        ops.setChecked(ops.tree().at(listOf(2, 0)) as XEl, false)
        assertEquals(d.fragmentJson("default"), mirror.fragmentJson("default"))
        sub.cancel()
        assertNotNull(t2)
    }
}
