package cz.remio.android.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.animation.core.tween
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.Data
import cz.remio.android.MainViewModel
import cz.remio.android.MemberUi
import cz.remio.android.R
import cz.remio.android.smartOf
import cz.remio.core.model.Smart
import cz.remio.core.model.Task
import cz.remio.core.model.inSmart
import cz.remio.core.sync.SyncState
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
fun TasksScreen(vm: MainViewModel, kind: String, arg: String, onBack: () -> Unit, onOpen: (String) -> Unit, notify: (String, () -> Unit) -> Unit, rail: Boolean = false) {
    val data by vm.data.collectAsStateWithLifecycle()
    val sync by vm.syncState.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val archive by vm.archive.collectAsStateWithLifecycle()
    val names by vm.memberNames.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val d = data ?: return
    val smart = if (kind == "smart") smartOf(arg) else null
    val list = if (kind == "list") d.lists.find { it.id == arg } else null
    if (kind == "list" && list == null) { onBack(); return } // deleted meanwhile
    var showDone by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var leave by remember { mutableStateOf(false) }
    var editList by remember { mutableStateOf(false) }
    var addTask by remember { mutableStateOf(false) }
    var filter by rememberSaveable(kind, arg) { mutableStateOf("all") }

    val accent = when (smart) {
        Smart.SCHEDULED -> Tiles.of("scheduled").accent; Smart.URGENT -> Tiles.of("urgent").accent; Smart.ALL -> Tiles.of("all").accent; Smart.DONE -> Tiles.of("done").accent
        else -> list?.let { parseColor(it.color, MaterialTheme.colorScheme.primary) } ?: MaterialTheme.colorScheme.primary
    }
    val title = when (smart) { Smart.TODAY -> R.string.today; Smart.SCHEDULED -> R.string.scheduled; Smart.ALL -> R.string.all; Smart.URGENT -> R.string.urgent; Smart.DONE -> R.string.done; null -> null }
        ?.let { stringResource(it) } ?: if (kind == "tag") "#" + (d.tags.find { it.key == arg }?.name ?: arg) else list?.name.orEmpty()

    val top = d.tasks.filter { it.parentId == null }
    val base = when {
        smart == Smart.DONE -> top.filter { it.completedAt != null }.sortedByDescending { it.completedAt } + archive.tasks
        smart != null -> top.filter { it.inSmart(smart, d.today) }
        kind == "tag" -> top.filter { t -> t.completedAt == null && d.tagsOf[t.id]?.any { it.key == arg } == true }
        else -> top.filter { it.listId == arg && (showDone || it.completedAt == null) }
    }
    val chipTags = base.flatMap { d.tagsOf[it.id].orEmpty() }.distinctBy { it.key }.sortedBy { it.key }
    val filtered = base.filter { t ->
        when {
            filter == "urgent" -> t.urgent
            filter == "flagged" -> t.flagged
            filter.startsWith("tag:") -> d.tagsOf[t.id]?.any { it.key == filter.removePrefix("tag:") } == true
            else -> true
        }
    }
    val shown = if (smart == Smart.DONE) filtered else filtered.sortedWith(compareBy<Task> { it.completedAt != null }.thenBy { if (smart == Smart.TODAY) it.remindDate else "" }.thenBy { it.position }.thenBy { it.id })
    val doneCount = top.count { it.listId == arg && it.completedAt != null }
    val listById = d.lists.associateBy { it.id }
    val taskDeleted = stringResource(R.string.task_deleted)
    val listDeleted = list?.let { stringResource(R.string.list_deleted, it.name) }.orEmpty()
    val openCount = shown.count { it.completedAt == null }

    if (editList && list != null) EditListDialog(list, { editList = false }) { n, c, i -> vm.updateList(list, n, c, i); editList = false }
    if (leave && list != null) LeaveDialog(list.name, { leave = false }) { leave = false; vm.leaveList(list.id, d.userId) { onBack() } }
    if (addTask) QuickAddSheet(vm, d, defaultListId = list?.id, onDismiss = { addTask = false })

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            // .bar; next to the rail a smart view has nothing to put there, so the title moves up
            if (rail && list == null) Box(Modifier.height(16.dp)) else Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (!rail) IconButton(onBack) { Ic(ic.back, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.back)) } else Box(Modifier.size(48.dp))
                Box(Modifier.weight(1f))
                if (!rail) IconButton({ onOpen("search:") }) { Ic(ic.search, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.search)) }
                if (list != null) Box {
                    IconButton({ menu = true }) { Ic(ic.dots, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.more)) }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem({ Text(stringResource(R.string.mark_all_done)) }, { menu = false; vm.completeAll(list.id) }, enabled = shown.any { it.completedAt == null }, leadingIcon = { Ic(ic.checks) })
                        DropdownMenuItem({ Text(stringResource(R.string.show_done) + " ($doneCount)") }, { menu = false; showDone = !showDone }, leadingIcon = { Ic(ic.circleCheck) })
                        DropdownMenuItem({ Text(stringResource(R.string.edit_list)) }, { menu = false; editList = true }, leadingIcon = { Ic(ic.edit) })
                        DropdownMenuItem({ Text(stringResource(R.string.share)) }, { menu = false; onOpen("share:${list.id}") }, leadingIcon = { Ic(ic.users) })
                        if (d.owned(list.id)) DropdownMenuItem({ Text(stringResource(R.string.delete_list), color = MaterialTheme.colorScheme.error) }, {
                            menu = false; vm.deleteList(list); onBack()
                            notify(listDeleted) { vm.restoreList(list) }
                        }, leadingIcon = { Ic(ic.trash, tint = MaterialTheme.colorScheme.error) })
                        else DropdownMenuItem({ Text(stringResource(R.string.leave_list), color = MaterialTheme.colorScheme.error) }, { menu = false; leave = true }, leadingIcon = { Ic(ic.logout, tint = MaterialTheme.colorScheme.error) })
                    }
                } else Box(Modifier.size(48.dp))
            }
            // offline banner (design: Stav synchronizace)
            androidx.compose.animation.AnimatedVisibility(
                sync == SyncState.Offline || sync is SyncState.Failed,
                enter = androidx.compose.animation.expandVertically(tween(Motion.BASE, easing = Motion.EaseOut)) + androidx.compose.animation.fadeIn(tween(Motion.BASE, easing = Motion.EaseOut)),
                exit = androidx.compose.animation.shrinkVertically(tween(Motion.FAST, easing = Motion.EaseOut)) + androidx.compose.animation.fadeOut(tween(Motion.FAST)),
            ) { Row(
                Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp).fillMaxWidth().height(40.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.errorContainer).padding(horizontal = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically,
            ) {
                Ic(ic.alert, tint = MaterialTheme.colorScheme.onErrorContainer, size = 16.dp)
                Text(stringResource(R.string.offline_banner, pending), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onErrorContainer)
            } }
            // .lg: the big coloured title with the count
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp), verticalAlignment = Alignment.Bottom) {
                Text(title, Modifier.weight(1f), style = MaterialTheme.typography.headlineLarge.copy(fontWeight = FontWeight.Medium), color = accent, maxLines = 1)
                CountText(openCount, MaterialTheme.typography.headlineLarge.copy(fontWeight = FontWeight.Medium), accent)
            }
            // filters
            if (smart != Smart.DONE) Row(Modifier.horizontalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(filter == "all", { filter = "all" }, colors = chipColors(), label = { Text(stringResource(R.string.all)) }, leadingIcon = { if (filter == "all") Ic(ic.check, size = 18.dp) })
                FilterChip(filter == "urgent", { filter = if (filter == "urgent") "all" else "urgent" }, colors = chipColors(), label = { Text(stringResource(R.string.urgent)) }, leadingIcon = { Ic(if (filter == "urgent") ic.check else ic.alarm, size = 18.dp) })
                FilterChip(filter == "flagged", { filter = if (filter == "flagged") "all" else "flagged" }, colors = chipColors(), label = { Text(stringResource(R.string.flagged)) }, leadingIcon = { Ic(if (filter == "flagged") ic.check else ic.flag, size = 18.dp) })
                chipTags.forEach { g -> FilterChip(filter == "tag:${g.key}", { filter = if (filter == "tag:${g.key}") "all" else "tag:${g.key}" }, colors = chipColors(), label = { Text("#" + g.name) }) }
            }
            val overdueLabel = stringResource(R.string.overdue)
            val todayLabel = stringResource(R.string.today)
            LazyColumn(Modifier.weight(1f), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 96.dp)) {
                if (shown.isEmpty()) item {
                    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Ic(ic.circleCheck, tint = accent, size = 48.dp)
                        Text(stringResource(if (smart == Smart.TODAY) R.string.all_done else R.string.no_tasks), Modifier.padding(top = 16.dp), style = MaterialTheme.typography.titleLarge)
                        if (smart == null) Text(stringResource(R.string.no_tasks_text), Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                val groups: List<Pair<String?, List<Task>>> = when {
                    smart == Smart.TODAY -> shown.groupBy { it.completedAt == null && (it.remindDate ?: "") < d.today }.toSortedMap(compareByDescending { it })
                        .map { (late, rows) -> (if (late) overdueLabel else todayLabel) to rows }
                    smart == Smart.DONE -> shown.groupBy { doneGroup(ctx, it, d.today) }.toList()
                    else -> listOf(null to shown)
                }
                groups.forEach { (label, rows) ->
                    if (label != null) item("h$label") { GroupHeader(label, late = label == overdueLabel) }
                    items(rows, key = { it.id }) { t ->
                        var rowMenu by remember { mutableStateOf(false) }
                        val color = parseColor(listById[t.listId]?.color, MaterialTheme.colorScheme.primary)
                        val inArchive = archive.tasks.any { it.id == t.id }
                        Column(rowMotion()) {
                        Box {
                            TaskRow(
                                t, d.tasks.filter { it.parentId == t.id }, if (list == null) listById[t.listId]?.name else null, color, d.today,
                                onToggle = { vm.toggleDone(t) }, assignee = assigneeName(t, d, names), tags = d.tagsOf[t.id].orEmpty(), attachments = d.attachments[t.id]?.size ?: 0,
                                readOnly = inArchive,
                                modifier = Modifier.combinedClickable(onClick = { if (!inArchive) onOpen("task:${t.id}") }, onLongClick = { if (!inArchive) rowMenu = true }),
                            )
                            DropdownMenu(rowMenu, { rowMenu = false }) {
                                DropdownMenuItem({ Text(stringResource(if (t.completedAt != null) R.string.reopen else R.string.complete)) }, { rowMenu = false; vm.toggleDone(t) }, leadingIcon = { Ic(ic.circleCheck) })
                                DropdownMenuItem({ Text(stringResource(R.string.edit)) }, { rowMenu = false; onOpen("task:${t.id}") }, leadingIcon = { Ic(ic.edit) })
                                DropdownMenuItem({ Text(stringResource(R.string.delete), color = MaterialTheme.colorScheme.error) }, {
                                    rowMenu = false
                                    val gone = vm.deleteTask(t)
                                    notify(taskDeleted) { vm.restoreTasks(gone) }
                                }, leadingIcon = { Ic(ic.trash, tint = MaterialTheme.colorScheme.error) })
                            }
                        }
                        if (t.id != rows.last().id) HorizontalDivider(Modifier.padding(start = 56.dp, end = 16.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = .5f))
                        }
                    }
                }
                if (smart == Smart.DONE) item("older") {
                    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp)) {
                        if (archive.more) FilledTonalButton({ vm.loadArchive() }, Modifier.fillMaxWidth(), enabled = !archive.busy) { Text(stringResource(R.string.load_older), style = MaterialTheme.typography.labelLarge) }
                        Text(stringResource(R.string.archive_note), Modifier.padding(8.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                    }
                }
            }
        }
        if (smart != Smart.DONE && !rail) ExtendedFloatingActionButton({ addTask = true }, Modifier.align(Alignment.BottomEnd).padding(16.dp), containerColor = TasksColor, contentColor = Color.White) {
            Ic(ic.plus); Text(stringResource(R.string.new_task), Modifier.padding(start = 12.dp), style = MaterialTheme.typography.labelLarge)
        }
    }
}

