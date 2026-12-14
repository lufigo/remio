package cz.remio.android.push

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import cz.remio.android.MainActivity
import cz.remio.android.R
import cz.remio.android.SyncDeps
import cz.remio.android.SyncWorker
import cz.remio.android.auth.Auth
import cz.remio.android.reminders.Channels
import cz.remio.core.net.PushToken
import cz.remio.core.net.UnifiedPushToken
import cz.remio.core.push.PushChoice
import cz.remio.core.push.PushMethod
import cz.remio.core.push.PushPayload
import dagger.hilt.android.EntryPointAccessors
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.INSTANCE_DEFAULT
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage
import kotlin.coroutines.resume

/**
 * Push for this device (D-086): FCM with Play services and google-services.json, otherwise UnifiedPush through an installed
 * distributor (ntfy and others), or neither, and then only the periodic [SyncWorker] keeps the data fresh.
 */
object Push {
    private const val TAG = "RemioPush"

    private fun deps(ctx: Context) = EntryPointAccessors.fromApplication(ctx.applicationContext, SyncDeps::class.java)

    /** google-services.json is in the build and Play services can deliver. */
    fun fcmAvailable(ctx: Context) = FirebaseApp.getApps(ctx).isNotEmpty() &&
        GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(ctx) == ConnectionResult.SUCCESS

    /** Installed UnifiedPush distributors (package names), without this app. */
    fun distributors(ctx: Context): List<String> = runCatching { UnifiedPush.getDistributors(ctx).filter { it != ctx.packageName } }.getOrDefault(emptyList())

    fun method(ctx: Context): PushMethod = PushChoice.method(deps(ctx).settings().pushMode.value, fcmAvailable(ctx), distributors(ctx))

    /** The distributor UnifiedPush uses or would use. */
    fun distributor(ctx: Context): String? =
        PushChoice.distributor(deps(ctx).settings().pushDistributor.value, runCatching { UnifiedPush.getSavedDistributor(ctx) }.getOrNull(), distributors(ctx))

    /**
     * Picks the method and tells the server where to push this device; called after sign-in, when Firebase rotates its token,
     * when the user changes the choice and when the distributor drops the registration. Unregisters the method not in use.
     */
    suspend fun register(ctx: Context, fcmToken: String? = null) {
        val d = deps(ctx)
        val settings = d.settings()
        val method = method(ctx)
        val before = settings.pushActive.value
        if (method != PushMethod.UNIFIED_PUSH && (before == PushMethod.UNIFIED_PUSH || UnifiedPush.getSavedDistributor(ctx) != null)) {
            runCatching { UnifiedPush.removeDistributor(ctx) }
        }
        if (method != PushMethod.FCM && before == PushMethod.FCM && FirebaseApp.getApps(ctx).isNotEmpty()) {
            runCatching { deleteFcmToken() }
        }
        settings.setPushActive(method)

        val a = d.session().auth.value as? Auth.LoggedIn ?: return
        val device = d.session().deviceId() ?: return
        when (method) {
            PushMethod.FCM -> {
                val t = fcmToken ?: currentToken() ?: return
                a.api.pushToken(device, PushToken.fcm(t))
            }
            PushMethod.UNIFIED_PUSH -> {
                val dist = distributor(ctx) ?: return
                if (UnifiedPush.getSavedDistributor(ctx) != dist) UnifiedPush.saveDistributor(ctx, dist)
                val vapid = a.api.vapid().publicKey
                // the endpoint comes back asynchronously in RemioUnifiedPushService.onNewEndpoint
                UnifiedPush.register(ctx, INSTANCE_DEFAULT, ctx.getString(R.string.app_name), vapid)
            }
            PushMethod.NONE -> Unit // the server keeps the stale token; a failed delivery there is harmless
        }
    }

