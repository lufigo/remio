package cz.remio.android.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.core.net.RemioApi
import cz.remio.core.net.UserRef
import cz.remio.core.notes.LinkRow
import cz.remio.core.notes.NotesApi
import cz.remio.core.notes.NotesException
import cz.remio.core.notes.Person
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * Who has access to a collection or to one note, and (for a note) its public links. The server decides who may change what;
 * a refusal comes back as an error message.
 */
@Composable
fun SharePage(notes: NotesApi, users: RemioApi, serverUrl: String, collection: Boolean, id: String, me: String, canManage: Boolean, failed: (Throwable) -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var people by remember { mutableStateOf<List<Person>>(emptyList()) }
    var links by remember { mutableStateOf<List<LinkRow>>(emptyList()) }
    var reload by remember { mutableStateOf(0) }
    var adding by remember { mutableStateOf(false) }
    var makingLink by remember { mutableStateOf(false) }
    var fresh by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(id, reload) {
        people = runCatching { notes.people(collection, id) }.onFailure(failed).getOrDefault(people)
        if (!collection && canManage) links = runCatching { notes.links(id) }.getOrDefault(links)
    }
    fun act(block: suspend () -> Unit) = scope.launch { runCatching { block() }.onFailure(failed); reload++ }

    LazyColumn(Modifier.fillMaxSize()) {
        item { Section(R.string.notes_people) }
        items(people, key = { it.userId }) { p ->
            var menu by remember { mutableStateOf(false) }
            Fr(ic.user, p.displayName.ifEmpty { "?" }, sub = stringResource(roleLabel(p.role)), subColor = MaterialTheme.colorScheme.onSurfaceVariant, onClick = if (canManage && p.role != "owner") ({ menu = true }) else null, trailing = {
                Box {
                    DropdownMenu(menu, { menu = false }) {
                        listOf("editor", "viewer").forEach { r -> DropdownMenuItem({ Text(stringResource(roleLabel(r))) }, { menu = false; act { notes.setRole(collection, id, p.userId, r) } }) }
                        DropdownMenuItem({ Text(stringResource(R.string.notes_remove)) }, { menu = false; act { notes.removePerson(collection, id, p.userId) } })
                    }
                }
            })
        }
        if (canManage) item { TextButton({ adding = true }, Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.notes_add_person)) } }
        else people.firstOrNull { it.userId == me && it.role != "owner" }?.let { item { TextButton({ act { notes.removePerson(collection, id, me) } }, Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.notes_leave)) } } }
        if (!collection && canManage) {
            item { Section(R.string.notes_public_links) }
            items(links, key = { it.id }) { l ->
                Fr(ic.link, stringResource(R.string.notes_link_created, when_(l.createdAt)), sub = listOfNotNull(l.expiresAt?.let { stringResource(R.string.notes_link_until, when_(it)) }, if (l.hasPassword) stringResource(R.string.notes_link_pw) else null).joinToString(" · ").ifEmpty { null }, subColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    trailing = { TextButton({ act { notes.revokeLink(l.id) } }) { Text(stringResource(R.string.notes_link_revoke)) } })
            }
            item { TextButton({ makingLink = true }, Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.notes_link_new)) } }
        }
    }
    if (adding) AddPersonDialog(users, people.map { it.userId }.toSet(), { adding = false }) { u -> act { notes.setRole(collection, id, u.id, "viewer") } }
    if (makingLink) NewLinkDialog({ makingLink = false }) { password, days ->
        scope.launch {
            try {
                val l = notes.createLink(id, password, days?.let { Instant.now().plus(it.toLong(), ChronoUnit.DAYS).toString() })
                val url = serverUrl.trimEnd('/') + l.path
                (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("link", url).apply { description.extras = android.os.PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) } })
                fresh = url
            } catch (e: NotesException) { failed(e) }
            reload++
        }
    }
    fresh?.let { url -> AlertDialog({ fresh = null }, confirmButton = { TextButton({ fresh = null }) { Text(stringResource(R.string.ok)) } }, title = { Text(stringResource(R.string.notes_link_copied)) }, text = { Text(url, style = MaterialTheme.typography.bodySmall) }) }
}

private fun roleLabel(role: String) = when (role) { "owner" -> R.string.notes_role_owner; "editor" -> R.string.notes_role_editor; else -> R.string.notes_role_viewer }

@Composable
private fun Section(title: Int) = Text(stringResource(title), Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)

@Composable
private fun AddPersonDialog(users: RemioApi, have: Set<String>, onDismiss: () -> Unit, onPick: (UserRef) -> Unit) {
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<UserRef>>(emptyList()) }
    LaunchedEffect(q) { if (q.length >= 2) { delay(300); found = runCatching { users.searchUsers(q) }.getOrDefault(emptyList()).filter { it.id !in have } } else found = emptyList() }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.notes_add_person)) },
        text = {
            Column {
                OutlinedTextField(q, { q = it }, singleLine = true, label = { Text(stringResource(R.string.notes_find_person)) })
                found.forEach { u -> TextButton({ onDismiss(); onPick(u) }) { Text(u.displayName) } }
            }
        },
        confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun NewLinkDialog(onDismiss: () -> Unit, onOk: (String?, Int?) -> Unit) {
    var password by remember { mutableStateOf("") }
    var days by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.notes_link_new)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(password, { password = it }, singleLine = true, label = { Text(stringResource(R.string.notes_link_password)) }, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
                OutlinedTextField(days, { days = it.filter(Char::isDigit).take(4) }, singleLine = true, label = { Text(stringResource(R.string.notes_link_days)) })
            }
        },
        confirmButton = { TextButton({ onDismiss(); onOk(password.ifEmpty { null }, days.toIntOrNull()?.takeIf { it > 0 }) }, enabled = password.isEmpty() || password.length >= 8) { Text(stringResource(R.string.ok)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}
