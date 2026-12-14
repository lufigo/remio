package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import cz.remio.android.R
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import cz.remio.core.notes.INLINE_ATOMS
import cz.remio.core.notes.Inline
import cz.remio.core.notes.NoteOps
import cz.remio.core.notes.XEl
import cz.remio.core.notes.TEXT_BLOCKS
import cz.remio.core.notes.XNode
import cz.remio.core.notes.XText
import cz.remio.core.notes.at
import cz.remio.core.notes.atomLabel
import cz.remio.core.notes.diffText
import cz.remio.core.notes.inlineOf

/** Where the caret goes after a structural edit (Enter, Backspace): the block's path and the offset in its text. */
private data class CaretTarget(val path: List<Int>, val offset: Int)

private class Ctx(val ops: NoteOps, val tree: List<XNode>, val editable: Boolean, val focus: CaretTarget?, val handle: EditorHandle?, val setFocus: (CaretTarget?) -> Unit)

/** What the toolbar of a note needs from its editor: where the caret is last seen and how to put things there. */
class EditorHandle(private val ops: NoteOps) {
    /** Set after a block was inserted: the editor puts the caret there and clears it. */
    var wantFocus by androidx.compose.runtime.mutableStateOf<List<Int>?>(null)
    private var caret: Pair<List<Int>, Int>? = null
    internal fun seen(path: List<Int>, offset: Int) { caret = path to offset }

    /** A note link, mention or the like at the caret; without a caret it goes to the end of the last text block. */
    fun insertAtom(tag: String, attrs: Map<String, kotlinx.serialization.json.JsonElement>) {
        val t = ops.tree()
        val (path, offset) = caret?.takeIf { (p, _) -> (t.at(p) as? XEl)?.tag in TEXT_BLOCKS }
            ?: lastTextBlock(t, emptyList())?.let { it to inlineOf(t.at(it) as XEl).text.length } ?: return
        ops.insertAtom(inlineOf(t.at(path) as XEl), offset, tag, attrs)
    }

    /** The text of the line the caret is in, or null when it is not in a text block. */
    fun line(): String? = caret?.first?.let { p -> (ops.tree().at(p) as? XEl)?.takeIf { it.tag in TEXT_BLOCKS }?.let { inlineOf(it).text.trim() } }

    /** The line the caret is in becomes one atom. */
    fun replaceLine(tag: String, attrs: Map<String, kotlinx.serialization.json.JsonElement>) {
        val p = caret?.first ?: return
        (ops.tree().at(p) as? XEl)?.takeIf { it.tag in TEXT_BLOCKS }?.let { ops.replaceWithAtom(inlineOf(it), tag, attrs) }
    }

    /** An image or attachment after the block the caret is in (at the end when it was never in one). */
    fun insertBlock(tag: String, attrs: Map<String, kotlinx.serialization.json.JsonElement>) {
        val path = ops.insertBlockAfter(caret?.first ?: listOf(ops.tree().size - 1), tag, attrs)
        if (tag in TEXT_BLOCKS) wantFocus = path
    }

    private fun lastTextBlock(nodes: List<XNode>, at: List<Int>): List<Int>? {
        for (i in nodes.indices.reversed()) {
            val e = nodes[i] as? XEl ?: continue
            if (e.tag in TEXT_BLOCKS) return at + i
            lastTextBlock(e.children, at + i)?.let { return it }
        }
        return null
    }
}

/**
 * Compose editor of a note document (D-064): every block of the web schema is drawn, text blocks are edited in place. The
 * document changes through [NoteOps] only and `version` (every change of the document) makes the editor draw again.
 */
@Composable
fun NoteEditor(ops: NoteOps, version: Long, editable: Boolean, handle: EditorHandle? = null, modifier: Modifier = Modifier) {
    val tree = remember(version) { ops.tree() }
    var focus by remember { mutableStateOf<CaretTarget?>(null) }
    val ctx = Ctx(ops, tree, editable, focus, handle) { focus = it }
    LaunchedEffect(handle?.wantFocus, version) { handle?.wantFocus?.let { focus = CaretTarget(it, 0); handle.wantFocus = null } }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) { Blocks(tree, ctx) }
}

