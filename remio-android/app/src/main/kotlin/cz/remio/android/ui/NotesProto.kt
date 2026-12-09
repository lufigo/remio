package cz.remio.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.collectAsState
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.core.net.NoteNode
import cz.remio.core.notes.NoteOps
import cz.remio.core.notes.NoteSocket
import uniffi.yrs_bridge.YrsDoc

/** Prototype of step 1 (D-064): a flat list of the notes and the live editor of one. The tree, collections and the rest come in step 2. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotesProtoScreen(vm: MainViewModel, onBack: () -> Unit) {
    val auth = vm.auth.collectAsState().value as? Auth.LoggedIn ?: return
    var notes by remember { mutableStateOf<List<NoteNode>?>(null) }
    var open by remember { mutableStateOf<NoteNode?>(null) }
    LaunchedEffect(Unit) { notes = runCatching { auth.api.notesTree().nodes.filter { it.kind == "note" } }.getOrDefault(emptyList()) }
    BackHandler(open != null) { open = null }
    Scaffold(topBar = { TopAppBar(title = { Text(open?.title?.ifEmpty { "…" } ?: stringResource(R.string.notes_prototype)) }, navigationIcon = { androidx.compose.material3.IconButton(onClick = if (open != null) ({ open = null }) else onBack) { Ic(R.drawable.ic_arrow_left) } }) }) { pad ->
        val o = open
        if (o == null) {
            val list = notes
            if (list != null && list.isEmpty()) Text(stringResource(R.string.notes_empty), Modifier.padding(pad).padding(16.dp))
            LazyColumn(Modifier.padding(pad).fillMaxSize()) {
                items(list.orEmpty(), key = { it.id }) { n -> Fr(R.drawable.ic_pencil, n.title.ifEmpty { "…" }, onClick = { open = n }) }
            }
        } else LiveNote(auth, o, Modifier.padding(pad))
    }
}

@Composable
private fun LiveNote(auth: Auth.LoggedIn, note: NoteNode, modifier: Modifier) {
    val scope = rememberCoroutineScope()
    val doc = remember(note.id) { YrsDoc() }
    val socket = remember(note.id) { NoteSocket(auth.conn, note.id, doc, scope) }
    DisposableEffect(note.id) { onDispose { socket.close() } }
    val s = socket.session
    val version by s.version.collectAsState()
    val synced by s.synced.collectAsState()
    val saving by s.saving.collectAsState()
    val denied by s.denied.collectAsState()
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Text(
            denied?.let { stringResource(R.string.notes_denied) } ?: stringResource(when { !synced -> R.string.notes_offline; saving -> R.string.notes_saving; else -> R.string.notes_synced }),
            style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 8.dp),
        )
        if (synced) NoteEditor(remember(doc) { NoteOps(doc) }, version, editable = denied == null)
    }
}
