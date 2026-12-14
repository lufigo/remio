package cz.remio.core.push

import cz.remio.core.net.RemioJson
import kotlinx.serialization.Serializable

/** What the user picked in Settings (D-086). Stored by [key]. */
enum class PushMode(val key: String) {
    AUTO("auto"), FCM("fcm"), UNIFIED_PUSH("unifiedpush");

    companion object {
        fun of(key: String?) = entries.firstOrNull { it.key == key } ?: AUTO
    }
}

/** How this device actually gets pushes. [NONE] leaves only the periodic background sync. */
enum class PushMethod(val key: String) {
    FCM("fcm"), UNIFIED_PUSH("unifiedpush"), NONE("none");

    companion object {
        fun of(key: String?) = entries.firstOrNull { it.key == key } ?: NONE
    }
}

object PushChoice {
    /**
     * Automatic: FCM with Play services and google-services.json, otherwise UnifiedPush when a distributor is installed.
     * An explicit choice that is not available on this device falls back to nothing rather than to the other method.
     */
    fun method(mode: PushMode, fcmAvailable: Boolean, distributors: List<String>): PushMethod = when (mode) {
        PushMode.AUTO -> when {
            fcmAvailable -> PushMethod.FCM
            distributors.isNotEmpty() -> PushMethod.UNIFIED_PUSH
            else -> PushMethod.NONE
        }
        PushMode.FCM -> if (fcmAvailable) PushMethod.FCM else PushMethod.NONE
        PushMode.UNIFIED_PUSH -> if (distributors.isNotEmpty()) PushMethod.UNIFIED_PUSH else PushMethod.NONE
    }

    /** The user's pick if still installed, then the one in use, then the first installed one (sorted, so it stays stable). */
    fun distributor(picked: String?, saved: String?, available: List<String>): String? = when {
        picked != null && picked in available -> picked
        saved != null && saved in available -> saved
        else -> available.sorted().firstOrNull()
    }
}

/** The decrypted body of a server push: `{"type":"sync"}` or `{"type":"assigned","title":…,"body":…}`. */
@Serializable
data class PushPayload(val type: String, val title: String? = null, val body: String? = null) {
    companion object {
        fun parse(bytes: ByteArray): PushPayload? = runCatching { RemioJson.decodeFromString(serializer(), bytes.decodeToString()) }.getOrNull()
    }
}
