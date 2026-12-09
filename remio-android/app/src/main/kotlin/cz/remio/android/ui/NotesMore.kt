package cz.remio.android.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.core.notes.NoteHit
import cz.remio.core.notes.NotesApi
import cz.remio.core.notes.PropsSettings
import cz.remio.core.sync.FractionalIndex
import cz.remio.core.sync.Uuid7
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonNull

/** Full text search over titles and text (the server folds accents and matches word beginnings). */
@Composable
fun SearchPage(api: NotesApi, open: (String) -> Unit) {
    var q by remember { mutableStateOf("") }
    var hits by remember { mutableStateOf<List<NoteHit>?>(null) }
    LaunchedEffect(q) { if (q.isBlank()) hits = null else { delay(300); hits = runCatching { api.search(q.trim()) }.getOrDefault(emptyList()) } }
    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().padding(16.dp), singleLine = true, label = { Text(stringResource(R.string.notes_search)) })
        if (hits?.isEmpty() == true) Text(stringResource(R.string.notes_search_empty), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        LazyColumn { items(hits.orEmpty(), key = { it.id }) { h -> Fr(ic.file, h.title.ifEmpty { stringResource(R.string.notes_untitled) }, sub = h.snippet.ifEmpty { null }, subColor = MaterialTheme.colorScheme.onSurfaceVariant, onClick = { open(h.id) }) } }
    }
}

/**
 * The definitions of the signed-in user's properties (D-063): add, rename, delete, switch between "every collection" and
 * chosen ones. Colours of options and default values are set on the web.
 */
@Composable
fun PropSettingsPage(api: NotesApi, failed: (Throwable) -> Unit) {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf(PropsSettings()) }
    var reload by remember { mutableStateOf(0) }
    var edit by remember { mutableStateOf<String?>(null) } // definition id, "" = new
    var delete by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(reload) { data = runCatching { api.propertySettings() }.onFailure(failed).getOrDefault(data) }
    fun act(block: suspend () -> Unit) = scope.launch { runCatching { block() }.onFailure(failed); reload++ }
    Scaffold(floatingActionButton = { FloatingActionButton({ edit = "" }) { Ic(ic.plus, description = stringResource(R.string.notes_prop_new)) } }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            if (data.properties.isEmpty()) item { Text(stringResource(R.string.notes_prop_empty_list), Modifier.padding(16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            items(data.properties, key = { it.id }) { d ->
                Fr(ic.tag, d.name, sub = stringResource(R.string.notes_prop_used, d.used), subColor = MaterialTheme.colorScheme.onSurfaceVariant, onClick = { edit = d.id }, trailing = { Checkbox(d.isGlobal, { g -> act { api.patchProperty(d.id, JsonObject(mapOf("is_global" to JsonPrimitive(g), "collections" to JsonArray(if (g) emptyList() else d.collections.map(::JsonPrimitive))))) } }) })
            }
        }
    }
    edit?.let { id ->
        val d = data.properties.firstOrNull { it.id == id }
        PropDialog(d?.name.orEmpty(), d?.type ?: "text", d?.options?.joinToString(", ") { it.name }.orEmpty(), isNew = d == null, onDismiss = { edit = null }, onDelete = d?.let { { edit = null; delete = it.id } }) { name, type, options ->
            edit = null
            act {
                val opts = JsonArray(options.map { n -> JsonObject(mapOf("name" to JsonPrimitive(n), "color" to (d?.options?.firstOrNull { it.name == n }?.color?.let(::JsonPrimitive) ?: JsonNull))) })
                if (d == null) api.createProperty(JsonObject(mapOf("id" to JsonPrimitive(Uuid7.generate()), "name" to JsonPrimitive(name), "type" to JsonPrimitive(type), "options" to opts, "is_global" to JsonPrimitive(true), "position" to JsonPrimitive(FractionalIndex.between(data.properties.maxOfOrNull { it.position }, null)))))
                else api.patchProperty(d.id, JsonObject(buildMap { put("name", JsonPrimitive(name)); if (d.type == "select" || d.type == "multi") put("options", opts) }))
            }
        }
    }
    delete?.let { id ->
        val d = data.properties.firstOrNull { it.id == id }
        if (d != null) AlertDialog({ delete = null }, text = { Text(stringResource(R.string.notes_prop_delete_confirm, d.name)) },
            confirmButton = { TextButton({ delete = null; act { api.deleteProperty(d.id) } }) { Text(stringResource(R.string.delete)) } }, dismissButton = { TextButton({ delete = null }) { Text(stringResource(R.string.cancel)) } })
    }
}

@Composable
private fun PropDialog(name0: String, type0: String, options0: String, isNew: Boolean, onDismiss: () -> Unit, onDelete: (() -> Unit)?, onOk: (String, String, List<String>) -> Unit) {
    var name by remember { mutableStateOf(name0) }
    var type by remember { mutableStateOf(type0) }
    var options by remember { mutableStateOf(options0) }
    var menu by remember { mutableStateOf(false) }
    val choice = type == "select" || type == "multi"
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.notes_prop_settings)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, singleLine = true, label = { Text(stringResource(R.string.notes_name)) })
                Box {
                    TextButton({ if (isNew) menu = true }) { Text(stringResource(TYPE_LABEL.getValue(type))) }
                    DropdownMenu(menu, { menu = false }) { TYPE_LABEL.forEach { (t, label) -> DropdownMenuItem({ Text(stringResource(label)) }, { type = t; menu = false }) } }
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
        dismissButton = { Row2(onDelete, onDismiss) },
    )
}

@Composable
private fun Row2(onDelete: (() -> Unit)?, onDismiss: () -> Unit) {
    androidx.compose.foundation.layout.Row {
        onDelete?.let { TextButton(it) { Text(stringResource(R.string.delete)) } }
        TextButton(onDismiss) { Text(stringResource(R.string.cancel)) }
    }
}

/** Writes an export to the cache and offers it to other apps (save to files, mail, ...). A ZIP starts with "PK". */
suspend fun shareExport(ctx: android.content.Context, bytes: ByteArray, title: String) {
    val zip = bytes.size > 1 && bytes[0] == 'P'.code.toByte() && bytes[1] == 'K'.code.toByte()
    val base = title.ifBlank { "note" }.replace(Regex("[^\\p{L}\\p{N} ._-]"), "_").take(60)
    val file = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        java.io.File(ctx.cacheDir, "attachments").apply { mkdirs() }.let { java.io.File(it, base + if (zip) ".zip" else ".md") }.also { it.writeBytes(bytes) }
    }
    val uri = androidx.core.content.FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", file)
    val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType(if (zip) "application/zip" else "text/markdown")
        .putExtra(android.content.Intent.EXTRA_STREAM, uri).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
    ctx.startActivity(android.content.Intent.createChooser(send, null).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
}
