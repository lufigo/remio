package cz.remio.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.CalData
import cz.remio.android.CalTab
import cz.remio.android.CalendarViewModel
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.calendar.CAL_COLORS
import cz.remio.core.calendar.CalendarT
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.Role
import cz.remio.core.calendar.Scope
import java.time.LocalDate

/** Destination of an occurrence: "event:<id>@<recurrence id>" (the recurrence id may hold colons, never "@"). */
fun eventDest(o: Occ) = "event:${o.master.id}@${o.recurrenceId ?: ""}"
fun parseEventArg(arg: String): Pair<String, String?> = arg.substringBefore("@") to arg.substringAfter("@", "").ifEmpty { null }

/**
 * The calendar module (D-099): Agenda, Day and Month under the bar, Calendars opens the panel. With [rail] the
 * navigation and "new" live in the app's rail and the screen draws neither.
 */
@Composable
fun CalendarScreen(
    vm: MainViewModel, onOpen: (String) -> Unit, onModule: (Module) -> Unit, onSearch: () -> Unit, onSettings: () -> Unit,
    notify: (String, () -> Unit) -> Unit, rail: Boolean = false, cvm: CalendarViewModel = hiltViewModel(),
) {
    val d = cvm.data.collectAsStateWithLifecycle().value
    val tab by cvm.tab.collectAsStateWithLifecycle()
    val dayS by cvm.day.collectAsStateWithLifecycle()
    val day = LocalDate.parse(dayS)
    var panel by rememberSaveable { mutableStateOf(false) }
    val name = (vm.auth.collectAsState().value as? cz.remio.android.auth.Auth.LoggedIn)?.name.orEmpty()
    val motion = LocalMotionOn.current
    val ctx = LocalContext.current
    val hooks = remember(cvm) { TaskHooks(open = { onOpen("caltask:${it.id}") }, toggle = { cvm.toggleTask(it) }) }
    // a move the user may not make slides back with a message (D-102)
    val move: (Occ, Long) -> Boolean = { o, by ->
        if (d != null && d.canEditOcc(o)) { cvm.moveBy(o, by); true }
        else { android.widget.Toast.makeText(ctx, R.string.cal_move_refused, android.widget.Toast.LENGTH_SHORT).show(); false }
    }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Column(Modifier.weight(1f).statusBarsPadding()) {
                ModuleSearchBar(Module.CALENDAR, name, rail, onModule, onSearch, onSettings)
                if (d == null) return@Column
                // switching views only cross-fades so the content does not jump (D-102)
                Crossfade(tab, Modifier.weight(1f), animationSpec = tween(if (motion) 160 else 0), label = "calTab") { t ->
                    when (t) {
                        CalTab.AGENDA -> CalAgenda(d, day, { cvm.day.value = it.toString() }, { onOpen(eventDest(it)) }, hooks)
                        CalTab.DAY -> CalDay(d, day, { cvm.day.value = it.toString() }, { onOpen(eventDest(it)) }, { dd, min -> onOpen("eventnew:${dd}T${"%02d:%02d".format(min / 60, min % 60)}") }, hooks, move)
                        CalTab.MONTH -> CalMonth(d, day, { cvm.day.value = it.toString() }) { dd -> cvm.day.value = dd.toString(); cvm.tab.value = CalTab.DAY }
                    }
                }
            }
            if (!rail) NavigationBar {
                val items = listOf(Triple(CalTab.AGENDA, R.drawable.ic_list_details, R.string.cal_agenda), Triple(CalTab.DAY, ic.clock, R.string.cal_day), Triple(CalTab.MONTH, R.drawable.ic_calendar_month, R.string.cal_month))
                for ((t, icon, label) in items) NavigationBarItem(tab == t && !panel, { panel = false; if (tab == t) cvm.day.value = LocalDate.now().toString() else cvm.tab.value = t }, icon = { Ic(icon) }, label = { Text(stringResource(label)) })
                NavigationBarItem(panel, { panel = true }, icon = { Ic(R.drawable.ic_layout_sidebar) }, label = { Text(stringResource(R.string.cal_calendars)) })
            }
        }
        if (!rail && d != null) ExtendedFloatingActionButton(
            { onOpen("eventnew:${if (day == LocalDate.now()) "" else day.toString()}") },
            Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 96.dp).navigationBarsPadding(), containerColor = CalendarColor, contentColor = Color.White,
        ) { Ic(ic.plus); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.cal_event)) }
        if (d != null && !rail) CalendarsPanel(d, cvm, panel, { panel = false }, notify, onOpen)
    }
    ImportSheet(cvm, notify)
}

