package cz.remio.android.ui

import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.core.notes.NoteDocPersister
import cz.remio.core.notes.NoteOps
import cz.remio.core.notes.NoteProps
import cz.remio.core.notes.NoteSocket
import cz.remio.core.notes.NotesException
import cz.remio.core.notes.NotesStore
import cz.remio.core.notes.Peer
import cz.remio.core.notes.Person
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import uniffi.yrs_bridge.YrsDoc

/** Outlives the screen, so the last state of a closed note still reaches the device. */
private val persistScope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO)
private const val MAX_UPLOAD = 25L * 1024 * 1024

/** One open note: status and people, title, properties, the live editor, a toolbar to insert things and the links of the note. Viewers (and a denied connection) get it read-only. */
@Composable
fun NoteView(auth: Auth.LoggedIn, store: NotesStore, noteId: String, lists: List<Pair<String, String>>, makeTask: (String, String) -> String?, openNote: (String) -> Unit) {
    val tree by store.tree.collectAsState()
    val role = tree?.roleOf(noteId) ?: "viewer"
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val doc = remember(noteId) { YrsDoc() }
    val me = remember(auth.userId) { Peer(auth.name, peerColor(auth.userId)) }
    val socket = remember(noteId) { NoteSocket(auth.conn, noteId, doc, scope, me) }
    val s = socket.session
    val persister = remember(noteId) { store.cache?.let { NoteDocPersister(it, noteId, s) } }
    var loaded by remember(noteId) { mutableStateOf(false) }
    LaunchedEffect(persister) { persister?.let { loaded = it.load(); it.run() } }
    DisposableEffect(noteId) { onDispose { socket.close(); persister?.let { p -> persistScope.launch { p.finish() } } } }
    val version by s.version.collectAsState()
    val synced by s.synced.collectAsState()
    val saving by s.saving.collectAsState()
    val denied by s.denied.collectAsState()
    val peers by s.peers.collectAsState()
    val dirty by s.dirty.collectAsState()
    val shown = synced || loaded
    val editable = denied == null && role != "viewer"
    val ops = remember(doc) { NoteOps(doc) }
    val handle = remember(doc) { EditorHandle(ops) }
    val collectionId = tree?.node(noteId)?.collectionId
    var people by remember(collectionId) { mutableStateOf<List<Person>>(emptyList()) }
    LaunchedEffect(collectionId) { if (collectionId != null) people = runCatching { store.api.people(true, collectionId) }.getOrDefault(emptyList()) }
    LaunchedEffect(synced, editable) { if (synced && editable) ops.ensureBlock() }
    var error by remember { mutableStateOf<Int?>(null) }
    var picking by remember { mutableStateOf<String?>(null) }
    var sheet by remember { mutableStateOf(false) }

    fun upload(uri: Uri) = scope.launch {
        val (name, size) = ctx.contentResolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(c.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME)) to c.getLong(c.getColumnIndexOrThrow(OpenableColumns.SIZE)) else null
        } ?: ("file" to 0L)
        if (size > MAX_UPLOAD) { error = R.string.notes_err_toolarge; return@launch }
        val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { runCatching { ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull() } ?: return@launch
        if (bytes.size > MAX_UPLOAD) { error = R.string.notes_err_toolarge; return@launch }
        try {
            val f = store.api.uploadFile(noteId, name, bytes)
            if (f.kind == "image") handle.insertBlock("image", mapOf("src" to JsonPrimitive("/api/v1/notes/files/${f.id}"), "alt" to JsonPrimitive(f.name)))
            else handle.insertBlock("attachment", mapOf("id" to JsonPrimitive(f.id), "name" to JsonPrimitive(f.name), "size" to JsonPrimitive(f.size)))
        } catch (e: NotesException) { error = if (e.status == 507) R.string.notes_err_storage else if (e.status == 413) R.string.notes_err_toolarge else R.string.notes_err_generic }
        catch (_: java.io.IOException) { error = R.string.notes_err_network }
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let(::upload) }

    CompositionLocalProvider(LocalNotesApi provides store.api) {
        Column(Modifier.fillMaxSize()) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp)) {
                Row(Modifier.padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        denied?.let { stringResource(R.string.notes_denied) } ?: stringResource(when { !synced && loaded -> if (dirty) R.string.notes_local_dirty else R.string.notes_local; !synced -> R.string.notes_offline; saving -> R.string.notes_saving; else -> R.string.notes_synced }),
                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f),
                    )
                    peers.forEach { Avatar(it) }
                }
                TitleField(tree?.node(noteId)?.title ?: tree?.shared(noteId)?.title ?: "", editable && tree?.node(noteId) != null) { t -> tree?.node(noteId)?.let { n -> scope.launch { store.rename(n, t) } } }
                if (shown) {
                    PropsPanel(auth, store, noteId, remember(doc) { NoteProps(doc) }, version, editable)
                    NoteEditor(ops, version, editable, handle)
                    LinksList(store, ops, version, noteId, openNote)
                }
            }
            if (editable && shown) {
                HorizontalDivider()
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    androidx.compose.material3.FilledTonalButton({ sheet = true }) { Ic(ic.plus, size = 18.dp); Text(stringResource(R.string.notes_insert), Modifier.padding(start = 8.dp)) }
                    IconButton({ if (!handle.line().isNullOrEmpty()) picking = "list" }) { Ic(R.drawable.ic_list_check, description = stringResource(R.string.notes_make_task)) }
                }
            }
        }
        if (sheet) InsertSheet(
            onDismiss = { sheet = false },
            blocks = listOf(
                Triple(R.drawable.ic_letter_t, R.string.notes_blk_paragraph) { handle.insertBlock("paragraph", emptyMap()) },
                Triple(R.drawable.ic_h_1, R.string.notes_blk_heading) { handle.insertBlock("heading", mapOf("level" to JsonPrimitive(2))) },
                Triple(R.drawable.ic_code, R.string.notes_blk_code) { handle.insertBlock("codeBlock", emptyMap()) },
                Triple(R.drawable.ic_minus, R.string.notes_blk_rule) { handle.insertBlock("horizontalRule", emptyMap()) },
            ),
            items = listOf(
                Triple(R.drawable.ic_photo, R.string.notes_insert_image) { pick.launch("image/*") },
                Triple(ic.clip, R.string.notes_insert_file) { pick.launch("*/*") },
                Triple(ic.link, R.string.notes_insert_link) { picking = "note" },
                Triple(R.drawable.ic_at, R.string.notes_insert_mention) { picking = "person" },
            ),
        )
        when (picking) {
            "note" -> Picker(stringResource(R.string.notes_insert_link), tree?.data?.nodes.orEmpty().filter { it.isNote && it.id != noteId }.map { it.id to it.title }, { picking = null }) { id, title ->
                handle.insertAtom("noteLink", mapOf("noteId" to JsonPrimitive(id), "title" to JsonPrimitive(title)))
            }
            "person" -> Picker(stringResource(R.string.notes_insert_mention), people.map { it.userId to it.displayName }, { picking = null }) { id, name ->
                handle.insertAtom("mention", mapOf("userId" to JsonPrimitive(id), "name" to JsonPrimitive(name)))
            }
        }
        if (picking == "list") {
            val line = handle.line().orEmpty()
            Picker(stringResource(R.string.notes_pick_list), lists, { picking = null }) { listId, _ ->
                makeTask(listId, line)?.let { id -> handle.replaceLine("taskRef", mapOf("taskId" to JsonPrimitive(id), "title" to JsonPrimitive(line))) }
            }
        }
        error?.let { e -> AlertDialog({ error = null }, confirmButton = { TextButton({ error = null }) { Text(stringResource(R.string.ok)) } }, text = { Text(stringResource(e)) }) }
    }
}