@Composable
private fun Blocks(nodes: List<XNode>, ctx: Ctx) {
    for (n in nodes) when (n) {
        is XEl -> Block(n, ctx)
        is XText -> Unit // text outside a text block cannot happen in the schema
    }
}

@Composable
private fun Block(e: XEl, ctx: Ctx) {
    val outline = MaterialTheme.colorScheme.outlineVariant
    when (e.tag) {
        "paragraph" -> TextBlock(e, MaterialTheme.typography.bodyLarge, ctx, placeholder = R.string.notes_ph_text)
        "heading" -> TextBlock(e, when (e.int("level") ?: 1) {
            1 -> MaterialTheme.typography.headlineMedium
            2 -> MaterialTheme.typography.headlineSmall
            else -> MaterialTheme.typography.titleLarge
        }, ctx, placeholder = R.string.notes_blk_heading)
        "codeBlock" -> TextBlock(e, MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), ctx, Modifier.background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp)).padding(12.dp), raw = true, placeholder = R.string.notes_blk_code)
        "bulletList", "orderedList" -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val start = e.int("start") ?: 1
            e.children.forEachIndexed { i, item ->
                if (item is XEl) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (e.tag == "bulletList") "•" else "${start + i}.", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.width(24.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) { Blocks(item.children, ctx) }
                }
            }
        }
        "taskList" -> Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            for (item in e.children) if (item is XEl) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                PulsingCheckbox(item.bool("checked"), onCheckedChange = if (ctx.editable) { v -> ctx.ops.setChecked(item, v) } else null)
                Column(Modifier.weight(1f).padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { Blocks(item.children, ctx) }
            }
        }
        "blockquote" -> Row(Modifier.height(IntrinsicSize.Min)) {
            Box(Modifier.width(3.dp).fillMaxHeight().background(MaterialTheme.colorScheme.primary))
            Column(Modifier.padding(start = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { Blocks(e.children, ctx) }
        }
        "horizontalRule" -> HorizontalDivider(Modifier.padding(vertical = 8.dp))
        "callout" -> Column(
            Modifier.fillMaxWidth().background(if (e.str("kind") == "warning") MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(8.dp)).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) { Blocks(e.children, ctx) }
        "table" -> Column(Modifier.border(1.dp, outline)) {
            for (row in e.children) if (row is XEl) Row(Modifier.height(IntrinsicSize.Min)) {
                for (cell in row.children) if (cell is XEl) Column(
                    Modifier.weight(1f).fillMaxHeight().border(.5.dp, outline).padding(8.dp)
                        .then(if (cell.tag == "tableHeader") Modifier.background(MaterialTheme.colorScheme.surfaceVariant) else Modifier),
                ) { Blocks(cell.children, ctx) }
            }
        }
        "details" -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) { Blocks(e.children, ctx) }
        "detailsSummary" -> TextBlock(e, MaterialTheme.typography.titleMedium, ctx)
        "detailsContent" -> Column(Modifier.padding(start = 16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { Blocks(e.children, ctx) }
        "image" -> NoteImage(e.str("src").orEmpty(), e.str("alt").orEmpty())
        "attachment" -> AttachmentRow(e.str("id").orEmpty(), e.str("name").orEmpty(), e.str("size")?.toLongOrNull() ?: 0)
        "embed" -> LinkRow(e.str("url").orEmpty()) // shown as a link: a frame would load another site inside the app
        else -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) { Blocks(e.children, ctx) } // unknown block: its content stays visible
    }
}

/** The text of a block with the marks of the web schema as spans and inline atoms as chips. */
@Composable
private fun annotate(inline: Inline): AnnotatedString {
    val primary = MaterialTheme.colorScheme.primary
    val chipBg = MaterialTheme.colorScheme.secondaryContainer
    val codeBg = MaterialTheme.colorScheme.surfaceVariant
    val mark = MaterialTheme.colorScheme.tertiaryContainer
    return buildAnnotatedString {
        for (p in inline.parts) {
            val c = p.child
            if (c is XEl) {
                if (c.tag in INLINE_ATOMS && c.tag != "hardBreak") withStyle(SpanStyle(background = chipBg, color = primary)) { append(atomLabel(c)) } else append(atomLabel(c))
            } else for (r in (c as XText).runs) {
                var deco = emptyList<TextDecoration>()
                if ("underline" in r.marks || "link" in r.marks) deco += TextDecoration.Underline
                if ("strike" in r.marks) deco += TextDecoration.LineThrough
                withStyle(SpanStyle(
                    fontWeight = if ("bold" in r.marks) FontWeight.Bold else null,
                    fontStyle = if ("italic" in r.marks) FontStyle.Italic else null,
                    fontFamily = if ("code" in r.marks) FontFamily.Monospace else null,
                    background = when { "code" in r.marks -> codeBg; "highlight" in r.marks -> mark; else -> Color.Unspecified },
                    color = if ("link" in r.marks) primary else Color.Unspecified,
                    textDecoration = if (deco.isEmpty()) null else TextDecoration.combine(deco),
                )) { append(r.text) }
            }
        }
    }
}

