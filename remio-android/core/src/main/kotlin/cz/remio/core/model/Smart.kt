package cz.remio.core.model

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate

data class Parsed(val title: String, val fields: Map<String, JsonElement>, val tags: List<String>)

private fun w(src: String) = Regex("(?<![\\p{L}\\d])(?:$src)(?![\\p{L}\\d])", setOf(RegexOption.IGNORE_CASE))

private val WEEKDAYS = listOf(
    1 to "pondělí|pondeli|monday|mon", 2 to "úterý|utery|tuesday|tue", 3 to "středa|středu|streda|stredu|wednesday|wed",
    4 to "čtvrtek|ctvrtek|thursday|thu", 5 to "pátek|patek|friday|fri", 6 to "sobota|sobotu|saturday|sat", 7 to "neděle|nedeli|nedele|sunday|sun",
)
private val UNIT = mapOf(
    "den" to "day", "dní" to "day", "dny" to "day", "dni" to "day", "day" to "day", "days" to "day",
    "týden" to "week", "týdny" to "week", "týdnů" to "week", "tyden" to "week", "week" to "week", "weeks" to "week",
    "měsíc" to "month", "měsíce" to "month", "měsíců" to "month", "mesic" to "month", "month" to "month", "months" to "month",
    "rok" to "year", "roky" to "year", "let" to "year", "roku" to "year", "year" to "year", "years" to "year",
)
private val UNITS = UNIT.keys.joinToString("|")
private val FIXED = listOf("denně|daily" to "day", "týdně|tydne|weekly" to "week", "měsíčně|mesicne|monthly" to "month", "ročně|rocne|yearly|annually" to "year")

/**
 * Smart entry (D-043): picks date, time, repeat, #tags and !priority out of a typed line, in Czech and English.
 * Anything it does not recognise stays in the title. `today` is a local YYYY-MM-DD (floating time, D-009).
 * Port of web/src/lib/smart.ts, the cases in SmartTest are the web tests.
 */
fun parseSmart(input: String, today: String): Parsed {
    var s = " $input "
    val fields = linkedMapOf<String, JsonElement>()
    val tags = mutableListOf<String>()
    val kept = mutableListOf<String>() // text that looked like a date or time but is not goes back where it was
    val todayDate = LocalDate.parse(today)
    fun addDays(d: String, n: Int) = LocalDate.parse(d).plusDays(n.toLong()).toString()

    fun take(re: Regex, ok: (MatchResult) -> Boolean = { true }): MatchResult? {
        val r = re.find(s) ?: return null
        val good = ok(r)
        val mid = if (good) " " else " \u0000${kept.size.also { kept += r.value }}\u0000 "
        s = s.substring(0, r.range.first) + mid + s.substring(r.range.last + 1)
        return if (good) r else null
    }
    fun MatchResult.g(i: Int) = if (i < groups.size) groups[i]?.value else null

    // tags and priority
    s = Regex("(?<=\\s)#([\\p{L}\\d_-]{1,60})(?=\\s)").replace(s) { m ->
        val n = m.groupValues[1]
        if (tags.none { it.equals(n, ignoreCase = true) }) tags += n
        " "
    }
    take(Regex("(?<=\\s)(!{1,3})(?=\\s)"))?.let { fields["priority"] = JsonPrimitive(it.g(1)!!.length) }

    // repeat
    var freq: String? = null
    var interval = 1
    take(w("(?:každ[ýéá]|every)\\s+(\\d{1,3})\\s*($UNITS)"))?.let { freq = UNIT[it.g(2)!!.lowercase()]; interval = it.g(1)!!.toInt() }
    if (freq == null) take(w("(?:každ[ýéá]|every)\\s+($UNITS)"))?.let { freq = UNIT[it.g(1)!!.lowercase()] }
    if (freq == null) for ((src, f) in FIXED) if (take(w(src)) != null) { freq = f; break }

    // time: "v 12", "ve 12:30", "at 5pm", "12:30"
    val okTime = { r: MatchResult -> r.g(1)!!.toInt() <= 23 && (r.g(2)?.toInt() ?: 0) <= 59 }
    val tm = take(w("(?:v|ve|at|@)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?"), okTime) ?: take(Regex("(?<![\\d:])(\\d{1,2}):(\\d{2})(?![\\d:])"), okTime)
    var time: String? = null
    if (tm != null) {
        var h = tm.g(1)!!.toInt()
        val ap = tm.g(3)?.lowercase()
        if (ap == "pm" && h < 12) h += 12 else if (ap == "am" && h == 12) h = 0
        time = "%02d:%02d".format(h, tm.g(2)?.toInt() ?: 0)
    }

    // date
    var date: String? = null
    if (take(w("pozítří|pozitri|day after tomorrow")) != null) date = addDays(today, 2)
    if (date == null && take(w("zítra|zitra|tomorrow")) != null) date = addDays(today, 1)
    if (date == null && take(w("dnes|dneska|today")) != null) date = today
    if (date == null) take(w("za\\s+(\\d{1,3})\\s*(dní|dny|dni|den|týdny|týdnů|týden|tyden|in\\s+\\d+)|in\\s+(\\d{1,3})\\s*(days?|weeks?)"))?.let { m ->
        val n = (m.g(1) ?: m.g(3))!!.toInt()
        val u = (m.g(2) ?: m.g(4) ?: "").lowercase()
        date = addDays(today, if (Regex("^(týd|tyd|week)").containsMatchIn(u)) n * 7 else n)
    }
    if (date == null) take(Regex("(?<![\\d.])(\\d{4})-(\\d{2})-(\\d{2})(?![\\d])")) { runCatching { LocalDate.parse(it.value) }.isSuccess }?.let { date = it.value }
    if (date == null) {
        val real = { r: MatchResult -> runCatching { LocalDate.of(r.g(3)?.toInt() ?: todayDate.year, r.g(2)!!.toInt(), r.g(1)!!.toInt()) }.isSuccess }
        take(Regex("(?<![\\d.])(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?:\\s?(\\d{4}))?(?![\\d])"), real)?.let { m ->
            var d = LocalDate.of(m.g(3)?.toInt() ?: todayDate.year, m.g(2)!!.toInt(), m.g(1)!!.toInt())
            if (m.g(3) == null && d < todayDate) d = d.plusYears(1)
            date = d.toString()
        }
    }
    if (date == null) for ((n, src) in WEEKDAYS) {
        if (take(w("(?:v|ve|o|on|next)\\s+(?:$src)|(?:$src)")) != null) {
            date = addDays(today, (n - todayDate.dayOfWeek.value + 6) % 7 + 1) // strictly after today
            break
        }
    }

    if (freq != null || time != null) date = date ?: today // a reminder time or a repeat needs a date
    date?.let { fields["remind_date"] = JsonPrimitive(it) }
    time?.let { fields["remind_time"] = JsonPrimitive(it) }
    freq?.let { f ->
        fields["repeat_rule"] = RepeatRule(f, interval, monthday = if (f == "month") date!!.substring(8, 10).toInt() else null).toJson()
    }

    val title = s.replace(Regex("\u0000(\\d+)\u0000")) { kept[it.groupValues[1].toInt()] }
        .replace(Regex("\\s+"), " ").replace(Regex("\\s+([,.;:])"), "$1").trim()
    return Parsed(title.ifEmpty { input.trim() }, fields, tags)
}
