package cz.remio.core.calendar

import cz.remio.core.sync.Entities
import cz.remio.core.sync.Rec
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import uniffi.cal_core.ExpandIn
import uniffi.cal_core.OverrideIn
import uniffi.cal_core.SeriesIn
import uniffi.cal_core.expand

/**
 * The calendar module (D-089 to D-103): records to view models, wall-clock arithmetic and the occurrences cal-core
 * expands. The same rules as `web/src/lib/calendar.ts`, so the clients agree on what a record means.
 */
enum class Role { OWNER, WRITE, READ, BUSY;
    val canEdit get() = this == OWNER || this == WRITE
    companion object { fun of(s: String?) = when (s) { "owner" -> OWNER; "write" -> WRITE; "busy" -> BUSY; else -> READ } }
}

data class Alarms(val timed: List<Int>, val allDay: List<Int>)

data class CalendarT(
    val id: String, val name: String, val color: String, val icon: String?, val position: String, val kind: String,
    val role: Role, val hidden: Boolean, val notifyChanges: Boolean, val defaultAlarms: Alarms, val memberId: String?, val shared: Boolean,
    /** Events come from outside only: a subscribed address or the holiday generator (D-093, D-104). */
    val readOnly: Boolean = false, val syncedAt: String? = null, val syncError: String? = null, val refreshMin: Int? = null,
) {
    /** Events may be written here: by role, never in a subscription or holidays. */
    val canEdit get() = role.canEdit && !readOnly
}

enum class Response(val wire: String) { NEEDS_ACTION("needs_action"), ACCEPTED("accepted"), TENTATIVE("tentative"), DECLINED("declined");
    companion object { fun of(s: String?) = entries.find { it.wire == s } ?: NEEDS_ACTION } }

/** My invitation to someone's event (D-091): the row lives in the organizer's calendar. */
data class Invite(val id: String, val eventId: String, val calendarId: String, val response: Response, val displayCalendarId: String?)
/** A guest invited by e-mail (D-107): only the guest's page sets [response]. */
data class Guest(val id: String, val calendarId: String, val eventId: String, val email: String, val name: String?, val response: Response)

/** Live guests by event id, sorted by what the list shows (the name, else the address). */
fun guestsOf(recs: List<Rec>): Map<String, List<Guest>> = recs.asSequence()
    .filter { it.entity == Entities.EVENT_GUEST && !it.isDeleted && it.str("event_id") != null && it.str("email") != null }
    .map { r -> Guest(r.id, r.listId, r.str("event_id")!!, r.str("email")!!, r.str("name")?.ifBlank { null }, Response.of(r.str("response"))) }
    .groupBy { it.eventId }
    .mapValues { (_, v) -> v.sortedBy { (it.name ?: it.email).lowercase() } }

/** Whether [s] looks like an address worth inviting; the server checks it properly. */
fun looksLikeEmail(s: String) = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(s.trim())

/** Where an invited event shows: the attendee's chosen calendar (colour, hiding) and the invitation itself. */
data class InvitedAt(val cal: CalendarT, val invite: Invite)

data class EventT(
    val id: String, val calendarId: String, val uid: String, val seriesId: String?, val recurrenceId: String?, val splitFrom: String?,
    val title: String, val location: String?, val notes: String, val url: String?, val conferenceUrl: String?,
    val start: String, val startTz: String?, val end: String, val endTz: String?,
    val rrule: String?, val rdates: List<String>, val exdates: List<String>,
    val status: String, val transparency: String, val color: String?, val private: Boolean, val travelMin: Int?, val busy: Boolean,
    val attendeesEdit: Boolean = false,
)

/** One occurrence on screen: times as instants in ms, all-day ones as local dates. */
data class Occ(
    val key: String, val ev: EventT, val master: EventT, val recurrenceId: String?, val recurring: Boolean,
    val start: String, val startTz: String?, val end: String, val endTz: String?,
    val allDay: Boolean, val startMs: Long, val endMs: Long, val cal: CalendarT,
    /** Set when I am invited to this event. */
    val invite: Invite? = null,
)

