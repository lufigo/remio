package cz.remio.android.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.core.notes.NoteComment
import cz.remio.core.notes.NotesApi
import cz.remio.core.notes.VersionRow
import cz.remio.core.notes.pmText
import cz.remio.core.sync.Uuid7
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

internal fun when_(iso: String): String = runCatching { DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).format(Instant.parse(iso).atZone(ZoneId.systemDefault())) }.getOrDefault(iso)

/** Versions of a note (D-062): preview as text, restore (the replaced state is kept as a version by the server), save one by hand. */
@Composable
fun HistoryPage(api: NotesApi, noteId: String, canEdit: Boolean, failed: (Throwable) -> Unit) {
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf<List<VersionRow>>(emptyList()) }
    var preview by remember { mutableStateOf<Pair<VersionRow, String>?>(null) }
    var reload by remember { mutableStateOf(0) }
    LaunchedEffect(noteId, reload) { rows = runCatching { api.versions(noteId) }.onFailure(failed).getOrDefault(rows) }
    fun act(block: suspend () -> Unit) = scope.launch { runCatching { block() }.onFailure(failed); reload++ }
    Column(Modifier.fillMaxSize()) {
        if (canEdit) TextButton({ act { api.saveVersion(noteId) } }, Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.notes_save_version)) }
        LazyColumn(Modifier.weight(1f)) {
            items(rows, key = { it.id }) { v ->
                Fr(ic.history, when_(v.createdAt), sub = stringResource(when (v.reason) { "manual" -> R.string.notes_version_manual; "restore" -> R.string.notes_version_restore; else -> R.string.notes_version_auto }), subColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    onClick = { scope.launch { runCatching { api.versionPreview(v.id) }.onSuccess { preview = v to pmText(it["doc"] ?: it) }.onFailure(failed) } })
            }
        }
    }
    preview?.let { (v, text) ->
        AlertDialog(
            { preview = null }, title = { Text(when_(v.createdAt)) },
            text = { Column(Modifier.verticalScroll(rememberScrollState())) { Text(text.ifEmpty { "…" }, style = MaterialTheme.typography.bodyMedium); if (canEdit) Text(stringResource(R.string.notes_restore_confirm), Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) } },
            confirmButton = { if (canEdit) TextButton({ preview = null; act { api.restoreVersion(v.id) } }) { Text(stringResource(R.string.notes_restore_version)) } },
            dismissButton = { TextButton({ preview = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

/**
 * Comment threads of a note. Anchored threads (made on the web) show the quoted text; new ones are written without an anchor,
 * because pinning a thread to a text range needs Yjs relative positions that the bridge does not expose yet.
 */
@Composable
fun CommentsPage(api: NotesApi, noteId: String, me: String, canResolve: Boolean, failed: (Throwable) -> Unit) {
    val scope = rememberCoroutineScope()
    var all by remember { mutableStateOf<List<NoteComment>>(emptyList()) }
    var reload by remember { mutableStateOf(0) }
    var text by remember { mutableStateOf("") }
    var replyTo by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(noteId, reload) { all = runCatching { api.comments(noteId) }.onFailure(failed).getOrDefault(all) }
    fun act(block: suspend () -> Unit) = scope.launch { runCatching { block() }.onFailure(failed); reload++ }
    val roots = all.filter { it.parentId == null }
    Column(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (roots.isEmpty()) item { Text(stringResource(R.string.notes_comments_empty), Modifier.padding(top = 16.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            items(roots, key = { it.id }) { r ->
                Column(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                    if (r.quote.isNotEmpty()) Text("„${r.quote}“", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    for (c in listOf(r) + all.filter { it.parentId == r.id }) CommentRow(c, c.authorId == me || canResolve) { act { api.deleteComment(c.id) } }
                    Row {
                        TextButton({ replyTo = r.id }) { Text(stringResource(R.string.notes_comment_reply)) }
                        if (canResolve) TextButton({ act { api.resolveComment(r.id, r.resolvedAt == null) } }) { Text(stringResource(if (r.resolvedAt == null) R.string.notes_comment_resolve else R.string.notes_comment_reopen)) }
                        if (r.resolvedAt != null) Text(stringResource(R.string.notes_resolved), Modifier.align(Alignment.CenterVertically), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    }
                    HorizontalDivider()
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(text, { text = it }, Modifier.weight(1f), placeholder = { Text(stringResource(R.string.notes_comment_hint)) }, maxLines = 4)
            IconButton({
                val body = text.trim(); val parent = replyTo
                if (body.isNotEmpty()) { text = ""; replyTo = null; act { api.addComment(noteId, Uuid7.generate(), body, parentId = parent) } }
            }) { Ic(ic.check, description = stringResource(R.string.notes_comment_send)) }
        }
    }
}

@Composable
private fun CommentRow(c: NoteComment, canDelete: Boolean, delete: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f)) {
            Text("${c.author ?: "?"} · ${when_(c.createdAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(c.body, style = MaterialTheme.typography.bodyLarge)
        }
        if (canDelete) IconButton(delete) { Ic(ic.trash, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 18.dp, description = stringResource(R.string.delete)) }
    }
}