    /** Sends a UnifiedPush endpoint to the server, unless the user has moved to another method meanwhile. */
    suspend fun sendEndpoint(ctx: Context, t: UnifiedPushToken) {
        if (method(ctx) != PushMethod.UNIFIED_PUSH) return
        val d = deps(ctx)
        val a = d.session().awaitReady() as? Auth.LoggedIn ?: return
        val device = d.session().deviceId() ?: return
        a.api.pushToken(device, PushToken.unifiedPush(t))
    }

    private suspend fun currentToken(): String? = suspendCancellableCoroutine { c ->
        FirebaseMessaging.getInstance().token.addOnCompleteListener { c.resume(if (it.isSuccessful) it.result else null) }
    }

    private suspend fun deleteFcmToken() = suspendCancellableCoroutine { c ->
        FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener { c.resume(Unit) }
    }

    /** A pull right now, as an expedited job: push handlers must not block. */
    fun syncNow(ctx: Context) {
        if (!deps(ctx).settings().autoSync.value) return
        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("sync-push", ExistingWorkPolicy.REPLACE, req)
    }

    /** The assignment notification, which for UnifiedPush the app shows itself (for FCM the system does). */
    fun showAssigned(ctx: Context, title: String, body: String?) {
        if (!deps(ctx).settings().notifyAssigned.value) return
        Channels.ensure(ctx)
        val nm = NotificationManagerCompat.from(ctx)
        if (!nm.areNotificationsEnabled()) return
        val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(ctx, Channels.ASSIGNED)
            .setSmallIcon(R.drawable.ic_notification).setContentTitle(title).setContentText(body)
            .setContentIntent(open).setAutoCancel(true).build()
        try { nm.notify("assigned", (title + body).hashCode(), n) } catch (e: SecurityException) { Log.w(TAG, "notification not allowed", e) }
    }

    internal fun enqueue(ctx: Context, data: androidx.work.Data) {
        val req = OneTimeWorkRequestBuilder<PushWorker>().setInputData(data)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("push-register", ExistingWorkPolicy.REPLACE, req)
    }
}

/** Network work for UnifiedPush events, which arrive on the main thread in a service that is unbound after a few seconds. */
class PushWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val endpoint = inputData.getString("endpoint")
        return runCatching {
            if (endpoint == null) Push.register(applicationContext)
            else Push.sendEndpoint(applicationContext, UnifiedPushToken(endpoint, inputData.getString("p256dh")!!, inputData.getString("auth")!!))
        }.fold({ Result.success() }, { if (runAttemptCount < 5) Result.retry() else Result.failure() })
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

/** UnifiedPush events (D-086). The connector decrypts the Web Push message with the keys it registered (RFC 8291). */
class RemioUnifiedPushService : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        val keys = endpoint.pubKeySet ?: return // registered with VAPID, so the distributor always hands keys; without them the server cannot encrypt
        Push.enqueue(applicationContext, workDataOf("endpoint" to endpoint.url, "p256dh" to keys.pubKey, "auth" to keys.auth))
    }

    override fun onMessage(message: PushMessage, instance: String) {
        if (!message.decrypted) return // the server always encrypts: a plain message did not come from it
        val p = PushPayload.parse(message.content) ?: return
        if (p.type == "assigned") p.title?.let { Push.showAssigned(applicationContext, it, p.body) }
        Push.syncNow(applicationContext)
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) {
        Log.w("RemioPush", "UnifiedPush registration failed: $reason")
    }

    /**
     * The distributor dropped us (uninstalled, or the app removed there): choose again and send the new endpoint.
     * At most once an hour, so a distributor that keeps refusing does not loop; the app start registers again anyway.
     * A switch of distributor is handled by the connector itself and arrives as [onNewEndpoint].
     */
    override fun onUnregistered(instance: String) {
        val prefs = applicationContext.getSharedPreferences("push", MODE_PRIVATE)
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("reregistered", 0) < 3_600_000) return
        prefs.edit().putLong("reregistered", now).apply()
        Push.enqueue(applicationContext, workDataOf())
    }
}
