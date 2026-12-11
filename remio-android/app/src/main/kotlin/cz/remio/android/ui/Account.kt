package cz.remio.android.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth

/** The account behind the name in Settings (artifact board AndroidUcet). Deleting the account waits for `DELETE /me` (D-069). */
@Composable
fun AccountScreen(vm: MainViewModel, onBack: () -> Unit) {
    val auth by vm.auth.collectAsStateWithLifecycle()
    val a = auth as? Auth.LoggedIn ?: return
    var passwordDialog by rememberSaveable { mutableStateOf(false) }
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    LaunchedEffect(Unit) { vm.refreshAccount() }

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().verticalScroll(rememberScrollState())) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, tint = onSv, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.account), Modifier.padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
        }
        Column(Modifier.fillMaxWidth().padding(vertical = 16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Avatar(a.name.ifBlank { "?" }, 72)
            Text(a.name, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleLarge)
            Text(signInLine(a), style = MaterialTheme.typography.bodyMedium, color = onSv)
            Text(a.serverUrl.removePrefix("https://"), style = MaterialTheme.typography.bodySmall, color = onSv)
        }
        Grp(Modifier.padding(top = 8.dp)) {
            // without an email the server cannot attach a password (no_email)
            if (a.email != null) {
                Fr(ic.key, stringResource(if (a.hasPassword) R.string.change_password else R.string.set_password), onClick = { passwordDialog = true }) { Value("") }
                GrpDivider()
            }
            Fr(ic.logout, stringResource(R.string.account_sign_out), onClick = { vm.signOut() })
        }
        Spacer(Modifier.height(16.dp))
    }

    if (passwordDialog) PasswordDialog(vm, a.hasPassword) { passwordDialog = false }
}

@Composable
private fun signInLine(a: Auth.LoggedIn): String {
    val methods = buildList {
        if (a.hasPassword) add(stringResource(R.string.method_password))
        if (a.oidc) add(stringResource(R.string.method_oidc))
    }.joinToString(" + ")
    return listOfNotNull(a.email, methods.ifBlank { null }).joinToString(" · ")
}

@Composable
private fun PasswordDialog(vm: MainViewModel, hasPassword: Boolean, onClose: () -> Unit) {
    var current by rememberSaveable { mutableStateOf("") }
    var new by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<Int?>(null) }
    var busy by rememberSaveable { mutableStateOf(false) }
    val valid = new.length >= 10 && (!hasPassword || current.isNotEmpty())
    val save = {
        if (valid && !busy) {
            busy = true
            vm.changePassword(if (hasPassword) current else null, new) { e -> busy = false; if (e == null) onClose() else error = e }
        }
    }
    AlertDialog(
        { if (!busy) onClose() },
        icon = { Ic(ic.key, tint = MaterialTheme.colorScheme.secondary) },
        title = { Text(stringResource(if (hasPassword) R.string.change_password else R.string.set_password)) },
        text = {
            Column {
                if (!hasPassword) Text(stringResource(R.string.set_password_text), Modifier.padding(bottom = 8.dp))
                if (hasPassword) PasswordField(current, { current = it; error = null }, stringResource(R.string.password_current), ime = ImeAction.Next)
                PasswordField(new, { new = it; error = null }, stringResource(R.string.password_new), Modifier.padding(top = 8.dp), onDone = save)
                Text(stringResource(R.string.password_hint) + " · " + stringResource(R.string.password_change_note), Modifier.padding(top = 8.dp),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                error?.let { Text(stringResource(it), Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = { TextButton(save, enabled = valid && !busy) { Text(stringResource(R.string.save)) } },
        dismissButton = { TextButton(onClose, enabled = !busy) { Text(stringResource(R.string.cancel)) } },
    )
}