private fun doneGroup(ctx: android.content.Context, t: Task, today: String): String {
    val at = runCatching { Instant.parse(t.completedAt).atZone(ZoneId.systemDefault()).toLocalDate() }.getOrNull() ?: return ctx.getString(R.string.done)
    if (at == LocalDate.parse(today)) return ctx.getString(R.string.today)
    return at.format(DateTimeFormatter.ofPattern("LLLL yyyy", Locale.getDefault())).replaceFirstChar { it.titlecase() }
}

/** `.task`: a round checkbox in the colour of the list, the title with priority marks and one line of facts. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TaskRow(
    t: Task, subtasks: List<Task>, listName: String?, color: Color, today: String, onToggle: () -> Unit, modifier: Modifier = Modifier,
    assignee: String? = null, tags: List<cz.remio.core.model.Tag> = emptyList(), attachments: Int = 0, readOnly: Boolean = false, highlight: String? = null,
) {
    val ctx = LocalContext.current
    val done = t.completedAt != null
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    Row(modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        val fill by androidx.compose.animation.animateColorAsState(if (done) color else Color.Transparent, tween(Motion.BASE, easing = Motion.EaseOut), label = "fill")
        val titleColor by androidx.compose.animation.animateColorAsState(if (done) onSv else MaterialTheme.colorScheme.onSurface, tween(Motion.BASE, easing = Motion.EaseOut), label = "title")
        Box(
            Modifier.size(24.dp).clip(CircleShape).background(fill).border(2.dp, color, CircleShape).then(if (readOnly) Modifier else Modifier.clickable(onClick = onToggle)),
            Alignment.Center,
        ) {
            androidx.compose.animation.AnimatedVisibility(
                done, enter = androidx.compose.animation.scaleIn(tween(160, easing = Motion.EaseOut), initialScale = 0.6f) + androidx.compose.animation.fadeIn(tween(160)),
                exit = androidx.compose.animation.fadeOut(tween(Motion.FAST)),
            ) { Ic(ic.check, tint = Color.White, size = 16.dp) }
        }
        Column(Modifier.weight(1f)) {
            Text(
                buildAnnotatedString {
                    if (t.priority > 0) withStyle(SpanStyle(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)) { append("!".repeat(t.priority)); append(' ') }
                    append(highlighted(t.title, highlight, MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer))
                },
                style = MaterialTheme.typography.bodyLarge, textDecoration = if (done) TextDecoration.LineThrough else null,
                color = titleColor,
            )
            val date = if (done) t.completedAt?.let { doneLabel(ctx, it) } else dateTimeLabel(ctx, t.remindDate, t.remindTime, today)
            val late = !done && t.remindDate?.let { it < today } == true
            val rule = t.rule
            if (date != null || rule != null || t.urgent || t.flagged || subtasks.isNotEmpty() || attachments > 0 || tags.isNotEmpty() || listName != null || assignee != null) FlowRow(
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                val meta = MaterialTheme.typography.bodyMedium
                date?.let { Text(it, style = meta, color = if (late) MaterialTheme.colorScheme.error else onSv) }
                if (rule != null) Row(verticalAlignment = Alignment.CenterVertically) { Ic(ic.repeat, tint = onSv, size = 16.dp); Text(repeatShort(ctx, rule), Modifier.padding(start = 4.dp), style = meta, color = onSv) }
                else if (t.recurring) Ic(ic.repeat, tint = onSv, size = 16.dp)
                if (t.urgent) Row(verticalAlignment = Alignment.CenterVertically) { Ic(ic.alarm, tint = UrgentColor, size = 16.dp); Text(stringResource(R.string.urgent), Modifier.padding(start = 4.dp), style = meta.copy(fontWeight = FontWeight.Medium), color = UrgentColor) }
                if (t.flagged) Ic(ic.flag, tint = FlagColor, size = 16.dp)
                if (subtasks.isNotEmpty()) Text("${subtasks.count { it.completedAt != null }}/${subtasks.size}", style = meta, color = onSv)
                if (attachments > 0) Row(verticalAlignment = Alignment.CenterVertically) { Ic(ic.clip, tint = onSv, size = 16.dp); Text(attachments.toString(), Modifier.padding(start = 4.dp), style = meta, color = onSv) }
                tags.forEach { g -> Text("#" + g.name, style = meta.copy(fontWeight = FontWeight.Medium), color = tagColors(g.color).second) }
                listName?.let { Text(it, style = meta, color = onSv) }
                assignee?.let { Avatar(it, 20) }
            }
        }
    }
}

/** The part of [text] that matches [query] (ignoring case) gets the container colour, like the search results of the design. */
fun highlighted(text: String, query: String?, bg: Color, fg: Color): AnnotatedString = buildAnnotatedString {
    val q = query?.trim().orEmpty()
    val at = if (q.isEmpty()) -1 else text.indexOf(q, ignoreCase = true)
    if (at < 0) { append(text); return@buildAnnotatedString }
    append(text.substring(0, at))
    withStyle(SpanStyle(background = bg, color = fg)) { append(text.substring(at, at + q.length)) }
    append(text.substring(at + q.length))
}

private fun doneLabel(ctx: android.content.Context, completedAt: String): String? = runCatching {
    val z = Instant.parse(completedAt).atZone(ZoneId.systemDefault())
    ctx.getString(R.string.done_on, z.format(DateTimeFormatter.ofPattern("d. M. HH:mm", Locale.getDefault())))
}.getOrNull()

/** Name of the assignee when it is somebody else, for the small avatar in a row. */
fun assigneeName(t: Task, d: Data, names: Map<String, List<MemberUi>>): String? {
    val a = t.assigneeId ?: return null
    if (a == d.userId || !d.shared(t.listId)) return null
    return names[t.listId]?.find { it.id == a }?.name?.ifBlank { null } ?: "?"
}
