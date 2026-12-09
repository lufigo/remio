package cz.remio.android.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.foundation.background
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.core.notes.NoteProps
import cz.remio.core.notes.NotesException
import cz.remio.core.notes.NotesStore
import cz.remio.core.notes.Person
import cz.remio.core.notes.PropDef
import cz.remio.core.notes.NoteInfo
import cz.remio.core.notes.shapeChecked
import cz.remio.core.notes.shapeMulti
import cz.remio.core.notes.shapeNumber
import cz.remio.core.notes.shapeText
import cz.remio.core.sync.FractionalIndex
import cz.remio.core.sync.Uuid7
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonElement
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

internal val TYPE_LABEL = mapOf(
    "text" to R.string.notes_prop_text, "number" to R.string.notes_prop_number, "date" to R.string.notes_prop_date, "checkbox" to R.string.notes_prop_checkbox,
    "select" to R.string.notes_prop_select, "multi" to R.string.notes_prop_multi, "url" to R.string.notes_prop_url, "user" to R.string.notes_prop_user, "note" to R.string.notes_prop_note,
)

/** Header of a note (D-062): when it was made and the note's own properties, each edited by its type. */
@Composable
fun PropsPanel(auth: Auth.LoggedIn, store: NotesStore, noteId: String, props: NoteProps, version: Long, editable: Boolean) {
    val tree by store.tree.collectAsState()
    val scope = rememberCoroutineScope()
    val collectionId = tree?.node(noteId)?.collectionId
    val canDefine = collectionId != null && tree?.collection(collectionId)?.canEdit == true
    var info by remember(noteId) { mutableStateOf<NoteInfo?>(null) }
    var people by remember(noteId) { mutableStateOf<List<Person>>(emptyList()) }
    var open by rememberSaveable { mutableStateOf(true) }
    var adding by remember { mutableStateOf(false) }
    var creating by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<Int?>(null) }
    var reload by remember { mutableStateOf(0) }
    val values = remember(version) { props.values() }

    LaunchedEffect(noteId, tree, reload) { info = runCatching { store.api.info(noteId) }.getOrNull() ?: info }
    LaunchedEffect(collectionId) { if (collectionId != null) people = runCatching { store.api.people(true, collectionId) }.getOrDefault(emptyList()) }
    // a note made in this session gets the defaults once its definitions are known
    LaunchedEffect(info, editable) { val i = info; if (i != null && editable && store.takeFresh(noteId)) props.applyDefaults(i.properties, auth.userId, LocalDate.now().toString()) }

    val defs = info?.properties.orEmpty()
    val shown = defs.filter { it.id in values }
    Column(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
        Row(Modifier.fillMaxWidth().clickable { open = !open }.heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.notes_props), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Ic(if (open) ic.chevronDown else ic.chevron, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 20.dp)
        }
        if (open) {
            info?.let { i ->
                Text(stringResource(R.string.notes_info, fmt(i.createdAt), fmt(i.updatedAt), i.words), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 8.dp))
            }
            shown.forEach { d ->
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(d.name, Modifier.width(112.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
                    Box(Modifier.weight(1f)) { PropEditor(d, values[d.id], editable, people, tree?.data?.nodes.orEmpty().filter { it.isNote && it.collectionId == collectionId && it.id != noteId }.map { it.id to it.title }) { props.set(d.id, it) } }
                    if (editable) IconButton({ props.drop(d.id) }) { Ic(ic.x, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 18.dp, description = stringResource(R.string.notes_prop_remove)) }
                }
            }
            if (editable) Box {
                TextButton({ adding = true }) { Ic(ic.plus, size = 18.dp); Text(stringResource(R.string.notes_prop_add), Modifier.padding(start = 8.dp)) }
                DropdownMenu(adding, { adding = false }) {
                    defs.filter { it.id !in values }.forEach { d -> DropdownMenuItem({ Text(d.name) }, { adding = false; props.set(d.id, null) }) }
                    if (canDefine) DropdownMenuItem({ Text(stringResource(R.string.notes_prop_new)) }, { adding = false; creating = true })
                }
            }
        }
    }
    if (creating && collectionId != null) NewPropDialog({ creating = false }) { name, type, options ->
        creating = false
        scope.launch {
            val id = Uuid7.generate()
            val position = FractionalIndex.between(defs.maxOfOrNull { it.position }, null)
            val body = JsonObject(buildMap {
                put("id", JsonPrimitive(id)); put("name", JsonPrimitive(name)); put("type", JsonPrimitive(type)); put("position", JsonPrimitive(position))
                put("options", JsonArray(options.map { JsonObject(mapOf("name" to JsonPrimitive(it), "color" to JsonNull)) }))
            })
            try { store.api.createCollectionProperty(collectionId, body); reload++; props.set(id, null) }
            catch (e: NotesException) { failure = if (e.code == "conflict") R.string.notes_prop_dup else R.string.notes_err_generic }
        }
    }
    failure?.let { f -> AlertDialog({ failure = null }, confirmButton = { TextButton({ failure = null }) { Text(stringResource(R.string.ok)) } }, text = { Text(stringResource(f)) }) }
}