/**
 * One text block as a field. The field shows the document; a change the user makes is turned into one edit of the document
 * (an edit that touches a chip is refused), and Enter and Backspace at the start change the structure.
 */
@Composable
private fun TextBlock(block: XEl, style: TextStyle, ctx: Ctx, modifier: Modifier = Modifier, raw: Boolean = false, placeholder: Int = R.string.notes_ph_text) {
    var focused by remember { mutableStateOf(false) }
    val inline = inlineOf(block)
    val shown = annotate(inline)
    var value by remember(block.path) { mutableStateOf(TextFieldValue(shown)) }
    val requester = remember { FocusRequester() }
    // The document is the truth: what the field shows follows it in the same composition (not in an effect, which would run
    // after more typing and overwrite it with an older text). A change from elsewhere replaces the text, the caret stays.
    if (value.annotatedString != shown) {
        val sel = value.selection
        value = TextFieldValue(shown, TextRange(sel.start.coerceAtMost(shown.length), sel.end.coerceAtMost(shown.length)), value.composition?.takeIf { value.text == shown.text })
    }
    LaunchedEffect(ctx.focus, block.path) {
        val f = ctx.focus
        if (f != null && f.path == block.path) {
            value = TextFieldValue(shown, TextRange(f.offset.coerceAtMost(shown.length)))
            requester.requestFocus()
            ctx.setFocus(null)
        }
    }
    BasicTextField(
        value = value,
        onValueChange = { new ->
            ctx.handle?.seen(block.path, new.selection.start)
            if (new.text == value.text) { value = new; return@BasicTextField }
            val edit = diffText(value.text, new.text)
            val enter = !raw && edit.removed == 0 && edit.inserted == "\n"
            // Keys can arrive faster than the screen is composed again: the block as drawn may be one key behind the document, so read it fresh.
            val tree = ctx.ops.tree()
            val live = (tree.at(block.path) as? XEl)?.let(::inlineOf) ?: return@BasicTextField
            when {
                enter -> ctx.ops.enter(tree, live, edit.start)?.let { ctx.setFocus(CaretTarget(it, 0)) }
                else -> {
                    val e = if (raw) edit else edit.copy(inserted = edit.inserted.replace('\n', ' '))
                    if (ctx.ops.edit(live, e)) value = new // else the edit is refused and the field keeps the document's text
                }
            }
        },
        modifier = modifier.fillMaxWidth().focusRequester(requester).onFocusChanged { focused = it.isFocused }.onPreviewKeyEvent { ev ->
            if (ev.type == KeyEventType.KeyDown && ev.key == Key.Backspace && value.selection.collapsed && value.selection.start == 0) {
                ctx.ops.tree().let { t -> (t.at(block.path) as? XEl)?.let { b -> ctx.ops.backspaceAtStart(t, inlineOf(b)) } }?.let { (path, offset) -> ctx.setFocus(CaretTarget(path, offset)); true } ?: false
            } else false
        },
        readOnly = !ctx.editable,
        textStyle = style.copy(color = MaterialTheme.colorScheme.onSurface),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        decorationBox = { inner ->
            Box {
                // an empty block would be invisible: a heading or code block always says what it is, a paragraph when it is the only one or has the caret
                if (shown.isEmpty() && ctx.editable && (block.tag != "paragraph" || focused || ctx.tree.size == 1))
                    Text(stringResource(placeholder), style = style.copy(color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = .6f)))
                inner()
            }
        },
    )
}
