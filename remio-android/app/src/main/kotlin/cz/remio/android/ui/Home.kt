package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.model.Smart
import cz.remio.core.model.inSmart
import cz.remio.core.sync.SyncState

@Composable
fun HomeScreen(vm: MainViewModel, onOpen: (String) -> Unit) {
    val data by vm.data.collectAsStateWithLifecycle()
    val sync by vm.syncState.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    var menu by remember { mutableStateOf(false) }
    var newList by remember { mutableStateOf(false) }
    var newTask by remember { mutableStateOf(false) }
    val tabler = rememberTabler()
    val d = data ?: return
    val open = d.tasks.filter { it.parentId == null }

    Box(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = PaddingValues(bottom = 112.dp)) {
            item {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 4.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
                    IconButton({ vm.sync() }) { Ic(ic.refresh) }
                    Box {
                        IconButton({ menu = true }) { Ic(ic.dots, description = stringResource(R.string.more)) }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem({ Text(stringResource(R.string.trash)) }, { menu = false; onOpen("trash:") }, leadingIcon = { Ic(ic.trash) })
                            DropdownMenuItem({ Text(stringResource(R.string.reminders_menu)) }, { menu = false; onOpen("reminders:") }, leadingIcon = { Ic(ic.bell) })
                            DropdownMenuItem({ Text(stringResource(R.string.sign_out)) }, { menu = false; vm.signOut() }, leadingIcon = { Ic(ic.logout) })
                        }
                    }
                }
            }
            item {
                val tiles = listOf(
                    Triple(Smart.TODAY, R.string.today, ic.cal to MaterialTheme.colorScheme.primary),
                    Triple(Smart.SCHEDULED, R.string.scheduled, ic.cal to ScheduledColor),
                    Triple(Smart.ALL, R.string.all, ic.inbox to Color(0xFF44474E)),
                    Triple(Smart.URGENT, R.string.urgent, ic.alarm to UrgentColor),
                )
                Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    tiles.chunked(2).forEach { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            row.forEach { (smart, label, iconColor) -> Tile(Modifier.weight(1f), stringResource(label), iconColor.first, iconColor.second, open.count { it.inSmart(smart, d.today) }) { onOpen("smart:${smart.name.lowercase()}") } }
                        }
                    }
                    Tile(Modifier.fillMaxWidth(), stringResource(R.string.done), ic.check, Color(0xFF5B5F66), open.count { it.completedAt != null }, wide = true) { onOpen("smart:done") }
                }
            }
            item {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.my_lists), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                    TextButton({ newList = true }) { Text(stringResource(R.string.new_list)) }
                }
            }
            items(d.lists, key = { it.id }) { l ->
                Row(Modifier.fillMaxWidth().clickable { onOpen("list:${l.id}") }.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(CircleShape).background(parseColor(l.color, MaterialTheme.colorScheme.primary)), Alignment.Center) { ListIcon(tabler?.get(l.icon)) }
                    Column(Modifier.weight(1f).padding(start = 16.dp)) {
                        Text(l.name, style = MaterialTheme.typography.bodyLarge)
                        if (d.shared(l.id)) {
                            val others = vm.memberNames.collectAsStateWithLifecycle().value[l.id].orEmpty().filter { it.id != d.userId }
                            val ownerName = others.find { it.owner }?.name
                            val sub = if (d.owned(l.id)) stringResource(R.string.shared_with, others.joinToString { it.name }.ifBlank { "…" }) else stringResource(R.string.shared_by, ownerName ?: "…")
                            Text(sub, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    if (d.shared(l.id)) Ic(ic.users, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 20.dp, modifier = Modifier.padding(end = 8.dp))
                    Text(open.count { it.listId == l.id && it.completedAt == null }.toString(), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (d.tags.isNotEmpty()) {
                item { Text(stringResource(R.string.tags), Modifier.padding(start = 16.dp, top = 12.dp, bottom = 8.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary) }
                item {
                    androidx.compose.foundation.layout.FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        d.tags.distinctBy { it.key }.sortedBy { it.key }.forEach { g ->
                            androidx.compose.material3.AssistChip({ onOpen("tag:${g.key}") }, label = { Text("#" + g.name) })
                        }
                    }
                }
            }
            item { SyncLine(sync, pending) { vm.sync() } }
        }
        ExtendedFloatingActionButton({ newTask = true }, Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(16.dp)) {
            Ic(ic.plus); Text(stringResource(R.string.new_task), Modifier.padding(start = 12.dp))
        }
    }

    if (newList) NewListDialog({ newList = false }) { name, color -> vm.createList(name, color); newList = false }
    if (newTask) NewTaskDialog(d.lists, { newTask = false }) { listId, title -> vm.addSmart(listId, title); newTask = false }
}

@Composable
private fun Tile(modifier: Modifier, label: String, icon: Int, color: Color, count: Int, wide: Boolean = false, onClick: () -> Unit) {
    Row(
        modifier.height(if (wide) 60.dp else 72.dp).clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceContainer).clickable(onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(34.dp).clip(CircleShape).background(color), Alignment.Center) { Ic(icon, tint = Color.White, size = 20.dp) }
        Text(label, Modifier.weight(1f).padding(start = 10.dp), style = MaterialTheme.typography.titleSmall, maxLines = 1)
        Text(count.toString(), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun SyncLine(sync: SyncState, pending: Int, onSync: () -> Unit) {
    val text = when (sync) {
        SyncState.Syncing -> stringResource(R.string.syncing)
        SyncState.Offline -> stringResource(R.string.offline)
        SyncState.AuthRequired -> stringResource(R.string.login_again_title)
        is SyncState.Failed -> stringResource(R.string.sync_failed, sync.code)
        SyncState.Idle -> if (pending > 0) stringResource(R.string.sync_pending, pending) else stringResource(R.string.synced)
    }
    val ok = sync == SyncState.Idle && pending == 0
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(if (ok) Color(0xFF1B8A3D) else Color(0xFFC46F00)))
        Text(text, Modifier.weight(1f).padding(start = 8.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onSync) { Text(stringResource(R.string.sync_now)) }
    }
}

@Composable
fun NewListDialog(onDismiss: () -> Unit, onCreate: (String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var color by remember { mutableStateOf(ListColors[0]) }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.new_list)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text(stringResource(R.string.list_name)) }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ListColors.take(6).forEach { c ->
                        Box(Modifier.size(32.dp).clip(CircleShape).background(parseColor(c, Color.Gray)).clickable { color = c }, Alignment.Center) { if (c == color) Ic(ic.check, tint = Color.White, size = 18.dp) }
                    }
                }
            }
        },
        confirmButton = { TextButton({ onCreate(name, color) }, enabled = name.isNotBlank()) { Text(stringResource(R.string.create)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
fun NewTaskDialog(lists: List<cz.remio.core.model.TaskList>, onDismiss: () -> Unit, onAdd: (String, String) -> Unit) {
    var title by remember { mutableStateOf("") }
    var listId by remember { mutableStateOf(lists.firstOrNull()?.id) }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.new_task)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(title, { title = it }, label = { Text(stringResource(R.string.task_hint_smart)) }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { lists.take(3).forEach { l -> FilterChip(listId == l.id, { listId = l.id }, label = { Text(l.name, maxLines = 1) }) } }
            }
        },
        confirmButton = { TextButton({ listId?.let { onAdd(it, title) } }, enabled = title.isNotBlank() && listId != null) { Text(stringResource(R.string.create)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
fun EditListDialog(list: cz.remio.core.model.TaskList, onDismiss: () -> Unit, onSave: (String, String, String?) -> Unit) {
    var name by remember { mutableStateOf(list.name) }
    var color by remember { mutableStateOf(list.color ?: ListColors[0]) }
    var icon by remember { mutableStateOf(list.icon) }
    var picker by remember { mutableStateOf(false) }
    val tabler = rememberTabler()
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.edit_list)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text(stringResource(R.string.list_name)) }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ListColors.take(6).forEach { c -> Box(Modifier.size(32.dp).clip(CircleShape).background(parseColor(c, Color.Gray)).clickable { color = c }, Alignment.Center) { if (c == color) Ic(ic.check, tint = Color.White, size = 18.dp) } }
                }
                Row(Modifier.fillMaxWidth().clickable { picker = true }, verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(CircleShape).background(parseColor(color, Color.Gray)), Alignment.Center) { ListIcon(tabler?.get(icon), 22.dp) }
                    Text(stringResource(R.string.icon), Modifier.weight(1f).padding(start = 16.dp)); Text(icon ?: stringResource(R.string.icon_default), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        confirmButton = { TextButton({ onSave(name, color, icon) }, enabled = name.isNotBlank()) { Text(stringResource(R.string.save)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
    if (picker) IconPickerDialog(icon, parseColor(color, Color.Gray), { picker = false }) { icon = it; picker = false }
}

/** The icon of a list in white on its colour: the chosen Tabler icon, or the default list icon. */
@Composable
fun ListIcon(icon: cz.remio.core.model.TablerIndex.Icon?, size: androidx.compose.ui.unit.Dp = 20.dp) {
    if (icon != null) TablerIcon(icon, tint = Color.White, size = size) else Ic(ic.list, tint = Color.White, size = size)
}
