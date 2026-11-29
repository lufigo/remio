package cz.remio.android.ui

import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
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
    val found = probe?.getOrNull()
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val data = r.data
        val resp = data?.let(AuthorizationResponse::fromIntent)
        val denied = r.resultCode == Activity.RESULT_OK && data?.let(AuthorizationException::fromIntent) != null
        found?.let { vm.loginResult(it.url, resp?.authorizationCode, denied) }
    }

    Column(Modifier.fillMaxSize().systemBarsPadding().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Spacer(Modifier.height(48.dp))
        Text(stringResource(if (a.expired) R.string.login_again_title else R.string.login_title), style = MaterialTheme.typography.headlineMedium)
        Text(stringResource(if (a.expired) R.string.login_again_text else R.string.login_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(
            address, { address = it; vm.probe.value = null }, Modifier.fillMaxWidth(), singleLine = true,
            label = { Text(stringResource(R.string.server_address)) }, placeholder = { Text("https://remio.moje-domena.cz") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            isError = probe?.isFailure == true,
            supportingText = {
                probe?.exceptionOrNull()?.let { Text(stringResource(if (it is IllegalArgumentException) R.string.err_https else R.string.err_unreachable)) }
                    ?: found?.let { Text(stringResource(R.string.server_found, it.version)) }
            },
        )
        error?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error) }
        if (found == null) FilledTonalButton({ vm.checkServer(address) }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.server_check)) }
        else Button({ vm.prepareLogin(found) { launcher.launch(service.getAuthorizationRequestIntent(it)) } }, Modifier.fillMaxWidth().height(56.dp)) {
            Text(stringResource(R.string.login_button))
        }
        Text(stringResource(R.string.login_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