private fun fmt(iso: String): String = runCatching { DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).format(Instant.parse(iso).atZone(ZoneId.systemDefault())) }.getOrDefault(iso)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PropEditor(d: PropDef, v: JsonElement?, editable: Boolean, people: List<Person>, notes: List<Pair<String, String>>, set: (JsonElement?) -> Unit) {
    when (d.type) {
        "checkbox" -> Checkbox(shapeChecked(v), { set(JsonPrimitive(it)) }, enabled = editable)
        "number" -> CommitField(shapeNumber(v)?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: "", editable, KeyboardType.Decimal) { s -> set(s.trim().toDoubleOrNull()?.let { JsonPrimitive(it) }) }
        "url" -> CommitField(shapeText(v), editable, KeyboardType.Uri) { set(JsonPrimitive(it.trim())) }
        "date" -> DateField(shapeText(v), editable) { set(it?.let(::JsonPrimitive)) }
        "select" -> Choice(listOf(shapeText(v)).filter { it.isNotEmpty() }, d.options.map { it.name }, d, editable, single = true) { set(it.firstOrNull()?.let(::JsonPrimitive)) }
        "multi" -> Choice(shapeMulti(v), d.options.map { it.name }, d, editable, single = false) { set(JsonArray(it.map(::JsonPrimitive))) }
        "user" -> PickOne(shapeText(v), people.map { it.userId to it.displayName }, editable) { set(it?.let(::JsonPrimitive)) }
        "note" -> PickOne(shapeText(v), notes, editable) { set(it?.let(::JsonPrimitive)) }
        else -> CommitField(shapeText(v), editable) { set(JsonPrimitive(it)) }
    }
}

/** A text box that writes to the note when it loses focus (not on every key, remote edits would fight the typing). */
@Composable
private fun CommitField(value: String, editable: Boolean, keyboard: KeyboardType = KeyboardType.Text, commit: (String) -> Unit) {
    var text by remember(value) { mutableStateOf(value) }
    BasicTextField(
        text, { text = it }, readOnly = !editable, singleLine = true, textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurface),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary), keyboardOptions = KeyboardOptions(keyboardType = keyboard), modifier = Modifier.fillMaxWidth().onFocusChanged { if (!it.isFocused && text != value) commit(text) },
        decorationBox = { inner -> Box(Modifier.heightIn(min = 40.dp), Alignment.CenterStart) { if (text.isEmpty()) Text(stringResource(R.string.notes_prop_empty), color = MaterialTheme.colorScheme.outline); inner() } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateField(value: String, editable: Boolean, set: (String?) -> Unit) {
    var pick by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).then(if (editable) Modifier.clickable { pick = true } else Modifier), verticalAlignment = Alignment.CenterVertically) {
        Text(value.ifEmpty { stringResource(R.string.notes_prop_empty) }, color = if (value.isEmpty()) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurface)
    }
    if (pick) {
        val state = rememberDatePickerState(initialSelectedDateMillis = runCatching { LocalDate.parse(value).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli() }.getOrNull())
        DatePickerDialog(
            { pick = false },
            confirmButton = { TextButton({ pick = false; set(state.selectedDateMillis?.let { Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString() }) }) { Text(stringResource(R.string.ok)) } },
            dismissButton = { TextButton({ pick = false; set(null) }) { Text(stringResource(R.string.notes_prop_empty)) } },
        ) { DatePicker(state) }
    }
}

