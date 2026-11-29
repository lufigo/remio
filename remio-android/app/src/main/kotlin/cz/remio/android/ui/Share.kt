package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.net.UserRef
import kotlinx.coroutines.delay

@Composable
fun Avatar(name: String, size: Int = 40) {
    Box(Modifier.size(size.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer), Alignment.Center) {
        Text(name.take(1).uppercase(), color = MaterialTheme.colorScheme.onPrimaryContainer, style = if (size >= 40) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelSmall)
    }
}

/** Members of a list and, for the owner, inviting people (D-004). Adding takes effect at once, without the invitee confirming. */
@Composable
fun ShareScreen(vm: MainViewModel, listId: String, onBack: () -> Unit) {
    val data by vm.data.collectAsStateWithLifecycle()
    val names by vm.memberNames.collectAsStateWithLifecycle()
    val d = data ?: return
    val list = d.lists.find { it.id == listId }
    if (list == null) { onBack(); return } // left or removed
    val owner = d.owned(listId)
    val members = names[listId].orEmpty().ifEmpty { d.members[listId].orEmpty().map { cz.remio.android.MemberUi(it.userId, if (it.userId == d.userId) d.myName else "", it.role == "owner") } }
    var query by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<UserRef>>(emptyList()) }
    var leave by remember { mutableStateOf(false) }
    LaunchedEffect(listId) { vm.loadMembers(listId) }
    LaunchedEffect(query) {
        found = emptyList()
        if (query.trim().length >= 2) { delay(300); found = vm.searchUsers(query.trim()).filter { u -> members.none { it.id == u.id } } }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, description = stringResource(R.string.back)) }
            Column { Text(stringResource(R.string.share), style = MaterialTheme.typography.titleLarge); Text(list.name, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        LazyColumn(Modifier.weight(1f)) {
            items(members, key = { it.id }) { m ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(m.name.ifBlank { "?" })
                    Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                        Text(m.name + if (m.id == d.userId) " (${stringResource(R.string.you)})" else "")
                        Text(stringResource(if (m.owner) R.string.owner else R.string.member), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (owner && !m.owner) IconButton({ vm.removeMember(listId, m.id) }) { Ic(ic.x, description = stringResource(R.string.remove)) }
                }
            }
            if (owner) {
                item {
                    Text(stringResource(R.string.add_people), Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
                    OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), singleLine = true, placeholder = { Text(stringResource(R.string.search_people)) })
                }
                items(found, key = { "u" + it.id }) { u ->
                    Row(Modifier.fillMaxWidth().clickable { vm.addMember(listId, u.id); query = "" }.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(u.displayName.ifBlank { "?" }); Text(u.displayName, Modifier.weight(1f).padding(start = 16.dp)); Ic(ic.plus)
                    }
                }
            } else item {
                OutlinedButton({ leave = true }, Modifier.padding(16.dp).fillMaxWidth()) { Ic(ic.logout, tint = MaterialTheme.colorScheme.error); Text(stringResource(R.string.leave_list), Modifier.padding(start = 8.dp), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
    if (leave) LeaveDialog(list.name, { leave = false }) { leave = false; vm.leaveList(listId, d.userId) { onBack() } }
}

/** Leaving cannot be undone by the member (the owner has to invite again), so it is one of the few confirmations (D-042). */
@Composable
fun LeaveDialog(name: String, onDismiss: () -> Unit, onLeave: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss, icon = { Ic(ic.logout, tint = MaterialTheme.colorScheme.error) },
    title = { Text(stringResource(R.string.leave_title, name)) }, text = { Text(stringResource(R.string.leave_text)) },
    confirmButton = { TextButton(onLeave) { Text(stringResource(R.string.leave), color = MaterialTheme.colorScheme.error) } },
    dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
)