/** Opens the calendars panel from outside (the rail's fourth item). */
object CalPanel { val open = mutableStateOf(false) }

/** Calendars (D-099): mine and shared with me, the checkbox shows or hides, a calendar's menu edits or deletes it. */
@Composable
fun CalendarsPanel(d: CalData, cvm: CalendarViewModel, open: Boolean, onClose: () -> Unit, notify: (String, () -> Unit) -> Unit, onOpen: (String) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    BackHandler(open, onClose)
    val deletedMsg = stringResource(R.string.cal_deleted)
    var edit by remember { mutableStateOf<CalendarT?>(null) }
    var creating by remember { mutableStateOf(false) }
    var addMenu by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf<AddKind?>(null) }
    val importIcs = rememberIcsPicker(cvm)
    val share: (CalendarT) -> Unit = { onClose(); onOpen("calshare:${it.id}") }
    AnimatedVisibility(open, enter = fadeIn(), exit = fadeOut()) {
        Box(Modifier.fillMaxSize().background(scheme.scrim.copy(alpha = .32f)).clickable(onClickLabel = stringResource(R.string.close), onClick = onClose))
    }
    AnimatedVisibility(
        open, enter = slideInHorizontally(tween(Motion.SLOW, easing = Motion.EaseOut)) { -it },
        exit = slideOutHorizontally(tween(Motion.BASE, easing = Motion.EaseOut)) { -it },
    ) {
        Surface(Modifier.width(320.dp).fillMaxHeight(), color = scheme.surfaceContainerLow, shape = RoundedCornerShape(topEnd = 28.dp, bottomEnd = 28.dp)) {
            Column(Modifier.statusBarsPadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(vertical = 12.dp)) {
                Text(stringResource(R.string.cal_calendars), Modifier.padding(start = 28.dp, top = 12.dp, bottom = 12.dp), style = MaterialTheme.typography.titleLarge)
                PendingInvites(d) { onClose(); onOpen(it) }
                // scheduling (D-108): booking pages and free time
                val waiting by cvm.bookingPending.collectAsStateWithLifecycle()
                LaunchedEffect(open, BookingNav.stack.value.isEmpty()) { if (open) cvm.refreshBookingPending() }
                PanelLabel(stringResource(R.string.bk_section))
                Row(Modifier.fillMaxWidth().height(56.dp).clickable { BookingNav.open(BookingNav.Home) }.padding(horizontal = 28.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ic(R.drawable.ic_calendar_event); Spacer(Modifier.width(16.dp)); Text(stringResource(R.string.bk_title), Modifier.weight(1f))
                    if (waiting > 0) Tag(waiting.toString(), wait = true)
                }
                Row(Modifier.fillMaxWidth().height(56.dp).clickable { BookingNav.open(BookingNav.Free) }.padding(horizontal = 28.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ic(ic.clock); Spacer(Modifier.width(16.dp)); Text(stringResource(R.string.bk_free_title))
                }
                val (mine, shared) = d.calendars.partition { it.role == Role.OWNER }
                if (mine.isNotEmpty()) PanelLabel(stringResource(R.string.cal_my))
                for (c in mine) CalRow(c, cvm, { share(c) }, { edit = c }) { cvm.deleteCalendar(c); notify(deletedMsg.replace("%s", c.name)) { cvm.restoreCalendar(c) } }
                if (shared.isNotEmpty()) PanelLabel(stringResource(R.string.cal_shared))
                for (c in shared) CalRow(c, cvm, { share(c) }, null, null)
                // tasks as a layer (D-094): per list, on this device only
                if (d.lists.isNotEmpty()) {
                    PanelLabel(stringResource(R.string.cal_tasks))
                    for (l in d.lists) {
                        val on = l.id !in d.tasksOff
                        val color = parseColor(l.color, scheme.primary)
                        Row(Modifier.fillMaxWidth().height(56.dp).clickable { cvm.setTaskLayer(l.id, !on) }.padding(start = 16.dp, end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(on, { cvm.setTaskLayer(l.id, it) }, colors = CheckboxDefaults.colors(checkedColor = color, uncheckedColor = color))
                            Text(l.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    Text(stringResource(R.string.cal_tasks_note), Modifier.padding(start = 28.dp, end = 28.dp, bottom = 4.dp), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp, horizontal = 28.dp), color = scheme.outlineVariant)
                Row(Modifier.fillMaxWidth().height(56.dp).clickable { creating = true }.padding(horizontal = 28.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ic(ic.plus); Spacer(Modifier.width(16.dp)); Text(stringResource(R.string.cal_new_calendar))
                }
                Box {
                    Row(Modifier.fillMaxWidth().height(56.dp).clickable { addMenu = true }.padding(horizontal = 28.dp), verticalAlignment = Alignment.CenterVertically) {
                        Ic(R.drawable.ic_calendar_plus); Spacer(Modifier.width(16.dp)); Text(stringResource(R.string.cal_add_cal))
                    }
                    DropdownMenu(addMenu, { addMenu = false }) {
                        DropdownMenuItem({ Text(stringResource(R.string.cal_add_sub)) }, { addMenu = false; adding = AddKind.SUBSCRIPTION }, leadingIcon = { Ic(R.drawable.ic_rss) })
                        DropdownMenuItem({ Text(stringResource(R.string.cal_add_holidays)) }, { addMenu = false; adding = AddKind.HOLIDAYS }, leadingIcon = { Ic(R.drawable.ic_world) })
                        DropdownMenuItem({ Text(stringResource(R.string.cal_add_caldav)) }, { addMenu = false; adding = AddKind.CALDAV }, leadingIcon = { Ic(R.drawable.ic_server) })
                    }
                }
                Row(Modifier.fillMaxWidth().height(56.dp).clickable { onClose(); importIcs() }.padding(horizontal = 28.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ic(ic.upload); Spacer(Modifier.width(16.dp)); Text(stringResource(R.string.cal_import))
                }
            }
        }
    }
    BookingsHost(d, cvm) { onClose(); onOpen(it) }
    adding?.let { k -> AddCalendarDialog(k, cvm, { adding = null }) { id -> adding = null; onClose(); onOpen("calshare:$id") } }
    if (creating) CalendarDialog(null, cvm.nextColor(), { creating = false }) { n, c -> cvm.createCalendar(n, c); creating = false }
    edit?.let { c -> CalendarDialog(c, c.color, { edit = null }) { n, col -> cvm.updateCalendar(c, n, col); edit = null } }
}

@Composable
private fun PanelLabel(text: String) = Text(text, Modifier.padding(start = 28.dp, top = 12.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun CalRow(c: CalendarT, cvm: CalendarViewModel, onShare: () -> Unit, onEdit: (() -> Unit)?, onDelete: (() -> Unit)?) {
    val color = calColor(c.color)
    var menu by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().height(56.dp).clickable { cvm.setHidden(c, !c.hidden) }.padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(!c.hidden, { cvm.setHidden(c, !it) }, colors = CheckboxDefaults.colors(checkedColor = color, uncheckedColor = color))
        Text(c.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (c.syncError != null) Ic(ic.alert, size = 18.dp, tint = MaterialTheme.colorScheme.error, description = stringResource(R.string.cal_sync_failed))
        kindIcon(c.kind)?.let { Ic(it, Modifier.padding(start = 4.dp), size = 18.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (c.shared && c.role == Role.OWNER) Ic(ic.users, Modifier.padding(start = 4.dp), size = 18.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        when (c.role) {
            Role.BUSY -> RolePill(stringResource(R.string.cal_role_busy))
            Role.READ -> RolePill(stringResource(R.string.cal_role_read))
            else -> {}
        }
        Box {
            IconButton({ menu = true }) { Ic(ic.dots, description = stringResource(R.string.more)) }
            DropdownMenu(menu, { menu = false }) {
                DropdownMenuItem({ Text(stringResource(R.string.cal_sharing_settings)) }, { menu = false; onShare() }, leadingIcon = { Ic(ic.users) })
                if (onEdit != null) DropdownMenuItem({ Text(stringResource(R.string.edit)) }, { menu = false; onEdit() }, leadingIcon = { Ic(ic.edit) })
                if (onDelete != null && c.kind != "default") DropdownMenuItem({ Text(stringResource(R.string.delete), color = MaterialTheme.colorScheme.error) }, { menu = false; onDelete() }, leadingIcon = { Ic(ic.trash, tint = MaterialTheme.colorScheme.error) })
            }
        }
    }
}

@Composable
private fun RolePill(text: String) = Text(text, Modifier.padding(horizontal = 4.dp).clip(RoundedCornerShape(8.dp)).background(MaterialTheme.colorScheme.surfaceContainerHighest).padding(horizontal = 8.dp, vertical = 2.dp), style = MaterialTheme.typography.labelSmall)

@Composable
fun CalendarDialog(c: CalendarT?, initialColor: String, onDismiss: () -> Unit, onSave: (String, String) -> Unit) {
    var name by remember { mutableStateOf(c?.name.orEmpty()) }
    var color by remember { mutableStateOf(initialColor) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (c == null) R.string.cal_new_calendar else R.string.cal_edit_calendar)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                OutlinedTextField(name, { name = it.take(200) }, label = { Text(stringResource(R.string.cal_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    for (hex in CAL_COLORS) Box(
                        Modifier.size(32.dp).clip(CircleShape).background(calColor(hex)).clickable(onClickLabel = hex) { color = hex },
                        contentAlignment = Alignment.Center,
                    ) { if (hex == color) Ic(ic.check, size = 18.dp, tint = Color.White) }
                }
            }
        },
        confirmButton = { TextButton({ onSave(name, color) }, enabled = name.isNotBlank()) { Text(stringResource(R.string.save)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/** The scope question of a series (D-103): a bottom sheet, "Just this one" first and filled, nothing risky preselected. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SeriesSheet(cvm: CalendarViewModel) {
    val a = cvm.ask.collectAsStateWithLifecycle().value ?: return
    ModalBottomSheet({ cvm.answer(null) }) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.cal_series_title), style = MaterialTheme.typography.titleLarge)
            Text(stringResource(if (a.delete) R.string.cal_series_delete else R.string.cal_series_edit), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(8.dp))
            Button({ cvm.answer(Scope.THIS) }, Modifier.fillMaxWidth().height(48.dp)) { Text(stringResource(R.string.cal_this_one)) }
            OutlinedButton({ cvm.answer(Scope.FOLLOWING) }, Modifier.fillMaxWidth().height(48.dp)) { Text(stringResource(R.string.cal_following)) }
            OutlinedButton({ cvm.answer(Scope.ALL) }, Modifier.fillMaxWidth().height(48.dp)) { Text(stringResource(R.string.cal_all)) }
            TextButton({ cvm.answer(null) }, Modifier.fillMaxWidth().height(48.dp)) { Text(stringResource(R.string.cancel)) }
        }
    }
}

/** Fold inside and tablets (D-099): the calendar and the open event side by side. */
@Composable
fun CalendarWide(vm: MainViewModel, top: String, onOpen: (String) -> Unit, onClose: () -> Unit, onModule: (Module) -> Unit, onSearch: () -> Unit, onSettings: () -> Unit, notify: (String, () -> Unit) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            CalendarScreen(vm, onOpen, onModule, onSearch, onSettings, notify, rail = true)
            val cvm: CalendarViewModel = hiltViewModel()
            val d = cvm.data.collectAsStateWithLifecycle().value
            if (d != null) CalendarsPanel(d, cvm, CalPanel.open.value, { CalPanel.open.value = false }, notify, onOpen)
        }
        Box(Modifier.width(1.dp).fillMaxHeight().background(scheme.outlineVariant))
        Box(Modifier.width(400.dp).fillMaxHeight()) {
            // the detail changes only by cross-fading (D-102)
            Crossfade(top, animationSpec = tween(if (LocalMotionOn.current) Motion.FAST else 0), label = "calPane") { t ->
                when (kindOf(t)) {
                    "event" -> EventDetailScreen(t.substringAfter(":"), onBack = onClose, onOpen = onOpen, notify = notify)
                    "eventedit", "eventnew" -> EventEditScreen(kindOf(t) == "eventnew", t.substringAfter(":"), onDone = onClose)
                    "caltask" -> DetailScreen(vm, t.substringAfter(":"), onBack = onClose, notify = notify, onOpen = onOpen)
                    "calshare" -> CalShareScreen(t.substringAfter(":"), onBack = onClose)
                    else -> Box(Modifier.fillMaxSize(), Alignment.Center) { Text(stringResource(R.string.cal_select_event), color = scheme.onSurfaceVariant) }
                }
            }
        }
    }
}
