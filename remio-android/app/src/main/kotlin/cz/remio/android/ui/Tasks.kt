package cz.remio.android.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.smartOf
import cz.remio.core.model.Smart
import cz.remio.core.model.Task
import cz.remio.core.model.inSmart

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun TasksScreen(vm: MainViewModel, kind: String, arg: String, onBack: () -> Unit, onOpen: (String) -> Unit, notify: (String, () -> Unit) -> Unit, showBack: Boolean = true) {
    val data by vm.data.collectAsStateWithLifecycle()
    val sync by vm.syncState.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val d = data ?: return
    val smart = if (kind == "smart") smartOf(arg) else null
    val archive by vm.archive.collectAsStateWithLifecycle()
    val list = if (kind == "list") d.lists.find { it.id == arg } else null
    if (kind == "list" && list == null) { onBack(); return } // deleted meanwhile
    var showDone by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var leave by remember { mutableStateOf(false) }
    var editList by remember { mutableStateOf(false) }

    val color = when (smart) {
        Smart.SCHEDULED -> ScheduledColor; Smart.URGENT -> UrgentColor; Smart.ALL, Smart.DONE -> Color(0xFF5B5F66)
        else -> list?.let { parseColor(it.color, MaterialTheme.colorScheme.primary) } ?: MaterialTheme.colorScheme.primary
    }
    val title = when (smart) { Smart.TODAY -> R.string.today; Smart.SCHEDULED -> R.string.scheduled; Smart.ALL -> R.string.all; Smart.URGENT -> R.string.urgent; Smart.DONE -> R.string.done; null -> null }
        ?.let { stringResource(it) } ?: if (kind == "tag") "#" + (d.tags.find { it.key == arg }?.name ?: arg) else list?.name.orEmpty()

    val top = d.tasks.filter { it.parentId == null }
    val shown = when {
        smart != null -> top.filter { it.inSmart(smart, d.today) }
        kind == "tag" -> top.filter { t -> t.completedAt == null && d.tagsOf[t.id]?.any { it.key == arg } == true }
        else -> top.filter { it.listId == arg && (showDone || it.completedAt == null) }
    }.sortedWith(compareBy<Task> { it.completedAt != null }.thenBy { if (smart == Smart.TODAY) it.remindDate else "" }.thenBy { it.position }.thenBy { it.id })
    val doneCount = top.count { it.listId == arg && it.completedAt != null }
    val listNames = d.lists.associate { it.id to it.name }
    val names by vm.memberNames.collectAsStateWithLifecycle()
    val taskDeleted = stringResource(R.string.task_deleted)
    val listDeleted = list?.let { stringResource(R.string.list_deleted, it.name) }.orEmpty()

    if (editList && list != null) EditListDialog(list, { editList = false }) { n, c, i -> vm.updateList(list, n, c, i); editList = false }
    if (leave && list != null) LeaveDialog(list.name, { leave = false }) { leave = false; vm.leaveList(list.id, d.userId) { onBack() } }

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (showBack) IconButton(onBack) { Ic(ic.back, description = stringResource(R.string.back)) } else Box(Modifier.size(48.dp))
            Box(Modifier.weight(1f))
            if (list != null) Box {
                IconButton({ menu = true }) { Ic(ic.dots, description = stringResource(R.string.more)) }
                DropdownMenu(menu, { menu = false }) {
                    DropdownMenuItem({ Text(stringResource(R.string.show_done) + " ($doneCount)") }, { menu = false; showDone = !showDone }, leadingIcon = { Ic(ic.circleCheck) })
                    DropdownMenuItem({ Text(stringResource(R.string.mark_all_done)) }, { menu = false; vm.completeAll(list.id) }, enabled = shown.any { it.completedAt == null }, leadingIcon = { Ic(ic.checks) })
                    DropdownMenuItem({ Text(stringResource(R.string.edit_list)) }, { menu = false; editList = true }, leadingIcon = { Ic(R.drawable.ic_pencil) })
                    DropdownMenuItem({ Text(stringResource(R.string.share)) }, { menu = false; onOpen("share:${list.id}") }, leadingIcon = { Ic(ic.users) })
                    if (d.owned(list.id)) DropdownMenuItem({ Text(stringResource(R.string.delete_list), color = MaterialTheme.colorScheme.error) }, {
                        menu = false; vm.deleteList(list); onBack()
                        notify(listDeleted) { vm.restoreList(list) }
                    }, leadingIcon = { Ic(ic.trash, tint = MaterialTheme.colorScheme.error) })
                    else DropdownMenuItem({ Text(stringResource(R.string.leave_list), color = MaterialTheme.colorScheme.error) }, { menu = false; leave = true }, leadingIcon = { Ic(ic.logout, tint = MaterialTheme.colorScheme.error) })
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.Bottom) {
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.headlineLarge, color = color, fontWeight = FontWeight.Medium)
            Text(shown.count { it.completedAt == null }.toString(), style = MaterialTheme.typography.headlineMedium, color = color)
        }
        LazyColumn(Modifier.weight(1f)) {
            if (shown.isEmpty()) item {
                Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Ic(ic.circleCheck, tint = color, size = 48.dp)
                    Text(stringResource(if (smart == Smart.TODAY) R.string.all_done else R.string.no_tasks), Modifier.padding(top = 16.dp), style = MaterialTheme.typography.titleLarge)
                    if (smart == null) Text(stringResource(R.string.no_tasks_text), Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (smart == Smart.DONE) {
                items(archive.tasks, key = { "a" + it.id }) { t -> TaskRow(t, emptyList(), listNames[t.listId], color, d.today, onToggle = {}, readOnly = true) }
                if (archive.more) item("older") { TextButton({ vm.loadArchive() }, Modifier.padding(horizontal = 8.dp), enabled = !archive.busy) { Text(stringResource(R.string.load_older)) } }
            }
            val groups = if (smart == Smart.TODAY) shown.groupBy { it.completedAt == null && (it.remindDate ?: "") < d.today } else mapOf(false to shown)
            groups.toSortedMap(compareByDescending { it }).forEach { (overdue, rows) ->
                if (smart == Smart.TODAY) item("h$overdue") {
                    Text(stringResource(if (overdue) R.string.overdue else R.string.today), Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall,
                        color = if (overdue) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                items(rows, key = { it.id }) { t ->
                    var rowMenu by remember { mutableStateOf(false) }
                    Box {
                        TaskRow(t, d.tasks.filter { it.parentId == t.id }, if (smart != null && smart != Smart.ALL || kind != "list") listNames[t.listId] else null, color, d.today,
                            onToggle = { vm.toggleDone(t) }, assignee = assigneeName(t, d, names), tags = d.tagsOf[t.id].orEmpty(), modifier = Modifier.combinedClickable(onClick = { onOpen("task:${t.id}") }, onLongClick = { rowMenu = true }))
                        DropdownMenu(rowMenu, { rowMenu = false }) {
                            DropdownMenuItem({ Text(stringResource(if (t.completedAt != null) R.string.undo else R.string.done)) }, { rowMenu = false; vm.toggleDone(t) }, leadingIcon = { Ic(ic.circleCheck) })
                            DropdownMenuItem({ Text(stringResource(R.string.delete), color = MaterialTheme.colorScheme.error) }, {
                                rowMenu = false
                                val gone = vm.deleteTask(t)
                                notify(taskDeleted) { vm.restoreTasks(gone) }
                            }, leadingIcon = { Ic(ic.trash, tint = MaterialTheme.colorScheme.error) })
                        }
                    }
                }
            }
        }
        SyncLine(sync, pending) { vm.sync() }
        if (smart != Smart.DONE && kind != "tag") {
            val target = list?.id ?: d.lists.firstOrNull()?.id
            var text by remember { mutableStateOf("") }
            Surface(tonalElevation = 3.dp) {
                OutlinedTextField(
                    text, { text = it }, Modifier.fillMaxWidth().padding(12.dp), singleLine = true, placeholder = { Text(stringResource(R.string.task_hint)) },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { if (target != null && text.isNotBlank()) { vm.addSmart(target, text); text = "" } }),
                    shape = CircleShape,
                )
            }
        }
    }
}

@Composable
fun TaskRow(t: Task, subtasks: List<Task>, listName: String?, color: Color, today: String, onToggle: () -> Unit, modifier: Modifier = Modifier, assignee: String? = null, tags: List<cz.remio.core.model.Tag> = emptyList(), readOnly: Boolean = false) {
    val done = t.completedAt != null
    Row(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Box(
            Modifier.size(24.dp).clip(CircleShape).then(if (done) Modifier.background(color) else Modifier.border(2.dp, color, CircleShape)).then(if (readOnly) Modifier else Modifier.clickable(onClick = onToggle)),
            Alignment.Center,
        ) { if (done) Ic(ic.check, tint = Color.White, size = 16.dp) }
        Column(Modifier.weight(1f)) {
            Row {
                if (t.priority > 0) Text("!".repeat(t.priority) + " ", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                Text(t.title, style = MaterialTheme.typography.bodyLarge, textDecoration = if (done) TextDecoration.LineThrough else null,
                    color = if (done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
            }
            val meta = buildList {
                t.remindDate?.let { add(it + (t.remindTime?.let { tm -> " $tm" } ?: "")) }
                if (subtasks.isNotEmpty()) add("${subtasks.count { it.completedAt != null }}/${subtasks.size}")
                listName?.let(::add)
            }
            if (meta.isNotEmpty() || t.urgent || t.recurring || tags.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                val rd = t.remindDate
                val late = !done && rd != null && rd < today
                meta.forEachIndexed { i, m -> Text(m, style = MaterialTheme.typography.bodySmall, color = if (i == 0 && late) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant) }
                tags.forEach { g -> Text("#" + g.name, style = MaterialTheme.typography.bodySmall, color = parseColor(g.color, MaterialTheme.colorScheme.tertiary), fontWeight = FontWeight.Medium) }
                if (t.recurring) Ic(ic.repeat, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 14.dp)
                if (t.urgent) Row(verticalAlignment = Alignment.CenterVertically) { Ic(ic.alarm, tint = UrgentColor, size = 14.dp); Text(stringResource(R.string.urgent), style = MaterialTheme.typography.bodySmall, color = UrgentColor) }
                if (t.flagged) Ic(ic.flag, tint = Color(0xFFC46F00), size = 14.dp)
                assignee?.let { Avatar(it, 20) }
            }
        }
    }
}

/** Name of the assignee when it is somebody else, for the small avatar in a row. */
fun assigneeName(t: Task, d: cz.remio.android.Data, names: Map<String, List<cz.remio.android.MemberUi>>): String? {
    val a = t.assigneeId ?: return null
    if (a == d.userId || !d.shared(t.listId)) return null
    return names[t.listId]?.find { it.id == a }?.name?.ifBlank { null } ?: "?"
}
