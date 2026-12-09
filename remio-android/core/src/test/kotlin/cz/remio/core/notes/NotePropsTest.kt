package cz.remio.core.notes

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import uniffi.yrs_bridge.YrsDoc

class NotePropsTest {
    private fun def(id: String, d: kotlinx.serialization.json.JsonElement?) = PropDef(id, id, "text", defaultValue = d)

    @Test fun setReadAndDrop() {
        val p = NoteProps(YrsDoc())
        p.set("a", JsonPrimitive("x")); p.set("b", JsonPrimitive(3)); p.set("c", JsonArray(listOf(JsonPrimitive("t")))); p.set("d", JsonPrimitive(true))
        val v = p.values()
        assertEquals("x", shapeText(v["a"])); assertEquals(3.0, shapeNumber(v["b"])!!, 0.0); assertEquals(listOf("t"), shapeMulti(v["c"])); assertTrue(shapeChecked(v["d"]))
        p.drop("a")
        assertFalse("a" in p.values())
    }

    @Test fun emptyValuesAreStoredAsNullButKeepTheRow() {
        val p = NoteProps(YrsDoc())
        p.set("a", JsonPrimitive("")); p.set("b", JsonArray(emptyList())); p.set("c", null)
        assertEquals(setOf("a", "b", "c"), p.values().keys)
        assertEquals("", shapeText(p.values()["a"])); assertEquals(emptyList<String>(), shapeMulti(p.values()["b"]))
        assertEquals(null, shapeNumber(p.values()["c"]))
    }

    @Test fun defaultsResolveAndNeverOverwrite() {
        val p = NoteProps(YrsDoc())
        p.set("keep", JsonPrimitive("mine"))
        p.applyDefaults(listOf(def("keep", JsonPrimitive("other")), def("day", JsonPrimitive("@today")), def("who", JsonPrimitive("@author")), def("fixed", JsonPrimitive("z")), def("none", null)), "u1", "2026-12-09")
        val v = p.values()
        assertEquals("mine", shapeText(v["keep"])); assertEquals("2026-12-09", shapeText(v["day"])); assertEquals("u1", shapeText(v["who"])); assertEquals("z", shapeText(v["fixed"]))
        assertFalse("none" in v)
    }

    @Test fun valuesOfTheWrongTypeReadAsEmpty() {
        assertEquals("", shapeText(JsonPrimitive(5))); assertEquals(null, shapeNumber(JsonPrimitive("5"))); assertFalse(shapeChecked(JsonPrimitive("true")))
    }
}