data class EventAlarm(val id: String, val calendarId: String, val eventId: String, val offsetMin: Int?, val at: String?, val urgent: Boolean)

val DEFAULT_ALARMS = Alarms(listOf(-15), listOf(-900))
val CAL_COLORS = listOf("#0071e3", "#1b8a3d", "#c46f00", "#8e3fc8", "#0e7c86", "#c0204a", "#5e5ce6", "#6b7785")

private fun Rec.v(n: String): JsonElement? = fields[n]?.v?.takeIf { it !is JsonNull }
fun Rec.str(n: String): String? = (v(n) as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun Rec.bool(n: String) = (v(n) as? JsonPrimitive)?.booleanOrNull == true
private fun Rec.strs(n: String) = (v(n) as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.content } ?: emptyList()
private fun ints(e: JsonElement?) = (e as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.intOrNull } ?: emptyList()

fun toCalendar(r: Rec, mine: Rec?, members: Int): CalendarT {
    val da = mine?.v("default_alarms") as? JsonObject
    return CalendarT(
        id = r.id, name = r.str("name") ?: "", icon = r.str("icon"), position = r.str("position") ?: "", kind = r.str("kind") ?: "local",
        color = mine?.str("color")?.takeIf { it.isNotEmpty() } ?: r.str("color")?.takeIf { it.isNotEmpty() } ?: CAL_COLORS[0],
        role = Role.of(mine?.str("role")), hidden = mine?.bool("hidden") == true, notifyChanges = mine?.bool("notify_changes") == true,
        defaultAlarms = da?.let { Alarms(ints(it["timed"]), ints(it["all_day"])) } ?: DEFAULT_ALARMS,
        memberId = mine?.id, shared = members > 1,
        readOnly = (r.str("kind") ?: "local") in setOf("subscription", "holidays"),
        syncedAt = r.str("synced_at"), syncError = r.str("sync_error"), refreshMin = (r.v("refresh_min") as? JsonPrimitive)?.intOrNull,
    )
}

/** An override has only the fields it changed (D-101): the rest comes from its master. */
private val SERIES_ONLY = setOf("uid", "series_id", "recurrence_id", "split_from", "rrule", "rdates", "exdates")

fun toEvent(r: Rec, master: Rec? = null): EventT {
    val m = if (master == null) r else r.copy(fields = master.fields.filterKeys { it !in SERIES_ONLY } + r.fields)
    val status = m.str("status")
    return EventT(
        id = r.id, calendarId = r.listId, uid = m.str("uid") ?: "", seriesId = m.str("series_id"), recurrenceId = m.str("recurrence_id"),
        splitFrom = m.str("split_from"), title = m.str("title") ?: "", location = m.str("location"), notes = m.str("notes") ?: "",
        url = m.str("url"), conferenceUrl = m.str("conference_url"),
        start = m.str("start") ?: "", startTz = m.str("start_tz"), end = m.str("end") ?: "", endTz = m.str("end_tz"),
        rrule = m.str("rrule"), rdates = m.strs("rdates"), exdates = m.strs("exdates"),
        status = if (status == "tentative" || status == "cancelled") status else "confirmed",
        transparency = if (m.str("transparency") == "free") "free" else "busy", color = m.str("color"), private = m.bool("private"),
        travelMin = (m.v("travel_min") as? JsonPrimitive)?.intOrNull, busy = r.busy || master?.busy == true,
        attendeesEdit = (master ?: r).bool("attendees_can_edit"),
    )
}

/** My invitations by event id: the attendee rows with my user id. */
fun invitesOf(recs: List<Rec>, userId: String): Map<String, Invite> = recs.asSequence()
    .filter { it.entity == Entities.EVENT_ATTENDEE && !it.isDeleted && it.str("user_id") == userId && it.str("event_id") != null }
    .associate { r -> r.str("event_id")!! to Invite(r.id, r.str("event_id")!!, r.listId, Response.of(r.str("response")), r.str("display_calendar_id")) }

/**
 * Where each invited event shows: in the calendar the attendee chose, else [fallback]. [all] also keeps the declined
 * ones, which stay out of the views but still open in the detail.
 */
fun invitedAt(invites: Map<String, Invite>, cals: Map<String, CalendarT>, fallback: CalendarT?, all: Boolean): Map<String, InvitedAt> =
    invites.values.mapNotNull { i ->
        if (!all && i.response == Response.DECLINED) return@mapNotNull null
        val cal = i.displayCalendarId?.let(cals::get) ?: fallback ?: return@mapNotNull null
        i.eventId to InvitedAt(cal, i)
    }.toMap()

fun toAlarm(r: Rec) = EventAlarm(
    r.id, r.listId, r.str("event_id") ?: "", (r.v("offset_min") as? JsonPrimitive)?.intOrNull, r.str("at"), r.bool("urgent"),
)

// ---- wall-clock arithmetic on wire values ("YYYY-MM-DD" or "YYYY-MM-DDTHH:MM[:SS]"), zone-free ----

fun isAllDay(w: String) = w.length == 10
fun parseWall(w: String): LocalDateTime = if (isAllDay(w)) LocalDate.parse(w).atStartOfDay() else LocalDateTime.parse(w.take(19))
private val MINUTE = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")
fun formatWall(t: LocalDateTime, dateOnly: Boolean): String = if (dateOnly) t.toLocalDate().toString() else t.format(MINUTE)

/** Minutes between two wall times (b - a). */
fun wallDiff(a: String, b: String): Long = ChronoUnit.MINUTES.between(parseWall(a), parseWall(b))
fun shiftWall(w: String, minutes: Long): String = formatWall(parseWall(w).plusMinutes(minutes), isAllDay(w))
fun addDays(d: String, n: Long): String = LocalDate.parse(d.take(10)).plusDays(n).toString()
fun daysBetween(a: String, b: String): Long = ChronoUnit.DAYS.between(LocalDate.parse(a.take(10)), LocalDate.parse(b.take(10)))

/** Local date of an instant in a zone. */
fun localDate(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate().toString()
/** Wall time of an instant in a zone (null: the device's, for floating times). */
fun wallIn(ms: Long, tz: String?, device: ZoneId = ZoneId.systemDefault()): String =
    Instant.ofEpochMilli(ms).atZone(tz?.let(ZoneId::of) ?: device).toLocalDateTime().format(MINUTE)
/** Instant of a wall time in a zone: the earlier one in a DST overlap, after the gap in a DST gap (as cal-core). */
fun zonedMs(wall: String, zone: ZoneId): Long = parseWall(wall).atZone(zone).toInstant().toEpochMilli()
/** Instant of a wall time: in its zone, or in the device's for floating times and dates. */
fun instantOf(wall: String, tz: String?, device: ZoneId = ZoneId.systemDefault()): Long = zonedMs(wall, tz?.let(ZoneId::of) ?: device)

/** ISO weekday 1 (Monday) to 7. */
fun weekday(d: String): Int = LocalDate.parse(d.take(10)).dayOfWeek.value
fun weekStart(d: String, first: Int): String = addDays(d, -((weekday(d) - first + 7) % 7).toLong())

// ---- occurrences ----

private data class Cached(val sig: String, val occ: List<uniffi.cal_core.OccurrenceOut>)
private val cache = object : LinkedHashMap<String, Cached>(256, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Cached>?) = size > 5000
}
private fun sigOf(vararg rs: Rec): String = rs.joinToString("|") { r -> "${r.id}:${r.fields.values.joinToString(",") { it.hlc }}:${r.deleted}:${r.restored}" }
private fun utc(ms: Long) = Instant.ofEpochMilli(ms).atOffset(ZoneOffset.UTC).truncatedTo(ChronoUnit.SECONDS).toInstant().toString()

/**
 * Every visible occurrence between two instants. Masters expand in cal-core with their live overrides; an override
 * whose master is gone shows on its own. Cancelled occurrences and calendars hidden by the member are left out.
 */
fun occurrences(
    events: List<Rec>, cals: Map<String, CalendarT>, fromMs: Long, toMs: Long, device: ZoneId = ZoneId.systemDefault(),
    invited: Map<String, InvitedAt> = emptyMap(),
): List<Occ> {
    fun inv(r: Rec) = invited[r.str("series_id") ?: r.id]
    val live = events.filter { it.entity == Entities.EVENT && !it.isDeleted && (it.listId in cals || inv(it) != null) }
    val byId = events.filter { it.entity == Entities.EVENT }.associateBy { it.id }
    val overrides = live.filter { it.str("series_id") != null }.groupBy { it.str("series_id")!! }
    val from = utc(fromMs); val to = utc(toMs); val tz = device.id
    val out = mutableListOf<Occ>()
    for (r in live) {
        val sid = r.str("series_id")
        if (sid != null && byId[sid] != null) continue // expanded with its master, or in the trash with it
        val at = inv(r)
        val cal = cals[r.listId] ?: at!!.cal
        if (cal.hidden) continue
        val ovs = if (sid != null) emptyList() else overrides[r.id].orEmpty()
        val key = "${r.id}@$from@$to@$tz"; val sig = sigOf(r, *ovs.toTypedArray())
        val masterEv = toEvent(r)
        val occ = synchronized(cache) { cache[key]?.takeIf { it.sig == sig }?.occ } ?: run {
            val m = masterEv
            val got = try {
                expand(ExpandIn(
                    series = SeriesIn(m.start, m.startTz, m.end, m.endTz, if (sid != null) null else m.rrule, if (sid != null) emptyList() else m.rdates, if (sid != null) emptyList() else m.exdates),
                    overrides = ovs.map { o ->
                        OverrideIn(o.id, o.str("recurrence_id") ?: "", o.str("start") ?: m.start, if (o.fields.containsKey("start_tz")) o.str("start_tz") else m.startTz,
                            o.str("end") ?: m.end, if (o.fields.containsKey("end_tz")) o.str("end_tz") else m.endTz)
                    },
                    from = from, to = to, viewerTz = tz, limit = 2000u,
                )).occurrences
            } catch (_: Exception) { emptyList() } // a record cal-core cannot read stays out of the view instead of breaking it
            synchronized(cache) { cache[key] = Cached(sig, got) }
            got
        }
        val recurring = sid == null && (masterEv.rrule != null || masterEv.rdates.isNotEmpty())
        for (o in occ) {
            val ev = o.overrideId?.let { id -> ovs.find { it.id == id } }?.let { toEvent(it, r) } ?: masterEv
            if (ev.status == "cancelled") continue
            out += Occ(
                key = "${r.id}/${o.recurrenceId}", ev = ev, master = masterEv, recurrenceId = if (recurring) o.recurrenceId else null, recurring = recurring,
                start = o.start, startTz = o.startTz, end = o.end, endTz = o.endTz, allDay = isAllDay(o.start),
                startMs = Instant.parse(o.startUtc).toEpochMilli(), endMs = Instant.parse(o.endUtc).toEpochMilli(), cal = cal, invite = at?.invite,
            )
        }
    }
    return out.sortedWith(compareBy<Occ> { it.startMs }.thenByDescending { it.endMs }.thenBy { it.key })
}

/** Local dates an occurrence covers (all-day: start to the exclusive end; timed: every day it touches). */
fun daysOf(o: Occ, device: ZoneId = ZoneId.systemDefault()): Pair<String, String> {
    if (o.allDay) { val last = addDays(o.end, -1); return o.start to (if (last < o.start) o.start else last) }
    return localDate(o.startMs, device) to localDate(maxOf(o.startMs, o.endMs - 1), device)
}

/** Side-by-side columns for overlapping timed events of one day: each gets its column and the cluster's width. */
data class Placed<T>(val item: T, val col: Int, var cols: Int)
fun <T> layoutDay(items: List<T>, startOf: (T) -> Long, endOf: (T) -> Long): List<Placed<T>> {
    val sorted = items.sortedWith(compareBy<T> { startOf(it) }.thenByDescending { endOf(it) })
    val out = mutableListOf<Placed<T>>()
    var cluster = mutableListOf<Placed<T>>(); var ends = mutableListOf<Long>(); var clusterEnd = Long.MIN_VALUE
    fun flush() { for (c in cluster) c.cols = ends.size; out += cluster; cluster = mutableListOf(); ends = mutableListOf() }
    for (item in sorted) {
        val end = maxOf(endOf(item), startOf(item) + 15 * 60_000) // a zero-length event still takes room
        if (startOf(item) >= clusterEnd) { flush(); clusterEnd = Long.MIN_VALUE }
        var col = ends.indexOfFirst { it <= startOf(item) }
        if (col < 0) { col = ends.size; ends += end } else ends[col] = end
        cluster += Placed(item, col, 0)
        clusterEnd = maxOf(clusterEnd, end)
    }
    flush()
    return out
}

// ---- repeat rules: the presets the editor offers; anything else shows as its cal-core description ----

enum class Preset { NONE, DAILY, WEEKDAYS, WEEKLY, BIWEEKLY, MONTHLY, YEARLY, CUSTOM }
private val BYDAY = listOf("MO", "TU", "WE", "TH", "FR", "SA", "SU")
private fun parts(rrule: String) = rrule.split(";").filter { it.contains("=") }.associate { it.substringBefore("=") to it.substringAfter("=") }

fun rulePreset(rrule: String?): Preset {
    if (rrule.isNullOrEmpty()) return Preset.NONE
    val p = parts(rrule)
    if (p.keys.any { it !in setOf("FREQ", "INTERVAL", "BYDAY", "UNTIL", "COUNT", "WKST", "BYMONTHDAY", "BYMONTH") }) return Preset.CUSTOM
    val iv = p["INTERVAL"] ?: "1"; val by = p["BYDAY"]
    return when {
        p["FREQ"] == "DAILY" && iv == "1" && by == null -> Preset.DAILY
        p["FREQ"] == "WEEKLY" && iv == "1" && by == "MO,TU,WE,TH,FR" -> Preset.WEEKDAYS
        p["FREQ"] == "WEEKLY" && (by == null || !by.contains(",")) -> when (iv) { "1" -> Preset.WEEKLY; "2" -> Preset.BIWEEKLY; else -> Preset.CUSTOM }
        p["FREQ"] == "MONTHLY" && iv == "1" && by == null -> Preset.MONTHLY
        p["FREQ"] == "YEARLY" && iv == "1" && by == null -> Preset.YEARLY
        else -> Preset.CUSTOM
    }
}

/** The rule for a preset, keeping the end (UNTIL or COUNT) of the old rule. */
fun presetRule(p: Preset, start: String, old: String?): String? {
    if (p == Preset.CUSTOM) return old
    val end = (old ?: "").split(";").filter { it.startsWith("UNTIL=") || it.startsWith("COUNT=") }
    val day = BYDAY[weekday(start) - 1]
    val base = when (p) {
        Preset.DAILY -> "FREQ=DAILY"; Preset.WEEKDAYS -> "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"; Preset.WEEKLY -> "FREQ=WEEKLY;BYDAY=$day"
        Preset.BIWEEKLY -> "FREQ=WEEKLY;INTERVAL=2;BYDAY=$day"; Preset.MONTHLY -> "FREQ=MONTHLY"; Preset.YEARLY -> "FREQ=YEARLY"
        else -> return null
    }
    return (listOf(base) + end).joinToString(";")
}

sealed interface RuleEnd { data object Never : RuleEnd; data class Until(val date: String) : RuleEnd; data class Count(val n: Int) : RuleEnd }

fun ruleEnd(rrule: String?): RuleEnd {
    val u = Regex("UNTIL=(\\d{4})(\\d{2})(\\d{2})").find(rrule ?: ""); val c = Regex("COUNT=(\\d+)").find(rrule ?: "")
    return when {
        u != null -> RuleEnd.Until("${u.groupValues[1]}-${u.groupValues[2]}-${u.groupValues[3]}")
        c != null -> RuleEnd.Count(c.groupValues[1].toInt())
        else -> RuleEnd.Never
    }
}

/**
 * The rule with a new end. UNTIL follows RFC 5545: a date for all-day series, UTC for zoned ones (the end of that day
 * in the series' zone), local time for floating ones.
 */
fun withEnd(rrule: String, end: RuleEnd, start: String, startTz: String?): String {
    val ps = rrule.split(";").filter { !it.startsWith("UNTIL=") && !it.startsWith("COUNT=") }.toMutableList()
    when (end) {
        is RuleEnd.Count -> ps += "COUNT=${maxOf(1, end.n)}"
        is RuleEnd.Until -> ps += "UNTIL=${untilValue("${end.date}T23:59:59", start, startTz)}"
        RuleEnd.Never -> {}
    }
    return ps.joinToString(";")
}

/** UNTIL for the last moment that may still start an occurrence, given as a wall time in the series' zone. */
fun untilValue(wall: String, start: String, startTz: String?): String {
    fun compact(w: String) = w.replace("-", "").replace(":", "")
    if (isAllDay(start)) return compact(wall.take(10))
    val w = if (wall.length == 16) "$wall:00" else wall
    if (startTz == null) return compact(w)
    val utc = Instant.ofEpochMilli(zonedMs(w, ZoneId.of(startTz))).atOffset(ZoneOffset.UTC).toLocalDateTime()
    return compact(utc.format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss"))) + "Z"
}

/** The record fields of a new event, with the times in the device's zone (or as dates when all-day). */
fun newEventFields(title: String, start: String, end: String, allDay: Boolean, tz: String = ZoneId.systemDefault().id): Map<String, Any?> {
    val zone = if (allDay) null else tz
    return mapOf(
        "uid" to "${java.util.UUID.randomUUID()}@remio", "title" to title, "notes" to "", "start" to start, "start_tz" to zone, "end" to end, "end_tz" to zone,
        "rdates" to emptyList<String>(), "exdates" to emptyList<String>(), "status" to "confirmed", "transparency" to if (allDay) "free" else "busy", "private" to false,
    )
}

/** The occurrence a selection points at: the event (master) id and, in a series, the recurrence id. */
fun findOcc(
    events: List<Rec>, cals: Map<String, CalendarT>, id: String, rid: String?, device: ZoneId = ZoneId.systemDefault(),
    invited: Map<String, InvitedAt> = emptyMap(),
): Occ? {
    val m = events.find { it.entity == Entities.EVENT && it.id == id }?.takeIf { !it.isDeleted } ?: return null
    val ov = rid?.let { r -> events.find { !it.isDeleted && it.str("series_id") == id && it.str("recurrence_id")?.let { x -> wallDiff(x, r) == 0L } == true } }
    val at = ov?.str("start") ?: rid ?: m.str("start") ?: return null
    val c = instantOf(at, null, device); val day = 86_400_000L
    val len = maxOf(0L, wallDiff(m.str("start") ?: at, m.str("end") ?: at) * 60_000)
    val visible = cals.mapValues { it.value.copy(hidden = false) }
    val shown = invited.mapValues { (_, x) -> x.copy(cal = x.cal.copy(hidden = false)) }
    val found = occurrences(listOfNotNull(m, ov), visible, c - 3 * day, c + 3 * day + len, device, shown)
    return found.find { o -> if (rid != null) o.recurrenceId != null && wallDiff(o.recurrenceId, rid) == 0L else true }
}
