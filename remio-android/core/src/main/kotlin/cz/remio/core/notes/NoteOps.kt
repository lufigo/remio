package cz.remio.core.notes

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import uniffi.yrs_bridge.AttrKv
import uniffi.yrs_bridge.YrsDoc

private const val FRAG = "default"
private fun List<Int>.u() = map { it.toUInt() }
private fun Map<String, JsonElement>.kv() = map { AttrKv(it.key, it.value.toString()) }

/** A piece of inline content to copy from one block to another. */
private sealed interface Item {
    class T(val text: String, val marks: Map<String, JsonElement>) : Item
    class A(val tag: String, val attrs: Map<String, JsonElement>) : Item
}

/**
 * Edits of the note document that follow the schema of the web editor (D-064). Every function reads the current tree
 * (`tree`, from [parseFragment]) and changes the [YrsDoc]; the editor takes the next tree from the document afterwards.
 */
class NoteOps(private val doc: YrsDoc) {
    fun tree(): List<XNode> = parseFragment(doc.fragmentJson(FRAG))

    /** Applies a text edit of the block. False when the edit touches an inline atom (mention, link to a note, ...): nothing is changed then. */
    fun edit(inline: Inline, e: TextEdit): Boolean {
        val end = e.start + e.removed
        if (inline.parts.any { it.atom && it.start < end && it.end > e.start && (it.end > it.start) }) return false
        if (e.removed == 0 && inline.parts.any { it.atom && e.start > it.start && e.start < it.end }) return false
        val path = inline.block.path
        for (p in inline.parts.reversed()) {
            if (p.atom || p.end <= e.start || p.start >= end) continue
            val from = maxOf(e.start, p.start) - p.start
            val to = minOf(end, p.end) - p.start
            doc.textRemove(FRAG, (path + p.index).u(), from.toUInt(), (to - from).toUInt())
        }
        if (e.inserted.isEmpty()) return true
        // the text part the insertion belongs to: the one ending at the position, else the one starting there
        val at = e.start
        val target = inline.parts.firstOrNull { !it.atom && it.start < at && at <= it.end }
            ?: inline.parts.firstOrNull { !it.atom && it.start == at && it.end > it.start }
            ?: inline.parts.firstOrNull { !it.atom && it.start == at }
        if (target != null) {
            doc.textInsert(FRAG, (path + target.index).u(), (at - target.start).toUInt(), e.inserted, emptyList())
        } else {
            val idx = inline.parts.lastOrNull { it.end <= at }?.let { it.index + 1 } ?: 0
            doc.insertTextNode(FRAG, path.u(), idx.toUInt())
            doc.textInsert(FRAG, (path + idx).u(), 0u, e.inserted, emptyList())
        }
        return true
    }

    fun setChecked(item: XEl, checked: Boolean) = doc.setAttribute(FRAG, item.path.u(), "checked", checked.toString())

    /** Enter at `offset` of a text block. Returns the path of the block the caret goes to, null when nothing was done. */
    fun enter(tree: List<XNode>, inline: Inline, offset: Int): List<Int>? {
        val block = inline.block
        if (inline.parts.any { it.atom && offset > it.start && offset < it.end }) return null
        val parentPath = block.path.dropLast(1)
        val parent = tree.at(parentPath) as? XEl
        val idx = block.path.last()
        val isItem = parent != null && (parent.tag == "listItem" || parent.tag == "taskItem") && idx == 0
        if (isItem) {
            val list = tree.at(parentPath.dropLast(1)) as XEl
            val itemIdx = parentPath.last()
            if (inline.text.isEmpty() && parent!!.children.size == 1 && itemIdx == list.children.size - 1) {
                // an empty last item ends the list: it becomes a paragraph after it
                val listParent = list.path.dropLast(1)
                doc.removeChildren(FRAG, list.path.u(), itemIdx.toUInt(), 1u)
                doc.insertElement(FRAG, listParent.u(), (list.path.last() + 1).toUInt(), "paragraph", emptyList())
                return listParent + (list.path.last() + 1)
            }
            val attrs = if (parent!!.tag == "taskItem") mapOf<String, JsonElement>("checked" to kotlinx.serialization.json.JsonPrimitive(false)) else emptyMap()
            val tail = copyTail(inline, offset)
            doc.insertElement(FRAG, list.path.u(), (itemIdx + 1).toUInt(), parent.tag, attrs.kv())
            val itemPath = list.path + (itemIdx + 1)
            doc.insertElement(FRAG, itemPath.u(), 0u, block.tag, block.attrs.kv())
            val newBlock = itemPath + 0
            append(newBlock, 0, tail)
            removeTail(inline, offset)
            return newBlock
        }
        val newTag = if (block.tag == "heading" && offset == inline.text.length) "paragraph" else block.tag
        val attrs = if (newTag == block.tag) block.attrs.kv() else emptyList()
        val tail = copyTail(inline, offset)
        doc.insertElement(FRAG, parentPath.u(), (idx + 1).toUInt(), newTag, attrs)
        val newBlock = parentPath + (idx + 1)
        append(newBlock, 0, tail)
        removeTail(inline, offset)
        return newBlock
    }

