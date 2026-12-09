package cz.remio.core.notes

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NoteTreeTest {
    private val tree = NoteTree(NotesTree(
        collections = listOf(NColl("c2", "B", position = "a1", role = "viewer"), NColl("c1", "A", position = "a0", role = "owner")),
        nodes = listOf(
            NNode("f", "c1", null, "folder", "Folder", position = "a0"),
            NNode("n2", "c1", "f", "note", "Two", position = "a1"),
            NNode("n1", "c1", "f", "note", "One", position = "a0"),
            NNode("x", "c2", null, "note", "X", position = "a0"),
        ),
        shared = listOf(SharedNote("s", "Shared", role = "editor")),
    ))

    @Test fun ordersAndNavigates() {
        assertEquals(listOf("c1", "c2"), tree.collections.map { it.id })
        assertEquals(listOf("n1", "n2"), tree.kids("c1", "f").map { it.id })
        assertEquals(listOf("Folder", "One"), tree.path("n1"))
        assertTrue(tree.descendsFrom("n1", "f"))
        assertFalse(tree.descendsFrom("f", "n1"))
        assertEquals("editor", tree.roleOf("s"))
        assertEquals("viewer", tree.roleOf("x"))
    }

    @Test fun positionsFallBetweenSiblings() {
        val last = tree.positionLast("c1", "f")
        assertTrue(last > "a1")
        val mid = tree.positionAfter(tree.node("n1")!!)
        assertTrue(mid > "a0" && mid < "a1")
        val first = tree.positionAt("c1", "f", 0)
        assertTrue(first < "a0")
        assertTrue(tree.positionAt("c1", "f", 1, moving = "n1") > "a1") // without n1 only n2 remains, index 1 is the end
    }
}
