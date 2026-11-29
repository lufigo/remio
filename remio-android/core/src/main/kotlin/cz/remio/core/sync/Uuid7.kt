package cz.remio.core.sync

import java.security.SecureRandom

/** UUIDv7 (D-029): 48-bit unix ms, then random. Sortable by creation time. */
object Uuid7 {
    private val rng = SecureRandom()

    fun generate(now: Long = System.currentTimeMillis(), rand: (Int) -> ByteArray = { ByteArray(it).also(rng::nextBytes) }): String {
        val b = ByteArray(16)
        rand(10).copyInto(b, 6)
        for (i in 0 until 6) b[i] = ((now shr (8 * (5 - i))) and 0xff).toByte()
        b[6] = ((b[6].toInt() and 0x0f) or 0x70).toByte()
        b[8] = ((b[8].toInt() and 0x3f) or 0x80).toByte()
        val h = b.joinToString("") { "%02x".format(it) }
        return "${h.take(8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}"
    }
}