    /** Backspace at the start of a text block: joins it to the block before it. Returns the caret (block path, offset) or null. */
    fun backspaceAtStart(tree: List<XNode>, inline: Inline): Pair<List<Int>, Int>? {
        val block = inline.block
        val idx = block.path.last()
        if (idx == 0) return null
        val parentPath = block.path.dropLast(1)
        val prevPath = parentPath + (idx - 1)
        val prev = tree.at(prevPath) as? XEl ?: return null
        if (prev.tag !in setOf("paragraph", "heading") || block.tag == "codeBlock") return null
        val prevInline = inlineOf(prev)
        val items = copyTail(inline, 0)
        append(prevPath, prev.children.size, items)
        // the parent of the removed block is a fragment or an element: removeChildren takes the path of that parent
        doc.removeChildren(FRAG, parentPath.u(), idx.toUInt(), 1u)
        return prevPath to prevInline.text.length
    }

    /** Puts an inline atom (note link, mention, task reference, emoji) at `offset`; false when that is inside another atom. The text after it moves behind the atom with its marks. */
    fun insertAtom(inline: Inline, offset: Int, tag: String, attrs: Map<String, JsonElement>): Boolean {
        if (inline.parts.any { it.atom && offset > it.start && offset < it.end }) return false
        val tail = copyTail(inline, offset)
        removeTail(inline, offset)
        val path = inline.block.path
        append(path, (tree().at(path) as XEl).children.size, listOf(Item.A(tag, attrs)) + tail)
        return true
    }

    /** Replaces the whole content of a text block by one atom (a line that became a task is shown as the task). */
    fun replaceWithAtom(inline: Inline, tag: String, attrs: Map<String, JsonElement>) {
        removeTail(inline, 0)
        val path = inline.block.path
        append(path, (tree().at(path) as XEl).children.size, listOf(Item.A(tag, attrs)))
    }

    /** Task references in the document: id and the title they were made with. */
    fun taskRefs(tree: List<XNode>): List<Pair<String, String>> = buildList {
        fun walk(n: XNode) { if (n is XEl) { if (n.tag == "taskRef") add((n.str("taskId") ?: "") to (n.str("title") ?: "")); n.children.forEach(::walk) } }
        tree.forEach(::walk)
    }

    /** A new note has no block at all; like the web editor, give it one empty paragraph to type in. */
    fun ensureBlock() { if (tree().isEmpty()) doc.insertElement(FRAG, emptyList(), 0u, "paragraph", emptyList()) }

    /** Inserts a block (image, attachment) after the top-level block that contains `path`; returns its path. */
    fun insertBlockAfter(path: List<Int>, tag: String, attrs: Map<String, JsonElement>): List<Int> {
        val at = path.first() + 1
        doc.insertElement(FRAG, emptyList(), at.toUInt(), tag, attrs.kv())
        return listOf(at)
    }

    /** The links to other notes in the document, in reading order (for the list under the editor). */
    fun noteLinks(tree: List<XNode>): List<Pair<String, String>> = buildList {
        fun walk(n: XNode) { if (n is XEl) { if (n.tag == "noteLink") add((n.str("noteId") ?: "") to (n.str("title") ?: "")); n.children.forEach(::walk) } }
        tree.forEach(::walk)
    }

    private fun copyTail(inline: Inline, from: Int): List<Item> = buildList {
        for (p in inline.parts) {
            if (p.end <= from && !(p.start == p.end && p.start >= from)) continue
            val c = p.child
            if (c is XEl) add(Item.A(c.tag, c.attrs))
            else {
                var pos = p.start
                for (r in (c as XText).runs) {
                    val rs = pos; val re = pos + r.text.length; pos = re
                    if (re <= from) continue
                    add(Item.T(r.text.substring(maxOf(from, rs) - rs), r.marks))
                }
            }
        }
    }

    private fun removeTail(inline: Inline, from: Int) {
        val path = inline.block.path
        for (p in inline.parts.reversed()) {
            if (p.end <= from) continue
            if (p.atom) doc.removeChildren(FRAG, path.u(), p.index.toUInt(), 1u)
            else {
                val s = maxOf(from, p.start) - p.start
                doc.textRemove(FRAG, (path + p.index).u(), s.toUInt(), (p.end - p.start - s).toUInt())
            }
        }
    }

    /** Appends copied items to the block at `path`, starting at its child number `childIndex`. */
    private fun append(path: List<Int>, childIndex: Int, items: List<Item>) {
        var at = childIndex
        var text: Int? = null // child index of the text node being filled
        var len = 0
        var last: Map<String, JsonElement> = emptyMap()
        for (it in items) when (it) {
            is Item.A -> {
                doc.insertElement(FRAG, path.u(), at.toUInt(), it.tag, it.attrs.kv()); at++
                text = null
            }
            is Item.T -> {
                if (text == null) { doc.insertTextNode(FRAG, path.u(), at.toUInt()); text = at; at++; len = 0; last = emptyMap() }
                // keys of the run before that this one lacks are switched off, or the text would inherit them
                val marks = it.marks + (last.keys - it.marks.keys).associateWith { JsonNull }
                doc.textInsert(FRAG, (path + text).u(), len.toUInt(), it.text, marks.kv())
                len += it.text.length
                last = it.marks
            }
        }
    }
}
