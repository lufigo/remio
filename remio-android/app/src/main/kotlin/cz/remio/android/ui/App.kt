package cz.remio.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.IconButton
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRailItem
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.Lifecycle
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth
import kotlinx.coroutines.launch

@Composable
fun RemioApp(vm: MainViewModel = hiltViewModel()) {
    val auth by vm.auth.collectAsStateWithLifecycle()
    CrashReport()
    when (val a = auth) {
        Auth.Loading -> Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
        is Auth.LoggedOut -> LoginScreen(vm, a)
        is Auth.LoggedIn -> MainNav(vm)
    }
}

/** Destinations are strings ("home", "smart:today", "list:<id>", "task:<id>") so the back stack survives rotation without custom savers. */
@Composable
private fun MainNav(vm: MainViewModel) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val ui = remember { ctx.getSharedPreferences("ui", android.content.Context.MODE_PRIVATE) }
    var stack by rememberSaveable { mutableStateOf(if (ui.getBoolean("onboarded", false)) "home" else "home|reminders:onboarding") }
    val dests = stack.split("|")
    val layout = layoutFor(androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp)
    val cvm: cz.remio.android.CalendarViewModel = hiltViewModel()
    fun go(d: String) { stack = Nav.open(stack, d, layout) }
    /** Switching modules starts that module afresh (tasks are the root). */
    fun module(m: Module) { stack = when (m) { Module.TASKS -> "home"; Module.NOTES -> "home|notes:"; Module.CALENDAR -> "home|calendar:" } }
    fun back() { stack = Nav.back(stack) }
    fun top(i: Int) { stack = if (i == 0) "home" else "home|${TOP[i]}" }
    BackHandler(dests.size > 1 && layout != Layout.COMPACT) { back() }
    val backProgress = remember { androidx.compose.animation.core.Animatable(0f) }
    var peek by remember { mutableStateOf(false) }
    var backFromRight by remember { mutableStateOf(false) }
    var skipTransition by remember { mutableStateOf(false) } // the drag already animated the pop, the usual slide-out would play it twice
    androidx.activity.compose.PredictiveBackHandler(dests.size > 1 && layout == Layout.COMPACT) { events ->
        peek = true
        try {
            events.collect { e -> backFromRight = e.swipeEdge == androidx.activity.BackEventCompat.EDGE_RIGHT; backProgress.snapTo(e.progress) }
            skipTransition = true
            backProgress.animateTo(1f, androidx.compose.animation.core.tween(Motion.FAST, easing = Motion.EaseOut))
            back()
            backProgress.snapTo(0f)
            peek = false
            androidx.compose.runtime.withFrameNanos { }; androidx.compose.runtime.withFrameNanos { }
            skipTransition = false
        } catch (c: kotlinx.coroutines.CancellationException) {
            kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { backProgress.animateTo(0f, androidx.compose.animation.core.tween(Motion.BASE, easing = Motion.EaseOut)) }
            peek = false
            throw c
        }
    }
    LaunchedEffect(Unit) { vm.sync() }
    LaunchedEffect(Unit) { runCatching { cz.remio.android.push.Push.register(ctx) } } // a failure just means the background sync covers this device
    // live sync while the app is visible: a hint from the server pulls at once (the server also covers other devices)
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) { lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { vm.liveSync() } }

    val motionOn = remember { android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f }
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val undoLabel = stringResource(R.string.undo)
    /** Message with Undo: forgiveness instead of a confirmation (D-042). */
    val notify: (String, () -> Unit) -> Unit = { msg, undo ->
        scope.launch {
            snack.currentSnackbarData?.dismiss()
            if (snack.showSnackbar(msg, undoLabel, duration = androidx.compose.material3.SnackbarDuration.Long) == SnackbarResult.ActionPerformed) undo()
        }
    }

    val toast by vm.toast.collectAsStateWithLifecycle()
    toast?.let { msg -> val text = stringResource(msg); LaunchedEffect(msg) { snack.showSnackbar(text); vm.toast.value = null } }

    val labels = listOf(R.string.lists, R.string.today, R.string.search, R.string.settings)
    val icons = listOf(ic.list, ic.cal, R.drawable.ic_search, R.drawable.ic_adjustments)
    val current = topIndex(dests.last())
    // while the back gesture is dragged, the bar of the screen underneath is already shown, so nothing resizes at the end
    val barDest = if (peek) Nav.back(stack).split("|").last() else dests.last()
    val showBar = layout == Layout.COMPACT && topIndex(barDest) >= 0
    // rail layouts: the lists slide out over the panes (below LARGE) and the only "new task" button sits in the rail (D-053)
    var drawer by rememberSaveable { mutableStateOf(false) }
    var newTask by rememberSaveable { mutableStateOf(false) }
    var newNote by rememberSaveable { mutableStateOf(0) }
    var notesGo by remember { mutableStateOf(0 to "") }
    var notesPage by remember { mutableStateOf("tree") }
    val drawerOpen = drawer && (layout == Layout.MEDIUM || layout == Layout.EXPANDED)
    BackHandler(drawerOpen) { drawer = false }
    val overlayShown = layout != Layout.COMPACT && Nav.panes(stack).overlay?.let { kindOf(it) in setOf("trash", "share", "reminders", "tags", "notes", "account") } == true

    androidx.compose.runtime.CompositionLocalProvider(LocalMotionOn provides motionOn) {
    Scaffold(
        snackbarHost = { SnackbarHost(snack) }, contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0),
        bottomBar = {
            androidx.compose.animation.AnimatedVisibility(
                showBar,
                enter = androidx.compose.animation.expandVertically(androidx.compose.animation.core.tween(Motion.BASE, easing = Motion.EaseOut)) + androidx.compose.animation.fadeIn(androidx.compose.animation.core.tween(Motion.BASE)),
                exit = androidx.compose.animation.shrinkVertically(androidx.compose.animation.core.tween(Motion.FAST, easing = Motion.EaseOut)) + androidx.compose.animation.fadeOut(androidx.compose.animation.core.tween(Motion.FAST)),
            ) {
                androidx.compose.material3.NavigationBar {
                    labels.forEachIndexed { i, l -> NavigationBarItem(current == i, { top(i) }, icon = { Ic(icons[i]) }, label = { Text(stringResource(l)) }) }
                }
            }
        },
    ) { pad ->
        Row(Modifier.fillMaxSize().padding(pad)) {
            if (layout != Layout.COMPACT) {
                val panes = Nav.panes(stack)
                val sel = when (panes.overlay) { "search" -> 2; "settings" -> 3; else -> if (panes.view == "smart:today") 1 else 0 }
                // the destinations sit in the middle of the whole rail: the space under them also counts the header's height
                var railHeader by remember { mutableStateOf(0) }
                androidx.compose.material3.NavigationRail(
                    Modifier.fillMaxHeight(),
                    header = {
                        Column(Modifier.onSizeChanged { railHeader = it.height }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            // module switcher above "new": the badge of the current module opens tasks and notes
                            var modules by remember { mutableStateOf(false) }
                            val inNotes = panes.overlay?.let(::kindOf) == "notes"
                            val mod = if (Nav.calTop(stack) != null) Module.CALENDAR else if (inNotes) Module.NOTES else Module.TASKS
                            Box {
                                Column(Modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(16.dp)).clickable { modules = true }.padding(4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                    ModuleBadge(mod, 40.dp); Ic(ic.chevronDown, size = 14.dp, tint = androidx.compose.material3.MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                androidx.compose.material3.DropdownMenu(modules, { modules = false }) {
                                    ModuleItems(mod) { modules = false; drawer = false; if (it != mod) module(it) }
                                }
                            }
                            androidx.compose.material3.FloatingActionButton({ drawer = false; when (mod) { Module.CALENDAR -> go("eventnew:"); Module.NOTES -> newNote++; else -> newTask = true } }, containerColor = mod.color, contentColor = androidx.compose.ui.graphics.Color.White) {
                                Ic(ic.plus, description = stringResource(when (mod) { Module.CALENDAR -> R.string.cal_new_event; Module.NOTES -> R.string.notes_new_note; else -> R.string.new_task }))
                            }
                        }
                    },
                ) {
                    // centred on the whole rail (the header's height counted), never pushed up into the header when space is short
                    val railCenter = Alignment { size, space, _ ->
                        androidx.compose.ui.unit.IntOffset((space.width - size.width) / 2, ((space.height - size.height) / 2 - railHeader / 2).coerceAtLeast(0))
                    }
                    Box(Modifier.weight(1f), contentAlignment = railCenter) { Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    val inNotes = panes.overlay?.let(::kindOf) == "notes"
                    if (Nav.calTop(stack) != null) {
                        // the calendar's views live here on wide layouts, the Calendars panel slides out over them (D-099)
                        val tab by cvm.tab.collectAsStateWithLifecycle()
                        val items = listOf(Triple(cz.remio.android.CalTab.AGENDA, R.drawable.ic_list_details, R.string.cal_agenda), Triple(cz.remio.android.CalTab.DAY, ic.clock, R.string.cal_day), Triple(cz.remio.android.CalTab.MONTH, R.drawable.ic_calendar_month, R.string.cal_month))
                        for ((t, icon, label) in items) NavigationRailItem(tab == t && !CalPanel.open.value, { CalPanel.open.value = false; if (tab == t) cvm.day.value = java.time.LocalDate.now().toString() else cvm.tab.value = t }, icon = { Ic(icon) }, label = { Text(stringResource(label), maxLines = 1) })
                        NavigationRailItem(CalPanel.open.value, { CalPanel.open.value = !CalPanel.open.value }, icon = { Ic(R.drawable.ic_layout_sidebar) }, label = { Text(stringResource(R.string.cal_calendars), maxLines = 1) })
                        NavigationRailItem(false, { CalPanel.open.value = false; stack = "home|settings" }, icon = { Ic(icons[3]) }, label = { Text(stringResource(labels[3])) })
                    } else if (inNotes) {
                        // the tabs of the notes live here (one menu): collections, search, trash, properties, then the app settings
                        val tabs = listOf(Triple("tree", ic.folder, R.string.notes_collections), Triple("search", ic.search, R.string.search), Triple("trash", ic.trash, R.string.trash), Triple("props", ic.tag, R.string.notes_prop_settings))
                        for ((name, icon, label) in tabs) NavigationRailItem(notesPage == name, { drawer = false; notesGo = notesGo.first + 1 to name }, icon = { Ic(icon) }, label = { Text(stringResource(label), maxLines = 1) })
                        NavigationRailItem(false, { drawer = false; stack = "home|settings" }, icon = { Ic(icons[3]) }, label = { Text(stringResource(labels[3])) })
                    } else listOf(0, 1, 2, 3).forEach { i ->
                        NavigationRailItem(if (drawerOpen) i == 0 else sel == i, {
                            if (i == 0 && layout != Layout.LARGE) drawer = !drawer
                            else { drawer = false; stack = if (i == 0) "home" else if (i == 1) "home|smart:today" else "home|${TOP[i]}" }
                        }, icon = { Ic(icons[i]) }, label = { Text(stringResource(labels[i])) })
                    }
                    } }
                }
            }
            Box(Modifier.weight(1f).fillMaxHeight().then(if (showBar) Modifier.consumeWindowInsets(WindowInsets.navigationBars) else Modifier)) {
                val d = dests.last()
                if (layout == Layout.COMPACT) {
                    val bg = androidx.compose.material3.MaterialTheme.colorScheme
                    val screen: @Composable (String) -> Unit = { dd ->
                        val kind = kindOf(dd)
                        val arg = dd.substringAfter(":", "")
                        // opaque, so the screen below does not shine through while two screens overlap
                        Box(Modifier.fillMaxSize().background(bg.background)) { when (kind) {
                            "home" -> HomeScreen(vm, onOpen = ::go)
                            "search" -> SearchScreen(vm, onBack = { stack = "home" }, onOpen = ::go, onOpenNote = { go("notes:$it") })
                            "settings" -> SettingsScreen(vm, onOpen = ::go)
                            "trash" -> TrashScreen(vm, onBack = ::back)
                            "account" -> AccountScreen(vm, cvm, onBack = ::back)
                            "notes" -> NotesScreen(vm, arg, onBack = ::back, onOpenTask = { go("task:$it") }, onSettings = { go("settings:") }, onCalendar = { module(Module.CALENDAR) })
                            "calendar" -> CalendarScreen(vm, onOpen = ::go, onModule = ::module, onSearch = { go("search:") }, onSettings = { go("settings:") }, notify = notify)
                            "event" -> EventDetailScreen(arg, onBack = ::back, onOpen = ::go, notify = notify)
                            "eventedit", "eventnew" -> EventEditScreen(kind == "eventnew", arg, onDone = ::back)
                            "tags" -> TagsScreen(vm, onBack = ::back, notify = notify)
                            "share" -> ShareScreen(vm, arg, onBack = ::back)
                            "reminders" -> RemindersScreen(vm, arg == "onboarding") { ui.edit().putBoolean("onboarded", true).apply(); back() }
                            "task", "caltask" -> DetailScreen(vm, arg, onBack = ::back, notify = notify, onOpen = ::go)
                            "calshare" -> CalShareScreen(arg, onBack = ::back)
                            else -> TasksScreen(vm, kind, arg, onBack = ::back, onOpen = ::go, notify = notify)
                        } }
                    }
                    val density = androidx.compose.ui.platform.LocalDensity.current
                    // predictive back (like the system settings): the screen shrinks into a rounded card and the previous one shows underneath
                    Box(Modifier.fillMaxSize().background(bg.surfaceContainerHigh)) {
                        if (peek) Box(Modifier.fillMaxSize().graphicsLayer { val sc = 0.94f + 0.06f * backProgress.value; scaleX = sc; scaleY = sc }) {
                            screen(Nav.back(stack).split("|").last())
                        }
                        Box(
                            Modifier.fillMaxSize().graphicsLayer {
                                val p = backProgress.value
                                val sc = 1f - 0.1f * p
                                scaleX = sc; scaleY = sc
                                translationX = (if (backFromRight) -1f else 1f) * p * with(density) { 24.dp.toPx() }
                                alpha = if (p > 0.6f) 1f - (p - 0.6f) / 0.4f else 1f
                                if (p > 0f) { shape = androidx.compose.foundation.shape.RoundedCornerShape(28.dp); clip = true }
                            },
                        ) {
                            androidx.compose.animation.AnimatedContent(
                                d, Modifier.fillMaxSize(), transitionSpec = { screenTransition(initialState, targetState, motionOn && !skipTransition) }, label = "screen",
                            ) { dd -> screen(dd) }
                        }
                    }
                } else {
                    val panes = Nav.panes(stack)
                    val calTop = Nav.calTop(stack)
                    if (calTop != null) CalendarWide(vm, calTop, ::go, ::back, ::module, { go("search:") }, { stack = "home|settings" }, notify)
                    else when (panes.overlay?.let(::kindOf)) {
                        "search" -> SearchScreen(vm, onBack = { stack = "home" }, onOpen = { t -> stack = "home|smart:today|$t" }, onOpenNote = { go("notes:$it") })
                        "settings" -> SettingsScreen(vm, onOpen = ::go)
                        "trash" -> TrashScreen(vm, onBack = ::back)
                        "account" -> AccountScreen(vm, cvm, onBack = ::back)
                        "notes" -> NotesScreen(vm, panes.overlay!!.substringAfter(":"), onBack = ::back, onOpenTask = { go("task:$it") }, newNote = newNote, go = notesGo, bar = false, onPage = { notesPage = it })
                        "tags" -> TagsScreen(vm, onBack = ::back, notify = notify)
                        "share" -> ShareScreen(vm, panes.overlay!!.substringAfter(":"), onBack = ::back)
                        "reminders" -> RemindersScreen(vm, panes.overlay!!.substringAfter(":") == "onboarding") { ui.edit().putBoolean("onboarded", true).apply(); back() }
                        else -> WidePanes(vm, layout, panes, ::go, { stack = "home" }, { stack = Nav.back(stack) }, notify)
                    }
                    ListsDrawer(vm, drawerOpen, onClose = { drawer = false }, onOpen = { drawer = false; go(it) })
                }
            }
        }
    }
    }
    SeriesSheet(cvm) // the series question of the calendar, wherever it was asked from
    val data by vm.data.collectAsStateWithLifecycle()
    val d = data
    if (newTask && layout != Layout.COMPACT && d != null) {
        QuickAddSheet(vm, d, defaultListId = Nav.panes(stack).view.takeIf { kindOf(it) == "list" }?.substringAfter(":"), onDismiss = { newTask = false })
    }
}

