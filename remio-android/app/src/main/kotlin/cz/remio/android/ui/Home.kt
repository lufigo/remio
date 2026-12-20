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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.border
import androidx.compose.ui.unit.sp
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

/** [rail]: shown next to the navigation rail, which already has search and "new task". */
@Composable
fun HomeScreen(vm: MainViewModel, onOpen: (String) -> Unit, rail: Boolean = false) {
    val data by vm.data.collectAsStateWithLifecycle()
    val sync by vm.syncState.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    var newList by remember { mutableStateOf(false) }
    var newTask by remember { mutableStateOf(false) }
    val tabler = rememberTabler()
    val d = data ?: return
    val open = d.tasks.filter { it.parentId == null }
    val ctx = androidx.compose.ui.platform.LocalContext.current

    Box(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize().statusBarsPadding(), contentPadding = PaddingValues(bottom = 96.dp)) {
            item {
                ModuleSearchBar(Module.TASKS, name = d.myName, rail = rail, onModule = { onOpen(if (it == Module.NOTES) "notes:" else "calendar:") }, onSearch = { onOpen("search:") }, onSettings = { onOpen("settings:") })
            }
            item {
                val counts = mapOf(
                    Smart.TODAY to open.count { it.inSmart(Smart.TODAY, d.today) }, Smart.SCHEDULED to open.count { it.inSmart(Smart.SCHEDULED, d.today) },
                    Smart.ALL to open.count { it.inSmart(Smart.ALL, d.today) }, Smart.URGENT to open.count { it.inSmart(Smart.URGENT, d.today) },
                )
                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SmartTile(Modifier.weight(1f), "today", R.string.today, ic.cal, counts[Smart.TODAY] ?: 0) { onOpen("smart:today") }
                        SmartTile(Modifier.weight(1f), "scheduled", R.string.scheduled, ic.cal, counts[Smart.SCHEDULED] ?: 0) { onOpen("smart:scheduled") }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SmartTile(Modifier.weight(1f), "all", R.string.all, ic.inbox, counts[Smart.ALL] ?: 0) { onOpen("smart:all") }
                        SmartTile(Modifier.weight(1f), "urgent", R.string.urgent, ic.alarm, counts[Smart.URGENT] ?: 0) { onOpen("smart:urgent") }
                    }
                    SmartTile(Modifier.fillMaxWidth(), "done", R.string.done, ic.check, open.count { it.completedAt != null }, wide = true) { onOpen("smart:done") }
                }
            }
            item {
                Row(Modifier.fillMaxWidth().height(44.dp).padding(start = 16.dp, end = 16.dp, bottom = 8.dp), verticalAlignment = Alignment.Bottom) {
                    Text(stringResource(R.string.my_lists), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text(stringResource(R.string.new_list), Modifier.clickable { newList = true }, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                }
            }
            items(d.lists, key = { it.id }) { l ->
                val others = vm.memberNames.collectAsStateWithLifecycle().value[l.id].orEmpty().filter { it.id != d.userId }
                Row(
                    rowMotion().fillMaxWidth().heightIn(min = 56.dp).clickable { onOpen("list:${l.id}") }.padding(horizontal = 16.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically,
                ) {
                    ListCircle(parseColor(l.color, MaterialTheme.colorScheme.primary), tabler?.get(l.icon))
                    Column(Modifier.weight(1f)) {
                        Text(l.name, style = MaterialTheme.typography.bodyLarge)
                        if (d.shared(l.id)) {
                            val sub = if (d.owned(l.id)) stringResource(R.string.shared_with, others.joinToString { it.name }.ifBlank { "…" })
                            else stringResource(R.string.shared_by, others.find { it.owner }?.name ?: "…")
                            Text(sub, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (d.shared(l.id)) Ic(ic.users, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 20.dp)
                        Text(open.count { it.listId == l.id && it.completedAt == null }.toString(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            if (d.tags.isNotEmpty()) {
                item { SectionLabel(stringResource(R.string.tags)) }
                item {
                    androidx.compose.foundation.layout.FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.height(32.dp).clip(RoundedCornerShape(8.dp)).border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(8.dp)).clickable { onOpen("tags:") }.padding(horizontal = 12.dp), Alignment.Center) {
                            Text(stringResource(R.string.all_tags), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        d.tags.distinctBy { it.key }.sortedBy { it.key }.forEach { g -> TagChip(g.name, g.color, modifier = Modifier.clickable { onOpen("tag:${g.key}") }) }
                    }
                }
            }
            item { Box(Modifier.padding(top = 16.dp)) { SyncLine(sync, pending) { vm.sync() } } }
        }
        if (!rail) ExtendedFloatingActionButton({ newTask = true }, Modifier.align(Alignment.BottomEnd).padding(16.dp), containerColor = TasksColor, contentColor = Color.White) {
            Ic(ic.plus); Text(stringResource(R.string.new_task), Modifier.padding(start = 12.dp), style = MaterialTheme.typography.labelLarge)
        }
    }

    if (newList) NewListDialog({ newList = false }) { name, color, icon -> vm.createList(name, color, icon); newList = false }
    if (newTask) QuickAddSheet(vm, d, defaultListId = null, onDismiss = { newTask = false })
    @Suppress("UNUSED_VARIABLE") val unused = ctx
}

/** `.tile`: a smart list with its count; the "done" one is a wide row. */
@Composable
private fun SmartTile(modifier: Modifier, kind: String, label: Int, icon: Int, count: Int, wide: Boolean = false, onClick: () -> Unit) {
    val t = Tiles.of(kind)
    val shape = RoundedCornerShape(20.dp)
    val src = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
    if (wide) Row(
        modifier.pressScale(src).height(60.dp).clip(shape).background(t.bg).clickable(src, androidx.compose.material3.ripple(), onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(t.accent), Alignment.Center) { Ic(icon, tint = Color.White, size = 20.dp) }
        Text(stringResource(label), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = t.fg)
        CountText(count, MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Medium), t.fg)
    } else Column(
        modifier.pressScale(src).height(88.dp).clip(shape).background(t.bg).clickable(src, androidx.compose.material3.ripple(), onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(36.dp).clip(CircleShape).background(t.accent), Alignment.Center) { Ic(icon, tint = Color.White, size = 20.dp) }
            CountText(count, MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp, lineHeight = 32.sp, fontWeight = FontWeight.Medium), t.fg)
        }
        Text(stringResource(label), style = MaterialTheme.typography.labelLarge, color = t.fg)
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
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        val dot by androidx.compose.animation.animateColorAsState(if (ok) OkColor else FlagColor, androidx.compose.animation.core.tween(if (LocalMotionOn.current) Motion.BASE else 0), label = "sync")
        Box(Modifier.size(8.dp).clip(CircleShape).background(dot))
        Text(text, Modifier.weight(1f).padding(start = 8.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onSync) { Text(stringResource(R.string.sync_now), style = MaterialTheme.typography.labelLarge) }
    }
}

@Composable
fun NewListDialog(onDismiss: () -> Unit, onCreate: (String, String, String?) -> Unit) {
    var name by remember { mutableStateOf("") }
    var color by remember { mutableStateOf(ListColors[0]) }
    var icon by remember { mutableStateOf<String?>(null) }
    var picker by remember { mutableStateOf(false) }
    val tabler = rememberTabler()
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
                Row(Modifier.fillMaxWidth().clickable { picker = true }, verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(CircleShape).background(parseColor(color, Color.Gray)), Alignment.Center) { ListIcon(tabler?.get(icon), 22.dp) }
                    Text(stringResource(R.string.icon), Modifier.weight(1f).padding(start = 16.dp)); Text(icon ?: stringResource(R.string.icon_default), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        confirmButton = { TextButton({ onCreate(name, color, icon) }, enabled = name.isNotBlank()) { Text(stringResource(R.string.create)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
    if (picker) IconPickerDialog(icon, parseColor(color, Color.Gray), { picker = false }) { icon = it; picker = false }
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

/** The modules of the suite with their colour and icon, the same as on the web (Sidebar.svelte). */
enum class Module(val color: Color, @androidx.annotation.DrawableRes val icon: Int, @androidx.annotation.StringRes val label: Int) {
    TASKS(TasksColor, R.drawable.ic_check, R.string.tasks),
    NOTES(NotesColor, R.drawable.ic_notes, R.string.notes_title),
    CALENDAR(CalendarColor, R.drawable.ic_calendar, R.string.cal_title),
}

@Composable
fun ModuleBadge(module: Module, size: androidx.compose.ui.unit.Dp = 32.dp) {
    Box(Modifier.size(size).clip(RoundedCornerShape(size / 3)).background(module.color), contentAlignment = Alignment.Center) {
        Ic(module.icon, size = size * 0.6f, tint = Color.White)
    }
}

/** The rows of the module switcher; the current one is ticked. Goes inside a DropdownMenu. */
@Composable
fun ModuleItems(current: Module, onPick: (Module) -> Unit) {
    for (m in Module.entries) DropdownMenuItem({ Text(stringResource(m.label)) }, { onPick(m) }, leadingIcon = { ModuleBadge(m) }, trailingIcon = { if (m == current) Ic(ic.check) })
}

/** `.mod`: the chip with the current module; its popup switches modules, [more] adds rows below them. */
@Composable
fun ModuleChip(current: Module, onPick: (Module) -> Unit, more: @Composable () -> Unit = {}) {
    var open by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier.padding(start = 4.dp).height(40.dp).clip(RoundedCornerShape(20.dp)).background(current.color)
                .clickable { open = true }.padding(start = 12.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            val on = Color.White
            Ic(current.icon, size = 18.dp, tint = on)
            Text(stringResource(current.label), style = MaterialTheme.typography.labelLarge, color = on)
            Ic(ic.chevronDown, size = 18.dp, tint = on)
        }
        DropdownMenu(open, { open = false }) {
            ModuleItems(current) { open = false; if (it != current) onPick(it) }
            more()
        }
    }
}

/** `.search`: the pill at the top of the home screens of both modules: module chip, a field that opens the global search, the account. */
@Composable
fun ModuleSearchBar(module: Module, name: String, rail: Boolean, onModule: (Module) -> Unit, onSearch: () -> Unit, onSettings: () -> Unit, more: @Composable () -> Unit = {}) {
    Row(
        Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 16.dp).fillMaxWidth().height(56.dp).clip(RoundedCornerShape(28.dp))
            .then(if (rail) Modifier else Modifier.background(MaterialTheme.colorScheme.surfaceContainer).clickable(onClick = onSearch)).padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // with the rail the module switcher sits above "new" in the rail, so the chip stays only on the phone
        if (!rail) ModuleChip(module, onModule, more)
        if (rail) Text(stringResource(when (module) { Module.NOTES -> R.string.notes_collections; Module.CALENDAR -> R.string.cal_title; else -> R.string.lists }), Modifier.weight(1f).padding(start = 12.dp), style = MaterialTheme.typography.titleLarge)
        else Text(stringResource(if (module == Module.CALENDAR) R.string.cal_search_hint else R.string.search_hint), Modifier.weight(1f).padding(start = 12.dp), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        Box(Modifier.padding(horizontal = 8.dp).clickable(onClick = onSettings)) { Avatar(name.ifBlank { "?" }, 32) }
    }
}
