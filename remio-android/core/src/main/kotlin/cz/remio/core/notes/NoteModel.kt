package cz.remio.core.notes

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** A snapshot of the note's Yjs fragment ("default", the Tiptap schema of the web editor) as plain Kotlin values. */
sealed interface XNode { val path: List<Int> }

class XEl(val tag: String, val attrs: Map<String, JsonElement>, val children: List<XNode>, override val path: List<Int>) : XNode {
    fun str(key: String): String? = attrs[key]?.jsonPrimitive?.contentOrNull
    fun int(key: String): Int? = str(key)?.toIntOrNull()
    fun bool(key: String): Boolean = str(key) == "true"
}

/** One run of equally formatted text; `marks` are the Tiptap marks (`bold` to `{}`, `link` to `{href}`). */
class Run(val text: String, val marks: Map<String, JsonElement>)

class XText(val runs: List<Run>, override val path: List<Int>) : XNode {
    val text: String get() = runs.joinToString("") { it.text }
}

fun parseFragment(json: String): List<XNode> = parseChildren(Json.parseToJsonElement(json).jsonArray, emptyList())

private fun parseChildren(a: JsonArray, parent: List<Int>): List<XNode> = a.mapIndexed { i, n -> parseNode(n.jsonObject, parent + i) }

private fun parseNode(o: JsonObject, path: List<Int>): XNode = when (o["t"]?.jsonPrimitive?.content) {
    "text" -> XText(
        o.getValue("runs").jsonArray.map { r ->
            val ro = r.jsonObject
            Run(ro["text"]?.jsonPrimitive?.contentOrNull ?: "", ro["attrs"]?.jsonObject ?: JsonObject(emptyMap()))
        },
        path,
    )
    else -> XEl(o["tag"]?.jsonPrimitive?.content ?: "frag", o["attrs"]?.jsonObject ?: JsonObject(emptyMap()), parseChildren(o.getValue("children").jsonArray, path), path)
}

fun List<XNode>.at(path: List<Int>): XNode? {
    var cur: List<XNode> = this
    var node: XNode? = null
    for (i in path) {
        node = cur.getOrNull(i) ?: return null
        cur = (node as? XEl)?.children ?: emptyList()
    }
    return node
}

/** Blocks whose children are inline content (text, marks and inline atoms). */
val TEXT_BLOCKS = setOf("paragraph", "heading", "codeBlock", "detailsSummary")
/** Inline elements: they take one atomic place in the text of their block. */
val INLINE_ATOMS = setOf("noteLink", "mention", "taskRef", "emoji", "hardBreak")

/** What the user sees of an inline atom, in the text of its block. */
fun atomLabel(e: XEl): String = when (e.tag) {
    "noteLink" -> e.str("title").orEmpty().ifEmpty { "…" }
    "mention" -> "@" + e.str("name").orEmpty()
    "taskRef" -> e.str("title").orEmpty()
    "emoji" -> ":" + e.str("name").orEmpty() + ":"
    "hardBreak" -> "\n"
    else -> ""
}

/** A child of a text block as a range of the block's text. `atom` children (noteLink, mention, ...) cannot be edited as text. */
class Part(val child: XNode, val index: Int, val start: Int, val end: Int) {
    val atom: Boolean get() = child is XEl
}

/** The text of a text block, joined over its children, with the position of every child in it. */
class Inline(val block: XEl, val text: String, val parts: List<Part>)

fun inlineOf(block: XEl): Inline {
    val sb = StringBuilder()
    val parts = block.children.mapIndexed { i, c ->
        val start = sb.length
        sb.append(if (c is XText) c.text else atomLabel(c as XEl))
        Part(c, i, start, sb.length)
    }
    return Inline(block, sb.toString(), parts)
}

/** What changed between two strings, assuming one contiguous edit: `removed` characters at `start` became `inserted`. */
data class TextEdit(val start: Int, val removed: Int, val inserted: String)

fun diffText(old: String, new: String): TextEdit {
    var p = 0
    while (p < old.length && p < new.length && old[p] == new[p]) p++
    var s = 0
    while (s < old.length - p && s < new.length - p && old[old.length - 1 - s] == new[new.length - 1 - s]) s++
    // never split a surrogate pair
    if (p > 0 && old[p - 1].isHighSurrogate()) p--
    return TextEdit(p, old.length - p - s, new.substring(p, new.length - s))
}
