package cz.remio.core.push

import cz.remio.core.net.PushToken
import cz.remio.core.net.RemioJson
import cz.remio.core.net.UnifiedPushToken
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PushChoiceTest {
    private val ntfy = listOf("io.heckel.ntfy")

    @Test fun autoPrefersFcm() {
        assertEquals(PushMethod.FCM, PushChoice.method(PushMode.AUTO, fcmAvailable = true, distributors = ntfy))
        assertEquals(PushMethod.FCM, PushChoice.method(PushMode.AUTO, fcmAvailable = true, distributors = emptyList()))
    }

    @Test fun autoFallsBackToUnifiedPushThenNothing() {
        assertEquals(PushMethod.UNIFIED_PUSH, PushChoice.method(PushMode.AUTO, fcmAvailable = false, distributors = ntfy))
        assertEquals(PushMethod.NONE, PushChoice.method(PushMode.AUTO, fcmAvailable = false, distributors = emptyList()))
    }

    @Test fun explicitChoiceIsKeptEvenWithPlayServices() {
        assertEquals(PushMethod.UNIFIED_PUSH, PushChoice.method(PushMode.UNIFIED_PUSH, fcmAvailable = true, distributors = ntfy))
        assertEquals(PushMethod.FCM, PushChoice.method(PushMode.FCM, fcmAvailable = true, distributors = ntfy))
    }

    @Test fun explicitChoiceUnavailableMeansNone() {
        assertEquals(PushMethod.NONE, PushChoice.method(PushMode.UNIFIED_PUSH, fcmAvailable = true, distributors = emptyList()))
        assertEquals(PushMethod.NONE, PushChoice.method(PushMode.FCM, fcmAvailable = false, distributors = ntfy))
    }

    @Test fun modeKeys() {
        assertEquals(PushMode.UNIFIED_PUSH, PushMode.of("unifiedpush"))
        assertEquals(PushMode.AUTO, PushMode.of(null))
        assertEquals(PushMode.AUTO, PushMode.of("bogus"))
    }

    @Test fun distributorPick() {
        val two = listOf("org.example.b", "io.heckel.ntfy")
        assertEquals("org.example.b", PushChoice.distributor("org.example.b", "io.heckel.ntfy", two))
        assertEquals("io.heckel.ntfy", PushChoice.distributor("gone.app", "io.heckel.ntfy", two))
        assertEquals("io.heckel.ntfy", PushChoice.distributor(null, null, two)) // sorted, stable
        assertNull(PushChoice.distributor("x", "y", emptyList()))
    }

    @Test fun fcmTokenIsAString() {
        assertEquals("""{"provider":"fcm","token":"abc:def"}""", RemioJson.encodeToString(PushToken.serializer(), PushToken.fcm("abc:def")))
    }

    @Test fun unifiedPushTokenIsAnObject() {
        val t = PushToken.unifiedPush(UnifiedPushToken("https://ntfy.sh/upXYZ", "BPk", "aGk"))
        assertEquals(
            """{"provider":"unifiedpush","token":{"endpoint":"https://ntfy.sh/upXYZ","p256dh":"BPk","auth":"aGk"}}""",
            RemioJson.encodeToString(PushToken.serializer(), t),
        )
    }

    @Test fun payloads() {
        assertEquals(PushPayload("sync"), PushPayload.parse("""{"type":"sync"}""".toByteArray()))
        assertEquals(PushPayload("assigned", "Koupit mléko", "Jana"), PushPayload.parse("""{"type":"assigned","title":"Koupit mléko","body":"Jana","x":1}""".toByteArray()))
        assertNull(PushPayload.parse("not json".toByteArray()))
    }
}
