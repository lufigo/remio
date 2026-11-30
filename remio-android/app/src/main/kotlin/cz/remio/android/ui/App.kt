package cz.remio.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.layout.Spacer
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
    fun go(d: String) { stack = Nav.open(stack, d, layout) }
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
    val overlayShown = layout != Layout.COMPACT && Nav.panes(stack).overlay?.let { kindOf(it) in setOf("trash", "share", "reminders", "tags") } == true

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
                androidx.compose.material3.NavigationRail(Modifier.fillMaxHeight()) {
                    Spacer(Modifier.weight(1f))
                    labels.forEachIndexed { i, l -> NavigationRailItem(sel == i, { stack = if (i == 0) "home" else if (i == 1) "home|smart:today" else "home|${TOP[i]}" }, icon = { Ic(icons[i]) }, label = { Text(stringResource(l)) }) }
                    Spacer(Modifier.weight(1f))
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
                            "search" -> SearchScreen(vm, onBack = { stack = "home" }, onOpen = ::go)
                            "settings" -> SettingsScreen(vm, onOpen = ::go)
                            "trash" -> TrashScreen(vm, onBack = ::back)
                            "tags" -> TagsScreen(vm, onBack = ::back, notify = notify)
                            "share" -> ShareScreen(vm, arg, onBack = ::back)
                            "reminders" -> RemindersScreen(vm, arg == "onboarding") { ui.edit().putBoolean("onboarded", true).apply(); back() }
                            "task" -> DetailScreen(vm, arg, onBack = ::back, notify = notify)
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
                    when (panes.overlay?.let(::kindOf)) {
                        "search" -> SearchScreen(vm, onBack = { stack = "home" }, onOpen = { t -> stack = "home|smart:today|$t" })
                        "settings" -> SettingsScreen(vm, onOpen = ::go)
                        "trash" -> TrashScreen(vm, onBack = ::back)
                        "tags" -> TagsScreen(vm, onBack = ::back, notify = notify)
                        "share" -> ShareScreen(vm, panes.overlay!!.substringAfter(":"), onBack = ::back)
                        "reminders" -> RemindersScreen(vm, panes.overlay!!.substringAfter(":") == "onboarding") { ui.edit().putBoolean("onboarded", true).apply(); back() }
                        else -> WidePanes(vm, layout, panes, ::go, { stack = "home" }, { stack = Nav.back(stack) }, notify)
                    }
                }
            }
        }
    }
    }
}

/** Sidebar, task list and detail side by side (design: Android tablet and unfolded foldable). */
@Composable
private fun WidePanes(vm: MainViewModel, layout: Layout, panes: Nav.Panes, onOpen: (String) -> Unit, onViewGone: () -> Unit, onCloseTask: () -> Unit, notify: (String, () -> Unit) -> Unit) {
    val divider = androidx.compose.material3.MaterialTheme.colorScheme.outlineVariant
    val kind = kindOf(panes.view)
    val arg = panes.view.substringAfter(":", "")
    androidx.compose.foundation.layout.Row(Modifier.fillMaxSize()) {
        Box(Modifier.width(if (layout == Layout.EXPANDED) 300.dp else 260.dp)) { HomeScreen(vm, onOpen = onOpen) }
        Box(Modifier.width(1.dp).fillMaxHeight().background(divider))
        if (layout == Layout.EXPANDED) {
            Box(Modifier.width(400.dp)) { TasksScreen(vm, kind, arg, onBack = onViewGone, onOpen = onOpen, notify = notify, showBack = false) }
            Box(Modifier.width(1.dp).fillMaxHeight().background(divider))
            Box(Modifier.weight(1f)) {
                if (panes.task != null) DetailScreen(vm, panes.task, onBack = onCloseTask, notify = notify, showBack = false)
                else Box(Modifier.fillMaxSize(), Alignment.Center) {
                    Text(stringResource(R.string.select_task), color = androidx.compose.material3.MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        } else Box(Modifier.weight(1f)) {
            // two panes: the detail takes the place of the list, with a back button
            if (panes.task != null) DetailScreen(vm, panes.task, onBack = onCloseTask, notify = notify)
            else TasksScreen(vm, kind, arg, onBack = onViewGone, onOpen = onOpen, notify = notify, showBack = false)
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
