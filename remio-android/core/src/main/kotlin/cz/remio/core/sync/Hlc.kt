package cz.remio.core.sync

/** HLC `wallMs.counter.deviceTag`, ordered by (wall, counter, tag), the same as server and web (D-028, SYNC.md). */
data class Hlc(val wall: Long, val counter: Int, val tag: String) {
    companion object {
        private val RE = Regex("^(\\d{1,15})\\.(\\d{1,6})\\.([A-Za-z0-9-]{1,64})$")

        fun parse(s: String): Hlc? = RE.matchEntire(s)?.destructured?.let { (w, c, t) -> Hlc(w.toLong(), c.toInt(), t) }

        /** Unparsable values sort lowest, so a corrupt value never wins over a valid one. */
        fun compare(a: String, b: String): Int {
            val x = parse(a)
            val y = parse(b)
            return when {
                x == null && y == null -> 0
                x == null -> -1
                y == null -> 1
                x.wall != y.wall -> x.wall.compareTo(y.wall)
                x.counter != y.counter -> x.counter.compareTo(y.counter)
                else -> x.tag.compareTo(y.tag)
            }
        }
    }

    override fun toString() = "$wall.${counter.toString().padStart(4, '0')}.$tag"
}

/** Clock of one device. `tag` must be unique per device (the device id), two devices sharing it could produce equal HLCs. */
class HlcClock(private val tag: String, private val now: () -> Long = System::currentTimeMillis, wall: Long = 0, counter: Int = 0) {
    var wall = wall; private set
    var counter = counter; private set

    @Synchronized
    fun tick(): String {
        val t = now()
        if (t > wall) { wall = t; counter = 0 } else counter++
        return Hlc(wall, counter, tag).toString()
    }

    /** Moves past any HLC seen from the server, so our next change wins over what we already saw. */
    @Synchronized
    fun observe(remote: String) {
        val p = Hlc.parse(remote) ?: return
        if (p.wall > wall || (p.wall == wall && p.counter > counter)) { wall = p.wall; counter = p.counter }
    }
}