/** Colour of a person's cursor and avatar, the same for the same user on every device. */
private fun peerColor(userId: String): String {
    val palette = listOf("#0071e3", "#34c759", "#ff9500", "#af52de", "#ff2d55", "#0f8b8d")
    return palette[Math.floorMod(userId.hashCode(), palette.size)]
}

@Composable
private fun Avatar(p: Peer) {
    val bg = parseColor(p.color, MaterialTheme.colorScheme.primary)
    Box(Modifier.size(24.dp).background(bg, CircleShape), Alignment.Center) { Text(p.name.take(1).uppercase(), color = Color.White, style = MaterialTheme.typography.labelSmall) }
}

/** Search a list by name and pick one (a note to link, a person to mention). */
@Composable
private fun Picker(title: String, items: List<Pair<String, String>>, onDismiss: () -> Unit, onPick: (String, String) -> Unit) {
    var q by remember { mutableStateOf("") }
    val shown = items.filter { it.second.contains(q, ignoreCase = true) }
    val untitled = stringResource(R.string.notes_untitled)
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(title) },
        text = {
            Column {
                OutlinedTextField(q, { q = it }, singleLine = true, label = { Text(stringResource(R.string.notes_search)) }, modifier = Modifier.fillMaxWidth())
                LazyColumn { items(shown, key = { it.first }) { (id, name) -> Text(name.ifEmpty { untitled }, Modifier.fillMaxWidth().clickable { onDismiss(); onPick(id, name) }.padding(vertical = 12.dp)) } }
            }
        },
        confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/** Notes this one links to (from its text) and notes that link here (from the server). */
