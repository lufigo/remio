package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.material3.FilledTonalButton
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Arrangement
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
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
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
    var stop by remember { mutableStateOf(false) }
    val tabler = rememberTabler()
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    LaunchedEffect(listId) { vm.loadMembers(listId) }
    LaunchedEffect(query) {
        found = emptyList()
        if (query.trim().length >= 2) { delay(300); found = vm.searchUsers(query.trim()).filter { u -> members.none { it.id == u.id } } }
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, tint = onSv, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.share_list), Modifier.padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Row(Modifier.padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                ListCircle(parseColor(list.color, MaterialTheme.colorScheme.primary), tabler?.get(list.icon), 56.dp, 28.dp)
                Column {
                    Text(list.name, style = MaterialTheme.typography.headlineSmall)
                    Text(
                        if (members.size > 1) pluralStringResource(R.plurals.shared_with_n, members.size - 1, members.size - 1) else stringResource(R.string.not_shared),
                        style = MaterialTheme.typography.bodyMedium, color = onSv,
                    )
                }
            }
            SectionLabel(stringResource(R.string.members), height = 36.dp, bottom = 4.dp)
            Grp {
                members.forEachIndexed { i, m ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(m.name.ifBlank { "?" })
                        Column(Modifier.weight(1f)) {
                            Text(m.name + if (m.id == d.userId) " (${stringResource(R.string.you)})" else "", style = MaterialTheme.typography.bodyLarge)
                            Text(stringResource(if (m.owner) R.string.owner else R.string.member_can_edit), style = MaterialTheme.typography.bodyMedium, color = onSv)
                        }
                        if (owner && !m.owner) IconButton({ vm.removeMember(listId, m.id) }) { Ic(ic.x, tint = onSv, description = stringResource(R.string.remove)) }
                    }
                    if (i < members.lastIndex) GrpDivider()
                }
            }
            if (owner) {
                SectionLabel(stringResource(R.string.invite), height = 36.dp, bottom = 4.dp)
                OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp), singleLine = true, label = { Text(stringResource(R.string.search_people)) })
                if (found.isNotEmpty()) Grp(Modifier.padding(top = 12.dp)) {
                    found.forEachIndexed { i, u ->
                        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Avatar(u.displayName.ifBlank { "?" })
                            Column(Modifier.weight(1f)) {
                                Text(u.displayName, style = MaterialTheme.typography.bodyLarge)
                                Text(stringResource(R.string.pocketid_account), style = MaterialTheme.typography.bodyMedium, color = onSv)
                            }
                            FilledTonalButton({ vm.addMember(listId, u.id); query = "" }, Modifier.height(32.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp)) { Text(stringResource(R.string.invite_button), style = MaterialTheme.typography.labelLarge) }
                        }
                        if (i < found.lastIndex) GrpDivider()
                    }
                }
                Note(stringResource(R.string.invite_note), Modifier.padding(top = 12.dp))
            }
            val tags = d.tags.filter { it.listId == listId }
            if (tags.isNotEmpty()) {
                SectionLabel(stringResource(R.string.list_tags), height = 36.dp, bottom = 4.dp)
                androidx.compose.foundation.layout.FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    tags.sortedBy { it.key }.forEach { g -> TagChip(g.name, g.color) }
                }
            }
            if (!owner) OutlinedButton({ leave = true }, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 24.dp).height(40.dp), border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Text(stringResource(R.string.leave_list), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.error)
            } else if (members.size > 1) OutlinedButton({ stop = true }, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 24.dp).height(40.dp), border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Text(stringResource(R.string.stop_sharing), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.error)
            }
            androidx.compose.foundation.layout.Spacer(Modifier.height(24.dp))
        }
    }
    if (leave) LeaveDialog(list.name, { leave = false }) { leave = false; vm.leaveList(listId, d.userId) { onBack() } }
    if (stop) AlertDialog(
        { stop = false }, title = { Text(stringResource(R.string.stop_sharing_title, list.name)) }, text = { Text(stringResource(R.string.stop_sharing_text)) },
        confirmButton = { TextButton({ stop = false; members.filter { !it.owner }.forEach { vm.removeMember(listId, it.id) } }) { Text(stringResource(R.string.stop_sharing), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton({ stop = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

/** Leaving cannot be undone by the member (the owner has to invite again), so it is one of the few confirmations (D-042). */
@Composable
fun LeaveDialog(name: String, onDismiss: () -> Unit, onLeave: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss, icon = { Ic(ic.logout, tint = MaterialTheme.colorScheme.error) },
    title = { Text(stringResource(R.string.leave_title, name)) }, text = { Text(stringResource(R.string.leave_text)) },
    confirmButton = { TextButton(onLeave) { Text(stringResource(R.string.leave), color = MaterialTheme.colorScheme.error) } },
    dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
)