/** The lists sliding out from the rail over the panes. */
@Composable
private fun ListsDrawer(vm: MainViewModel, open: Boolean, onClose: () -> Unit, onOpen: (String) -> Unit) {
    val scheme = androidx.compose.material3.MaterialTheme.colorScheme
    Scrim(open, onClose)
    androidx.compose.animation.AnimatedVisibility(
        open,
        enter = androidx.compose.animation.slideInHorizontally(androidx.compose.animation.core.tween(Motion.SLOW, easing = Motion.EaseOut)) { -it },
        exit = androidx.compose.animation.slideOutHorizontally(androidx.compose.animation.core.tween(Motion.BASE, easing = Motion.EaseOut)) { -it },
    ) {
        androidx.compose.material3.Surface(
            Modifier.width(340.dp).fillMaxHeight(), color = scheme.surfaceContainerLow, shadowElevation = 8.dp,
            shape = androidx.compose.foundation.shape.RoundedCornerShape(topEnd = 28.dp, bottomEnd = 28.dp),
        ) { HomeScreen(vm, onOpen = onOpen, rail = true) }
    }
}

@Composable
private fun Scrim(visible: Boolean, onClick: () -> Unit) {
    androidx.compose.animation.AnimatedVisibility(visible, enter = androidx.compose.animation.fadeIn(), exit = androidx.compose.animation.fadeOut()) {
        Box(Modifier.fillMaxSize().background(androidx.compose.material3.MaterialTheme.colorScheme.scrim.copy(alpha = .32f)).clickable(onClickLabel = stringResource(R.string.close), onClick = onClick))
    }
}