@Composable
private fun LinksList(store: NotesStore, ops: NoteOps, version: Long, noteId: String, openNote: (String) -> Unit) {
    val tree by store.tree.collectAsState()
    var back by remember(noteId) { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    LaunchedEffect(noteId, version / 20) { back = runCatching { store.api.info(noteId).backlinks.map { it.id to it.title } }.getOrDefault(back) }
    val (out, refs) = remember(version) { ops.tree().let { t -> ops.noteLinks(t).distinctBy { it.first } to ops.taskRefs(t).distinctBy { it.first } } }
    var done by remember(noteId) { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    LaunchedEffect(noteId, refs.size) { if (refs.isNotEmpty()) done = runCatching { store.api.taskStates(noteId).filter { !it.deleted }.associate { it.taskId to it.done } }.getOrDefault(done) }
    if (out.isEmpty() && back.isEmpty() && refs.isEmpty()) return
    Column(Modifier.padding(top = 16.dp)) {
        if (out.isNotEmpty()) Section(R.string.notes_links, out.map { (id, t) -> id to (tree?.node(id)?.title ?: t) }, openNote)
        if (back.isNotEmpty()) Section(R.string.notes_backlinks, back, openNote)
        if (refs.isNotEmpty()) {
            Text(stringResource(R.string.notes_tasks), Modifier.padding(top = 8.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            refs.forEach { (id, t) -> Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Ic(if (done[id] == true) ic.circleCheck else ic.checks, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 20.dp)
                Text(t, Modifier.padding(start = 12.dp), style = MaterialTheme.typography.bodyLarge)
            } }
        }
    }
}

@Composable
private fun Section(title: Int, list: List<Pair<String, String>>, open: (String) -> Unit) {
    Text(stringResource(title), Modifier.padding(top = 8.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
    list.forEach { (id, t) -> Text(t.ifEmpty { stringResource(R.string.notes_untitled) }, Modifier.fillMaxWidth().clickable { open(id) }.padding(vertical = 10.dp), style = MaterialTheme.typography.bodyLarge) }
}

/** The title: saved shortly after typing stops (the tree reload does not fight the typing). */
@Composable
private fun TitleField(title: String, editable: Boolean, onChange: (String) -> Unit) {
    var text by remember { mutableStateOf(title) }
    var typed by remember { mutableStateOf(false) }
    LaunchedEffect(title) { if (!typed) text = title }
    LaunchedEffect(text) { if (typed) { delay(600); onChange(text); typed = false } }
    BasicTextField(
        text, { text = it; typed = true }, readOnly = !editable, textStyle = MaterialTheme.typography.headlineMedium.copy(color = MaterialTheme.colorScheme.onSurface),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary), modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
        decorationBox = { inner -> Box { if (text.isEmpty()) Text(stringResource(R.string.notes_title_hint), style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.outline); inner() } },
    )
}

/** The "Insert" sheet: blocks and things for the note, a tile each; a tap closes the sheet and acts. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
private fun InsertSheet(onDismiss: () -> Unit, blocks: List<Triple<Int, Int, () -> Unit>>, items: List<Triple<Int, Int, () -> Unit>>) {
    androidx.compose.material3.ModalBottomSheet(onDismiss) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((title, tiles) in listOf(R.string.notes_sec_blocks to blocks, R.string.notes_sec_into to items)) {
                Text(stringResource(title), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 8.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((icon, label, act) in tiles) Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.secondaryContainer).clickable { onDismiss(); act() }.padding(vertical = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) { Ic(icon); Text(stringResource(label), style = MaterialTheme.typography.labelMedium, maxLines = 1) }
                }
            }
        }
    }
}
