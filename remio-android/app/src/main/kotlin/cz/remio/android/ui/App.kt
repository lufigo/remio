package cz.remio.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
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
    fun go(d: String) { stack = "$stack|$d" }
    fun back() { stack = dests.dropLast(1).joinToString("|") }
    BackHandler(dests.size > 1) { back() }
    LaunchedEffect(Unit) { vm.sync() }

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

    Scaffold(snackbarHost = { SnackbarHost(snack) }, contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0)) { pad ->
        Box(Modifier.fillMaxSize().padding(pad)) {
            val d = dests.last()
            val kind = d.substringBefore(":")
            val arg = d.substringAfter(":", "")
            when (kind) {
                "home" -> HomeScreen(vm, onOpen = ::go)
                "trash" -> TrashScreen(vm, onBack = ::back)
                "share" -> ShareScreen(vm, arg, onBack = ::back)
                "reminders" -> RemindersScreen(vm, arg == "onboarding") { ui.edit().putBoolean("onboarded", true).apply(); back() }
                "task" -> DetailScreen(vm, arg, onBack = ::back, notify = notify)
                else -> TasksScreen(vm, kind, arg, onBack = ::back, onOpen = ::go, notify = notify)
            }
        }
    }
}
