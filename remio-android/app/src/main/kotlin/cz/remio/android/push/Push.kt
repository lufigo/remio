package cz.remio.android.push

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import cz.remio.android.SyncDeps
import cz.remio.android.auth.Auth
import cz.remio.core.net.PushToken
import dagger.hilt.android.EntryPointAccessors
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

object Push {
    /** False in a build without google-services.json: no push, the background sync keeps the data fresh. */
    fun available(ctx: Context) = FirebaseApp.getApps(ctx).isNotEmpty()

    /** Tells the server where to push this device; called after sign-in and whenever Firebase rotates the token. */
    suspend fun register(ctx: Context, token: String? = null) {
        if (!available(ctx)) return
        val session = EntryPointAccessors.fromApplication(ctx.applicationContext, SyncDeps::class.java).session()
        val a = session.auth.value as? Auth.LoggedIn ?: return
        val device = session.deviceId() ?: return
        val t = token ?: currentToken() ?: return
        a.api.pushToken(device, PushToken(token = t))
    }

    private suspend fun currentToken(): String? = suspendCancellableCoroutine { c ->
        FirebaseMessaging.getInstance().token.addOnCompleteListener { c.resume(it.result.takeIf { _ -> it.isSuccessful }) }
    }
}

/** A silent push ("sync") or an assignment: pull at once. The assignment notification itself is shown by the system from the push. */
class RemioMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        runBlocking { runCatching { Push.register(applicationContext, token) } }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val deps = EntryPointAccessors.fromApplication(applicationContext, SyncDeps::class.java)
        if (!deps.settings().autoSync.value) return
        runBlocking {
            runCatching {
                (deps.session().awaitReady() as? Auth.LoggedIn)?.repo?.sync()
                deps.calendar().nudge()
            }
        }
    }
}