/** Task list and detail of the rail layouts (D-053); a large tablet also keeps the lists on the left. */
@Composable
private fun WidePanes(vm: MainViewModel, layout: Layout, panes: Nav.Panes, onOpen: (String) -> Unit, onViewGone: () -> Unit, onCloseTask: () -> Unit, notify: (String, () -> Unit) -> Unit) {
    val scheme = androidx.compose.material3.MaterialTheme.colorScheme
    val kind = kindOf(panes.view)
    val arg = panes.view.substringAfter(":", "")
    val tasks: @Composable () -> Unit = { TasksScreen(vm, kind, arg, onBack = onViewGone, onOpen = onOpen, notify = notify, rail = true) }
    if (layout == Layout.MEDIUM) {
        // one pane: the detail slides in from the right over a part of the list
        var shown by remember { mutableStateOf(panes.task) }
        if (panes.task != null) shown = panes.task
        Box(Modifier.fillMaxSize()) {
            tasks()
            Scrim(panes.task != null, onCloseTask)
            androidx.compose.animation.AnimatedVisibility(
                panes.task != null, Modifier.align(Alignment.CenterEnd),
                enter = androidx.compose.animation.slideInHorizontally(androidx.compose.animation.core.tween(Motion.SLOW, easing = Motion.EaseOut)) { it },
                exit = androidx.compose.animation.slideOutHorizontally(androidx.compose.animation.core.tween(Motion.BASE, easing = Motion.EaseOut)) { it },
            ) {
                androidx.compose.material3.Surface(
                    Modifier.width(420.dp).fillMaxHeight(), shadowElevation = 8.dp,
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(topStart = 28.dp, bottomStart = 28.dp),
                ) {
                    // while sliding out the detail of a deleted task asks to close again, which must not pop the view too
                    shown?.let { id -> DetailScreen(vm, id, onBack = { if (panes.task != null) onCloseTask() }, notify = notify, onOpen = onOpen) }
                }
            }
        }
        return
    }
    val line: @Composable () -> Unit = { Box(Modifier.width(1.dp).fillMaxHeight().background(scheme.outlineVariant)) }
    Row(Modifier.fillMaxSize()) {
        if (layout == Layout.LARGE) {
            Box(Modifier.width(300.dp)) { HomeScreen(vm, onOpen = onOpen, rail = true) }
            line()
        }
        Box(Modifier.width(400.dp)) { tasks() }
        line()
        Box(Modifier.weight(1f)) {
            if (panes.task != null) DetailScreen(vm, panes.task, onBack = onCloseTask, notify = notify, onOpen = onOpen)
            else Box(Modifier.fillMaxSize(), Alignment.Center) { Text(stringResource(R.string.select_task), color = scheme.onSurfaceVariant) }
        }
    }
}

