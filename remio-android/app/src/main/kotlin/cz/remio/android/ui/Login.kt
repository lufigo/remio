package cz.remio.android.ui

import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.unit.sp
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth
import net.openid.appauth.AuthorizationException
import net.openid.appauth.AuthorizationResponse
import net.openid.appauth.AuthorizationService

@Composable
fun LoginScreen(vm: MainViewModel, a: Auth.LoggedOut) {
    val ctx = LocalContext.current
    val service = remember { AuthorizationService(ctx) }
    DisposableEffect(Unit) { onDispose { service.dispose() } }
    var address by rememberSaveable { mutableStateOf(a.serverUrl) }
    val probe by vm.probe.collectAsStateWithLifecycle()
    val error by vm.loginError.collectAsStateWithLifecycle()
    val detail by vm.loginDetail.collectAsStateWithLifecycle()
    val found = probe?.getOrNull()
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val data = r.data
        val resp = data?.let(AuthorizationResponse::fromIntent)
        val denied = r.resultCode == Activity.RESULT_OK && data?.let(AuthorizationException::fromIntent) != null
        found?.let { vm.loginResult(it.url, resp?.authorizationCode, denied) }
    }

    Column(Modifier.fillMaxSize().systemBarsPadding().padding(horizontal = 24.dp)) {
        Row(Modifier.padding(top = 56.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            androidx.compose.foundation.layout.Box(
                Modifier.size(48.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.primary), androidx.compose.ui.Alignment.Center,
            ) { Ic(ic.check, tint = MaterialTheme.colorScheme.onPrimary) }
            Text("remio", style = MaterialTheme.typography.headlineSmall.copy(fontSize = 28.sp, lineHeight = 36.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Medium))
        }
        Text(stringResource(if (a.expired) R.string.login_again_title else R.string.login_title), Modifier.padding(top = 40.dp), style = MaterialTheme.typography.headlineLarge)
        Text(stringResource(if (a.expired) R.string.login_again_text else R.string.login_intro), Modifier.padding(top = 12.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(
            address, { address = it; vm.probe.value = null }, Modifier.fillMaxWidth().padding(top = 36.dp), singleLine = true,
            label = { Text(stringResource(R.string.server_address)) }, placeholder = { Text("https://remio.moje-domena.cz") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            isError = probe?.isFailure == true,
            supportingText = {
                probe?.exceptionOrNull()?.let { Text(stringResource(if (it is IllegalArgumentException) R.string.err_https else R.string.err_unreachable)) }
            },
        )
        found?.let {
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Ic(ic.check, tint = OkColor, size = 16.dp)
                Text(if (it.version == "?") stringResource(R.string.server_found_nover) else stringResource(R.string.server_found, it.version), style = MaterialTheme.typography.bodyMedium, color = OkColor)
            }
        }
        error?.let { Text(stringResource(it), Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error) }
        detail?.let { Text(it, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        Text(stringResource(R.string.login_note), Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
        if (found == null) Button({ vm.checkServer(address) }, Modifier.fillMaxWidth().height(56.dp), shape = androidx.compose.foundation.shape.RoundedCornerShape(28.dp)) {
            Text(stringResource(R.string.server_check), style = MaterialTheme.typography.titleMedium)
        } else Button({ vm.prepareLogin(found) { launcher.launch(service.getAuthorizationRequestIntent(it)) } }, Modifier.fillMaxWidth().height(56.dp), shape = androidx.compose.foundation.shape.RoundedCornerShape(28.dp)) {
            Text(stringResource(R.string.login_button), style = MaterialTheme.typography.titleMedium)
        }
        Text(stringResource(R.string.login_hint), Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 24.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}
