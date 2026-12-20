package cz.remio.android.ui

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.os.Build
import android.os.PersistableBundle
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import cz.remio.android.CalendarViewModel
import cz.remio.android.CalendarViewModel.Result
import cz.remio.android.R
import cz.remio.core.net.AppPassword
import cz.remio.core.net.AppPasswords
import kotlinx.coroutines.launch
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * App passwords for calendar apps (CalDAV server, D-105): server address and user name to copy, a new password shown
 * once, the list with revoking. Opens from Account as a full-screen dialog.
 */
@Composable
fun AppPasswordsScreen(cvm: CalendarViewModel, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var state by remember { mutableStateOf<AppPasswords?>(null) }
    var error by remember { mutableStateOf<Int?>(null) }
    var name by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    // the new password is never saved in the instance state: it lives only while the dialog shows it
    var fresh by remember { mutableStateOf<Pair<String, String>?>(null) }
    var revoking by remember { mutableStateOf<AppPassword?>(null) }
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant

    suspend fun load() {
        when (val r = cvm.appPasswords()) { is Result.Ok -> state = r.v; is Result.Err -> error = errorText(r.code) }
    }
    LaunchedEffect(Unit) { load() }

    fun copy(text: String, secret: Boolean = false) {
        val clip = ClipData.newPlainText("remio", text)
        // Android 13+ hides a sensitive clip in the clipboard preview
        if (secret && Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState())) {
                Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClose) { Ic(ic.back, tint = onSv, description = stringResource(R.string.back)) }
                    Text(stringResource(R.string.app_passwords), Modifier.padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
                }
                Note(stringResource(R.string.app_passwords_hint), Modifier.padding(top = 4.dp))
                error?.let { Note(stringResource(it)) }
                val s = state
                if (s != null && !s.enabled) Note(stringResource(R.string.app_passwords_off))
                if (s != null && s.enabled) {
                    GroupHeader(stringResource(R.string.app_passwords_connect))
                    Grp {
                        Fr(ic.link, stringResource(R.string.app_passwords_server), sub = s.serverUrl, subColor = onSv, onClick = { copy(s.serverUrl) }) {
                            Ic(ic.copy, tint = onSv, size = 20.dp, description = stringResource(R.string.copy))
                        }
                        GrpDivider()
                        Fr(ic.user, stringResource(R.string.app_passwords_user), sub = s.username, subColor = onSv, onClick = { copy(s.username) }) {
                            Ic(ic.copy, tint = onSv, size = 20.dp, description = stringResource(R.string.copy))
                        }
                    }

                    GroupHeader(stringResource(R.string.app_passwords_new))
                    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val create = {
                            if (name.isNotBlank() && !busy) {
                                busy = true; error = null
                                scope.launch {
                                    when (val r = cvm.createAppPassword(name.trim())) {
                                        is Result.Ok -> { fresh = r.v.name to r.v.password; name = ""; load() }
                                        is Result.Err -> error = when (r.code) {
                                            "limit_reached" -> R.string.app_passwords_limit
                                            "caldav_disabled" -> R.string.app_passwords_off
                                            else -> errorText(r.code)
                                        }
                                    }
                                    busy = false
                                }
                            }
                        }
                        OutlinedTextField(name, { name = it.take(100) }, Modifier.fillMaxWidth(), singleLine = true,
                            label = { Text(stringResource(R.string.app_passwords_name)) }, placeholder = { Text(stringResource(R.string.app_passwords_name_ph)) },
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                            keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { create() }))
                        Button(create, enabled = name.isNotBlank() && !busy) { Text(stringResource(R.string.app_passwords_create)) }
                    }
                    Spacer(Modifier.height(16.dp))

                    GroupHeader(stringResource(R.string.app_passwords_list))
                    if (s.items.isEmpty()) Note(stringResource(R.string.app_passwords_empty))
                    else Grp {
                        s.items.forEachIndexed { i, it ->
                            if (i > 0) GrpDivider()
                            Fr(ic.key, it.name, sub = stringResource(R.string.app_passwords_used, used(it.lastUsedAt) ?: stringResource(R.string.app_passwords_never)), subColor = onSv) {
                                TextButton({ revoking = it }) { Text(stringResource(R.string.app_passwords_revoke), color = MaterialTheme.colorScheme.error) }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(24.dp))
            }
        }

        fresh?.let { (n, pw) ->
            AlertDialog(
                onDismissRequest = {}, // only Done closes it: the password cannot be shown again
                // no screenshots or recents thumbnail while the password is on screen
                properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false, securePolicy = SecureFlagPolicy.SecureOn),
                title = { Text(stringResource(R.string.app_passwords_fresh, n)) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(pw, style = MaterialTheme.typography.titleMedium.copy(fontFamily = FontFamily.Monospace))
                        Text(stringResource(R.string.app_passwords_fresh_hint), style = MaterialTheme.typography.bodyMedium, color = onSv)
                    }
                },
                dismissButton = { TextButton({ copy(pw, secret = true) }) { Text(stringResource(R.string.copy)) } },
                confirmButton = { TextButton({ fresh = null }) { Text(stringResource(R.string.done)) } },
            )
        }
        revoking?.let { r ->
            // revoking cannot be undone: the app has to get a new password
            AlertDialog(
                onDismissRequest = { revoking = null },
                title = { Text(stringResource(R.string.app_passwords_revoke_title, r.name)) },
                text = { Text(stringResource(R.string.app_passwords_revoke_text)) },
                dismissButton = { TextButton({ revoking = null }) { Text(stringResource(R.string.cancel)) } },
                confirmButton = {
                    TextButton({
                        revoking = null
                        scope.launch { if (cvm.revokeAppPassword(r.id) is Result.Ok) load() else error = R.string.err_generic }
                    }) { Text(stringResource(R.string.app_passwords_revoke), color = MaterialTheme.colorScheme.error) }
                },
            )
        }
    }
}

private fun errorText(code: String) = if (code == "offline") R.string.err_unreachable else R.string.err_generic

private fun used(iso: String?): String? = iso?.let {
    runCatching { OffsetDateTime.parse(it).atZoneSameInstant(java.time.ZoneId.systemDefault()).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)) }.getOrNull()
}
