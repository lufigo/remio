package cz.remio.android.auth

import android.content.Context
import android.net.Uri
import android.os.Build
import androidx.core.content.edit
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import cz.remio.android.BuildConfig
import cz.remio.core.net.ApiFactory
import cz.remio.core.net.AuthConfig
import cz.remio.core.net.DeviceInfo
import cz.remio.core.net.RemioApi
import cz.remio.core.net.TokenRequest
import cz.remio.core.net.TokenStore
import cz.remio.core.net.normalizeServerUrl
import cz.remio.core.sync.LocalStore
import cz.remio.core.sync.SyncRepo
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import net.openid.appauth.AuthorizationRequest
import net.openid.appauth.AuthorizationServiceConfiguration
import net.openid.appauth.ResponseTypeValues
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.resume

sealed interface Auth {
    data object Loading : Auth
    /** `expired`: the session ended but local data is kept and will be sent after signing in again. */
    data class LoggedOut(val expired: Boolean = false, val serverUrl: String = "") : Auth
    data class LoggedIn(val serverUrl: String, val userId: String, val name: String, val repo: SyncRepo, val conn: cz.remio.core.net.Connection) : Auth {
        val api: RemioApi get() = conn.api
    }
}

class ServerProbe(val url: String, val version: String, val config: AuthConfig)

/** Server address, tokens (Keystore-backed, D-022 and SERVER.md) and the sync repository of the signed-in user. */
@Singleton
class SessionManager @Inject constructor(@ApplicationContext private val ctx: Context, private val store: LocalStore, private val settings: SettingsStore) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val prefs = ctx.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val secure by lazy {
        EncryptedSharedPreferences.create(
            ctx, "tokens", MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV, EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }
    private val tokens = object : TokenStore {
        override var access: String?
            get() = secure.getString("access", null)
            set(v) = secure.edit { if (v == null) remove("access") else putString("access", v) }
        override var refresh: String?
            get() = secure.getString("refresh", null)
            set(v) = secure.edit { if (v == null) remove("refresh") else putString("refresh", v) }
        override fun update(access: String?, refresh: String?) = secure.edit {
            if (access == null) remove("access") else putString("access", access)
            if (refresh == null) remove("refresh") else putString("refresh", refresh)
        }
    }

    private val _auth = MutableStateFlow<Auth>(Auth.Loading)
    val auth: StateFlow<Auth> = _auth.asStateFlow()

    init { scope.launch { runCatching { restore() }.onFailure { _auth.value = Auth.LoggedOut() } } } // a broken keystore must not leave the app on Loading forever

    /** Background work in a process that was just started waits here until the saved session is read. */
    suspend fun awaitReady(): Auth = _auth.first { it !is Auth.Loading }

    private fun conn(url: String) = ApiFactory.connect(url, tokens, onAuthLost = { _auth.value = Auth.LoggedOut(expired = true, serverUrl = url) })
    private fun api(url: String) = conn(url).api

    private suspend fun restore() {
        val url = prefs.getString("server", null)
        val dev = prefs.getString("device", null)
        val uid = prefs.getString("user", null)
        if (url == null || dev == null || uid == null || tokens.refresh == null) { _auth.value = Auth.LoggedOut(serverUrl = url ?: ""); return }
        val c = conn(url)
        _auth.value = Auth.LoggedIn(url, uid, prefs.getString("name", "") ?: "", SyncRepo.open(store, c.api, dev, uid), c)
    }

    /** HTTPS only (D-022): returns null for anything else without touching the network. */
    suspend fun probe(input: String): Result<ServerProbe> = runCatching {
        val url = normalizeServerUrl(input) ?: throw IllegalArgumentException("https")
        val api = api(url)
        ServerProbe(url, api.health().version ?: "?", api.config())
    }

    suspend fun authRequest(p: ServerProbe): AuthorizationRequest {
        val cfg = suspendCancellableCoroutine { c ->
            AuthorizationServiceConfiguration.fetchFromIssuer(Uri.parse(p.config.issuer)) { conf, ex ->
                if (conf != null) c.resume(Result.success(conf)) else c.resume(Result.failure(ex ?: IllegalStateException("discovery")))
            }
        }.getOrThrow()
        return AuthorizationRequest.Builder(cfg, p.config.clientId, ResponseTypeValues.CODE, Uri.parse(REDIRECT))
            .setScopes(p.config.scopes.ifEmpty { listOf("openid", "profile") })
            .setNonce(null) // AppAuth adds one by default; the server's code exchange does not check it and rejects an id_token carrying it
            .build()
    }

    suspend fun completeLogin(serverUrl: String, code: String, verifier: String): Result<Unit> = runCatching {
        val c = conn(serverUrl)
        val api = c.api
        val t = api.token(TokenRequest(code, verifier, REDIRECT, DeviceInfo(Build.MODEL ?: "Android", appVersion = BuildConfig.VERSION_NAME)))
        tokens.update(t.accessToken, t.refreshToken)
        val me = api.me()
        val deviceId = t.deviceId ?: me.deviceId ?: error("no device id")
        if (prefs.getString("user", null) != me.id) store.clearAll() // another account: nothing of the old one may leak
        prefs.edit { putString("server", serverUrl); putString("device", deviceId); putString("user", me.id); putString("name", me.displayName) }
        me.prefs?.allDayTime?.let { settings.setAllDayTime(it, push = false) }
        _auth.value = Auth.LoggedIn(serverUrl, me.id, me.displayName, SyncRepo.open(store, api, deviceId, me.id), c)
    }

    fun deviceId(): String? = prefs.getString("device", null)

    /** Session ended (refresh failed or the user asked): local data and queued edits stay for the next sign-in. */
    fun expire() { (_auth.value as? Auth.LoggedIn)?.let { _auth.value = Auth.LoggedOut(expired = true, serverUrl = it.serverUrl) } }

    suspend fun signOut() {
        (_auth.value as? Auth.LoggedIn)?.let { runCatching { it.api.logout() } }
        tokens.update(null, null)
        store.clearAll()
        prefs.edit { clear() }
        _auth.value = Auth.LoggedOut()
    }

    companion object { const val REDIRECT = "cz.remio.android:/oauth" }
}
