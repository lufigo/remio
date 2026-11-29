package cz.remio.core.sync

/**
 * Port of the `fractional-indexing` npm package (base62), which the web client uses for task order.
 * Both must agree on every key, the pinned vectors in FractionalIndexTest come from the package.
 */
object FractionalIndex {
    private const val DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    private const val ZERO = '0'
    private val SMALLEST = "A" + ZERO.toString().repeat(26)

    /** Order key between `a` and `b` (null = open end). Throws IllegalArgumentException on invalid or unordered input. */
    fun between(a: String?, b: String?): String {
        a?.let(::validate)
        b?.let(::validate)
        require(a == null || b == null || a < b) { "$a >= $b" }
        if (a == null) {
            if (b == null) return "a$ZERO"
            val ib = integerPart(b)
            val fb = b.substring(ib.length)
            if (ib == SMALLEST) return ib + midpoint("", fb)
            if (ib < b) return ib
            return requireNotNull(decrement(ib)) { "cannot decrement" }
        }
        if (b == null) {
            val ia = integerPart(a)
            val fa = a.substring(ia.length)
            return increment(ia) ?: (ia + midpoint(fa, null))
        }
        val ia = integerPart(a)
        val fa = a.substring(ia.length)
        val ib = integerPart(b)
        val fb = b.substring(ib.length)
        if (ia == ib) return ia + midpoint(fa, fb)
        val i = requireNotNull(increment(ia)) { "cannot increment" }
        return if (i < b) i else ia + midpoint(fa, null)
    }

    private fun midpoint(a: String, b: String?): String {
        require(b == null || a < b) { "$a >= $b" }
        require(!a.endsWith(ZERO) && (b == null || !b.endsWith(ZERO))) { "trailing zero" }
        if (b != null) {
            var n = 0
            while (n < b.length && a.getOrElse(n) { ZERO } == b[n]) n++
            if (n > 0) return b.substring(0, n) + midpoint(a.substring(minOf(n, a.length)), b.substring(n))
        }
        val da = if (a.isNotEmpty()) DIGITS.indexOf(a[0]) else 0
        val db = if (b != null) DIGITS.indexOf(b[0]) else DIGITS.length
        if (db - da > 1) return DIGITS[Math.round(0.5 * (da + db)).toInt()].toString()
        return if (b != null && b.length > 1) b.substring(0, 1) else DIGITS[da] + midpoint(a.drop(1), null)
    }

    private fun intLength(head: Char): Int = when (head) {
        in 'a'..'z' -> head - 'a' + 2
        in 'A'..'Z' -> 'Z' - head + 2
        else -> throw IllegalArgumentException("invalid order key head: $head")
    }

    private fun integerPart(key: String): String {
        val n = intLength(key[0])
        require(n <= key.length) { "invalid order key: $key" }
        return key.substring(0, n)
    }

    private fun validate(key: String) {
        require(key != SMALLEST) { "invalid order key: $key" }
        val i = integerPart(key)
        require(!key.substring(i.length).endsWith(ZERO)) { "invalid order key: $key" }
    }

    private fun increment(x: String): String? {
        var head = x[0]
        val digs = x.substring(1).toCharArray().toMutableList()
        var carry = true
        var i = digs.size - 1
        while (carry && i >= 0) {
            val d = DIGITS.indexOf(digs[i]) + 1
            if (d == DIGITS.length) digs[i] = ZERO else { digs[i] = DIGITS[d]; carry = false }
            i--
        }
        if (carry) {
            if (head == 'Z') return "a$ZERO"
            if (head == 'z') return null
            head += 1
            if (head > 'a') digs.add(ZERO) else digs.removeAt(digs.size - 1)
        }
        return head + digs.joinToString("")
    }

    private fun decrement(x: String): String? {
        var head = x[0]
        val digs = x.substring(1).toCharArray().toMutableList()
        var borrow = true
        var i = digs.size - 1
        while (borrow && i >= 0) {
            val d = DIGITS.indexOf(digs[i]) - 1
            if (d == -1) digs[i] = DIGITS.last() else { digs[i] = DIGITS[d]; borrow = false }
            i--
        }
        if (borrow) {
            if (head == 'a') return "Z" + DIGITS.last()
            if (head == 'A') return null
            head -= 1
            if (head < 'Z') digs.add(DIGITS.last()) else digs.removeAt(digs.size - 1)
        }
        return head + digs.joinToString("")
    }
}