@Composable
private fun PickOne(value: String, options: List<Pair<String, String>>, editable: Boolean, set: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val label = options.firstOrNull { it.first == value }?.second
    Box {
        Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).then(if (editable) Modifier.clickable { open = true } else Modifier), verticalAlignment = Alignment.CenterVertically) {
            Text(label ?: stringResource(R.string.notes_prop_empty), color = if (label == null) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurface)
        }
        DropdownMenu(open, { open = false }) {
            DropdownMenuItem({ Text(stringResource(R.string.notes_prop_empty)) }, { open = false; set(null) })
            options.forEach { (id, name) -> DropdownMenuItem({ Text(name.ifEmpty { stringResource(R.string.notes_untitled) }) }, { open = false; set(id) }) }
        }
    }
}

/** Chips of the chosen options with a menu of the rest. `single`: choosing replaces the chip. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun Choice(chosen: List<String>, all: List<String>, d: PropDef, editable: Boolean, single: Boolean, set: (List<String>) -> Unit) {
    var open by remember { mutableStateOf(false) }
    fun color(name: String) = if (d.colored) d.options.firstOrNull { it.name == name }?.color else null
    FlowRow(Modifier.fillMaxWidth().heightIn(min = 40.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        chosen.forEach { name ->
            val (bg, fg) = tagColors(color(name))
            Box(Modifier.clickable(enabled = editable) { set(chosen - name) }.background(bg, androidx.compose.foundation.shape.RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 4.dp)) { Text(name, color = fg, style = MaterialTheme.typography.labelLarge) }
        }
        if (editable) Box {
            IconButton({ open = true }) { Ic(ic.plus, size = 18.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) }
            DropdownMenu(open, { open = false }) {
                all.filter { it !in chosen }.forEach { o -> DropdownMenuItem({ Text(o) }, { open = false; set(if (single) listOf(o) else chosen + o) }) }
            }
        }
    }
}

@Composable
private fun NewPropDialog(onDismiss: () -> Unit, onOk: (String, String, List<String>) -> Unit) {
    var name by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("text") }
    var options by remember { mutableStateOf("") }
    var typeMenu by remember { mutableStateOf(false) }
    val choice = type == "select" || type == "multi"
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.notes_prop_new)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, singleLine = true, label = { Text(stringResource(R.string.notes_name)) })
                Box {
                    TextButton({ typeMenu = true }) { Text(stringResource(TYPE_LABEL.getValue(type))) }
                    DropdownMenu(typeMenu, { typeMenu = false }) { TYPE_LABEL.forEach { (k, v) -> DropdownMenuItem({ Text(stringResource(v)) }, { type = k; typeMenu = false }) } }
                }
                if (choice) OutlinedTextField(options, { options = it }, label = { Text(stringResource(R.string.notes_prop_options)) })
            }
        },
        confirmButton = {
            TextButton({
                val seen = HashSet<String>()
                onOk(name.trim(), type, if (choice) options.split(",").map { it.trim().take(100) }.filter { it.isNotEmpty() && seen.add(it.lowercase()) } else emptyList())
            }, enabled = name.isNotBlank()) { Text(stringResource(R.string.ok)) }
        },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}
