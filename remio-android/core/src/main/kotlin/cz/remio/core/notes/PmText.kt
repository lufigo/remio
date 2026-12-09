package cz.remio.core.notes

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject

/** Plain text of a ProseMirror JSON document (the preview of an old version): blocks on lines, list items with a bullet, tasks with a box. */
fun pmText(doc: JsonElement): String = StringBuilder().also { walk(doc, it) }.toString().trim()

private fun walk(n: JsonElement, out: StringBuilder) {
    val o = n as? JsonObject ?: return
    val type = (o["type"] as? JsonPrimitive)?.contentOrNull
    val attrs = o["attrs"] as? JsonObject
    val kids = (o["content"] as? JsonArray).orEmpty()
    fun attr(k: String) = (attrs?.get(k) as? JsonPrimitive)?.contentOrNull.orEmpty()
    when (type) {
        "text" -> out.append((o["text"] as? JsonPrimitive)?.contentOrNull.orEmpty())
        "hardBreak" -> out.append('\n')
        "mention" -> out.append("@" + attr("name"))
        "noteLink", "taskRef" -> out.append(attr("title"))
        "emoji" -> out.append(":" + attr("name") + ":")
        "image" -> out.append("[" + attr("alt") + "]\n")
        "attachment" -> out.append("[" + attr("name") + "]\n")
        "embed" -> out.append(attr("url") + "\n")
        "horizontalRule" -> out.append("---\n")
        else -> {
            if (type == "listItem") out.append("• ")
            if (type == "taskItem") out.append(if ((attrs?.get("checked") as? JsonPrimitive)?.booleanOrNull == true) "[x] " else "[ ] ")
            val start = out.length
            kids.forEach { walk(it, out) }
            val block = type in setOf("paragraph", "heading", "codeBlock", "detailsSummary") || (type == "tableRow")
            if (block || (type in setOf("listItem", "taskItem") && !out.endsWith("\n")) || type == "tableCell" && out.length > start) out.append(if (type == "tableCell" || type == "tableHeader") "\t" else "\n")
        }
    }
}
