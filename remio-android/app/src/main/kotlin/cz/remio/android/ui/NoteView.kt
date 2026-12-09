package cz.remio.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.graphics.SolidColor
import kotlinx.coroutines.delay
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import cz.remio.core.notes.NoteProps
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.core.notes.NoteOps
import cz.remio.core.notes.NoteSocket
import cz.remio.core.notes.NotesStore
import uniffi.yrs_bridge.YrsDoc

/** One open note: connection status and the live editor. Viewers (and a denied connection) get it read-only. */
@Composable
fun NoteView(auth: Auth.LoggedIn, store: NotesStore, noteId: String) {
    val tree by store.tree.collectAsState()
    val role = tree?.roleOf(noteId) ?: "viewer"
    val scope = rememberCoroutineScope()
    val doc = remember(noteId) { YrsDoc() }
    val socket = remember(noteId) { NoteSocket(auth.conn, noteId, doc, scope) }
    DisposableEffect(noteId) { onDispose { socket.close() } }
    val s = socket.session
    val version by s.version.collectAsState()
    val synced by s.synced.collectAsState()
    val saving by s.saving.collectAsState()
    val denied by s.denied.collectAsState()
    val editable = denied == null && role != "viewer"
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        TitleField(tree?.node(noteId)?.title ?: tree?.shared(noteId)?.title ?: "", editable && tree?.node(noteId) != null) { t -> tree?.node(noteId)?.let { n -> scope.launch { store.rename(n, t) } } }
        if (synced) PropsPanel(auth, store, noteId, remember(doc) { NoteProps(doc) }, version, editable)
        Text(
            denied?.let { stringResource(R.string.notes_denied) } ?: stringResource(when { !synced -> R.string.notes_offline; saving -> R.string.notes_saving; else -> R.string.notes_synced }),
            style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 8.dp),
        )
        if (synced) NoteEditor(remember(doc) { NoteOps(doc) }, version, editable = editable)
    }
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
