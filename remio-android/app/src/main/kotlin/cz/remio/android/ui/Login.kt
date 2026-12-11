package cz.remio.android.ui

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.android.auth.ServerProbe
import net.openid.appauth.AuthorizationException
import net.openid.appauth.AuthorizationResponse
import net.openid.appauth.AuthorizationService

/** Sign-in (artifact boards AndroidPrihlaseni, AndroidPrihlaseniChyba, AndroidRegistrace): local account first, OIDC as a button (D-075). */
@Composable
fun LoginScreen(vm: MainViewModel, a: Auth.LoggedOut) {
    var registering by rememberSaveable { mutableStateOf(false) }
    val found = vm.probe.collectAsStateWithLifecycle().value?.getOrNull()
    BackHandler(registering) { registering = false; vm.clearLoginMessages() }
    if (registering && found != null) RegisterScreen(vm, found, onBack = { registering = false; vm.clearLoginMessages() }, onWaiting = { registering = false })
    else SignInScreen(vm, a, onRegister = { vm.clearLoginMessages(); registering = true })
}

@Composable
private fun SignInScreen(vm: MainViewModel, a: Auth.LoggedOut, onRegister: () -> Unit) {
    val ctx = LocalContext.current
    val service = remember { AuthorizationService(ctx) }
    DisposableEffect(Unit) { onDispose { service.dispose() } }
    var address by rememberSaveable { mutableStateOf(a.serverUrl) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var forgot by rememberSaveable { mutableStateOf(false) }
    val probe by vm.probe.collectAsStateWithLifecycle()
    val error by vm.loginError.collectAsStateWithLifecycle()
    val detail by vm.loginDetail.collectAsStateWithLifecycle()
    val notice by vm.loginNotice.collectAsStateWithLifecycle()
    val unverified by vm.unverified.collectAsStateWithLifecycle()
    val busy by vm.loginBusy.collectAsStateWithLifecycle()
    // a probe of another address (an earlier session) must not stand for the one in the field
    val found = probe?.getOrNull()?.takeIf { it.url == cz.remio.core.net.normalizeServerUrl(address) }
    val cfg = found?.config
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val data = r.data
        val resp = data?.let(AuthorizationResponse::fromIntent)
        val denied = r.resultCode == Activity.RESULT_OK && data?.let(AuthorizationException::fromIntent) != null
        found?.let { vm.loginResult(it.url, resp?.authorizationCode, denied) }
    }
    // an expired session already knows its server: show the sign-in form right away
    LaunchedEffect(Unit) { if (a.serverUrl.isNotBlank() && probe == null) vm.checkServer(a.serverUrl) }
    val submit = { if (found != null && email.isNotBlank() && password.isNotEmpty()) vm.loginPassword(found.url, email, password) }

    Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp)) {
        Brand(Modifier.padding(top = 40.dp))
        Text(stringResource(if (a.expired) R.string.login_again_title else R.string.login_signin), Modifier.padding(top = 32.dp), style = MaterialTheme.typography.headlineLarge)
        Text(stringResource(if (a.expired) R.string.login_again_text else R.string.login_intro), Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(
            address, { address = it; vm.probe.value = null; vm.clearLoginMessages() }, Modifier.fillMaxWidth().padding(top = 24.dp), singleLine = true,
            label = { Text(stringResource(R.string.server_address)) }, placeholder = { Text("https://remio.moje-domena.cz") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { vm.checkServer(address) }),
            isError = probe?.isFailure == true,
            supportingText = {
                probe?.exceptionOrNull()?.let { Text(stringResource(if (it is IllegalArgumentException) R.string.err_https else R.string.err_unreachable)) }
                    ?: found?.let {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Ic(ic.check, tint = OkColor, size = 16.dp)
                            Text(if (it.version == "?") stringResource(R.string.server_found_nover) else stringResource(R.string.server_found, it.version), color = OkColor)
                        }
                    }
            },
        )
        if (cfg != null && cfg.local) {
            OutlinedTextField(
                email, { email = it }, Modifier.fillMaxWidth().padding(top = 4.dp), singleLine = true, label = { Text(stringResource(R.string.auth_email)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            )
            PasswordField(password, { password = it }, stringResource(R.string.auth_password), Modifier.padding(top = 12.dp), ImeAction.Done, onDone = submit)
            TextButton({ forgot = true }, Modifier.align(Alignment.End)) { Text(stringResource(R.string.forgot_link)) }
        }
        notice?.let { Text(stringResource(it), Modifier.padding(top = 8.dp), color = OkColor) }
        error?.let { Text(stringResource(it), Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error) }
        if (unverified && found != null && cfg?.mail == true) TextButton({ vm.resendVerification(found.url, email) }) { Text(stringResource(R.string.verify_resend)) }
        detail?.let { Text(it, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (found == null) Text(stringResource(R.string.login_note), Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.weight(1f).height(24.dp))

        val big = Modifier.fillMaxWidth().height(56.dp)
        val shape = RoundedCornerShape(28.dp)
        if (found == null) {
            Button({ vm.checkServer(address) }, big, shape = shape) { Text(stringResource(R.string.server_check), style = MaterialTheme.typography.titleMedium) }
        } else {
            if (cfg?.local == true) Button(submit, big, enabled = !busy && email.isNotBlank() && password.isNotEmpty(), shape = shape) {
                Text(stringResource(R.string.login_submit), style = MaterialTheme.typography.titleMedium)
            }
            cfg?.provider?.let { oidc ->
                val start: () -> Unit = { vm.prepareLogin(found) { launcher.launch(service.getAuthorizationRequestIntent(it)) } }
                if (cfg.local) {
                    OrDivider(Modifier.padding(vertical = 12.dp))
                    FilledTonalButton(start, big, shape = shape) { OidcLabel(oidc.name) }
                } else Button(start, big, shape = shape) { OidcLabel(oidc.name) }
            }
        }
        if (cfg?.local == true && cfg.registration) {
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.no_account), color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton(onRegister) { Text(stringResource(R.string.create_account)) }
            }
        }
        Spacer(Modifier.height(16.dp))
    }

    if (forgot && found != null) {
        val canMail = cfg?.mail == true
        val hasEmail = email.isNotBlank()
        AlertDialog(
            { forgot = false },
            icon = { Ic(ic.key, tint = MaterialTheme.colorScheme.secondary) },
            title = { Text(stringResource(R.string.forgot_title)) },
            text = {
                Text(when {
                    !canMail -> stringResource(R.string.forgot_no_mail_text)
                    !hasEmail -> stringResource(R.string.forgot_need_email)
                    else -> stringResource(R.string.forgot_text, email.trim())
                })
            },
            confirmButton = {
                if (canMail && hasEmail) TextButton({ forgot = false; vm.forgotPassword(found.url, email) }) { Text(stringResource(R.string.forgot_send)) }
                else TextButton({ forgot = false }) { Text(stringResource(R.string.ok)) }
            },
            dismissButton = { if (canMail && hasEmail) TextButton({ forgot = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

@Composable
private fun RegisterScreen(vm: MainViewModel, server: ServerProbe, onBack: () -> Unit, onWaiting: () -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    val error by vm.loginError.collectAsStateWithLifecycle()
    val busy by vm.loginBusy.collectAsStateWithLifecycle()
    val valid = name.isNotBlank() && email.isNotBlank() && password.length >= 10
    val submit = { if (valid) vm.register(server.url, name, email, password) { signedIn -> if (!signedIn) onWaiting() } }

    Column(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.create_account), Modifier.padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp)) {
            Text(stringResource(R.string.register_server, server.url.removePrefix("https://")), color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedTextField(
                name, { name = it }, Modifier.fillMaxWidth().padding(top = 16.dp), singleLine = true, label = { Text(stringResource(R.string.auth_name)) },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next, capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.Words),
            )
            OutlinedTextField(
                email, { email = it }, Modifier.fillMaxWidth().padding(top = 12.dp), singleLine = true, label = { Text(stringResource(R.string.auth_email)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            )
            PasswordField(password, { password = it }, stringResource(R.string.auth_password), Modifier.padding(top = 12.dp), ImeAction.Done, onDone = submit)
            Row(Modifier.padding(top = 6.dp, start = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                val ok = password.length >= 10
                Ic(if (ok) ic.check else ic.x, tint = if (ok) OkColor else MaterialTheme.colorScheme.onSurfaceVariant, size = 16.dp)
                Text(stringResource(R.string.password_hint), style = MaterialTheme.typography.bodySmall, color = if (ok) OkColor else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(
                stringResource(if (server.config.setup) R.string.register_first_admin else R.string.register_verify_note),
                Modifier.padding(top = 16.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            error?.let { Text(stringResource(it), Modifier.padding(top = 12.dp), color = MaterialTheme.colorScheme.error) }
        }
        Button(submit, Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 16.dp).height(56.dp), enabled = valid && !busy, shape = RoundedCornerShape(28.dp)) {
            Text(stringResource(R.string.create_account), style = MaterialTheme.typography.titleMedium)
        }
    }
}

@Composable
private fun Brand(modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.primary), Alignment.Center) {
            Ic(ic.check, tint = MaterialTheme.colorScheme.onPrimary, size = 22.dp)
        }
        Text("remio", style = MaterialTheme.typography.headlineSmall.copy(fontSize = 24.sp, fontWeight = FontWeight.Medium))
    }
}

@Composable
private fun OrDivider(modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
        Text(stringResource(R.string.auth_or), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
    }
}

@Composable
private fun OidcLabel(name: String) {
    Ic(ic.login, size = 18.dp)
    Text(stringResource(R.string.login_with, name), Modifier.padding(start = 8.dp), style = MaterialTheme.typography.titleMedium)
}

/** A password field with a show/hide toggle. */
@Composable
fun PasswordField(
    value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, ime: ImeAction = ImeAction.Done, onDone: () -> Unit = {},
) {
    var shown by rememberSaveable { mutableStateOf(false) }
    OutlinedTextField(
        value, onChange, modifier.fillMaxWidth().widthIn(max = 560.dp), singleLine = true, label = { Text(label) },
        visualTransformation = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ime, autoCorrectEnabled = false),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        trailingIcon = {
            IconButton({ shown = !shown }) {
                Ic(if (shown) ic.eyeOff else ic.eye, tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    description = stringResource(if (shown) R.string.auth_hide_password else R.string.auth_show_password))
            }
        },
    )
}