/** After a crash the next start shows what went wrong, ready to copy into a bug report. */
@Composable
private fun CrashReport() {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var text by remember { mutableStateOf(cz.remio.android.CrashLog.last(ctx)) }
    val shown = text ?: return
    androidx.compose.material3.AlertDialog(
        onDismissRequest = { cz.remio.android.CrashLog.clear(ctx); text = null },
        title = { Text(stringResource(R.string.crash_title)) },
        text = {
            Column {
                Text(stringResource(R.string.crash_text), style = androidx.compose.material3.MaterialTheme.typography.bodySmall)
                androidx.compose.foundation.text.selection.SelectionContainer {
                    Text(shown, Modifier.padding(top = 8.dp).height(220.dp).verticalScroll(androidx.compose.foundation.rememberScrollState()), style = androidx.compose.material3.MaterialTheme.typography.bodySmall, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace)
                }
            }
        },
        confirmButton = {
            androidx.compose.material3.TextButton({
                val cm = ctx.getSystemService(android.content.ClipboardManager::class.java)
                cm.setPrimaryClip(android.content.ClipData.newPlainText("remio crash", shown))
            }) { Text(stringResource(R.string.crash_copy)) }
        },
        dismissButton = { androidx.compose.material3.TextButton({ cz.remio.android.CrashLog.clear(ctx); text = null }) { Text(stringResource(R.string.close)) } },
    )
}
