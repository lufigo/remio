package cz.remio.core.calendar

import cz.remio.core.sync.Entities
import cz.remio.core.sync.Rec
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import uniffi.cal_core.ExpandIn
import uniffi.cal_core.SeriesIn
import uniffi.cal_core.expand

/**
 * Edits of recurring events (D-101, D-103), as `web/src/lib/series.ts`: "this one" makes an override with only the
 * changed fields, "this and following" splits the series on the client, "all" changes the master and moves the
 * overrides by the same delta. Every function returns plain changes, applied in one batch and in order.
 */
data class CalChange(val entity: String, val id: String, val calendarId: String, val fields: Map<String, JsonElement>, val deleted: Boolean = false)
enum class Scope { THIS, FOLLOWING, ALL }
typealias Patch = Map<String, JsonElement>

/** A Kotlin value as a field value: strings, numbers, booleans, string lists and null. */
fun json(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is JsonElement -> v
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is List<*> -> JsonArray(v.map(::json))
    else -> error("unsupported field value ${v::class}")
}
fun patchOf(vararg p: Pair<String, Any?>): Patch = p.associate { (k, v) -> k to json(v) }
fun Map<String, Any?>.toPatch(): Patch = mapValues { json(it.value) }

private fun Patch.s(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun same(a: String, b: String) = wallDiff(a, b) == 0L
private fun after(a: String, b: String) = wallDiff(b, a) >= 0 // a at or after b
private val TIME = setOf("start", "start_tz", "end", "end_tz")

/** Live overrides of a master. */
fun overridesOf(recs: List<Rec>, masterId: String) = recs.filter { it.entity == Entities.EVENT && !it.isDeleted && it.str("series_id") == masterId }

private fun fieldsOf(r: Rec): MutableMap<String, JsonElement> = r.fields.mapValues { it.value.v }.toMutableMap()

fun editOccurrence(recs: List<Rec>, o: Occ, scope: Scope, patch: Patch, newId: () -> String): List<CalChange> {
    val m = o.master; val cal = m.calendarId
    if (!o.recurring) return listOf(CalChange(Entities.EVENT, o.ev.id, cal, patch))
    if (scope == Scope.THIS) {
        if (o.ev.id != m.id) return listOf(CalChange(Entities.EVENT, o.ev.id, cal, patch)) // already an override
        val f = patchOf("uid" to m.uid, "series_id" to m.id, "recurrence_id" to o.recurrenceId, "start" to o.start, "start_tz" to o.startTz, "end" to o.end, "end_tz" to o.endTz) + patch
        return listOf(CalChange(Entities.EVENT, newId(), cal, f))
    }
    if (scope == Scope.FOLLOWING && !same(o.recurrenceId!!, m.start)) return split(recs, o, patch, newId)
    return editAll(recs, o, patch, newId)
}

/** Moves the master by the change of this occurrence, and every override with it, so they still line up (D-101). */
private fun editAll(recs: List<Rec>, o: Occ, patch: Patch, newId: () -> String): List<CalChange> {
    val m = o.master; val cal = m.calendarId
    val dStart = patch.s("start")?.let { wallDiff(o.start, it) } ?: 0L
    val dEnd = patch.s("end")?.let { wallDiff(o.end, it) } ?: 0L
    val allDayNow = patch.s("start")?.let { isAllDay(it) != isAllDay(m.start) } == true
    val fields = patch.filterKeys { it !in TIME }.toMutableMap()
    if (allDayNow) {
        fields["start"] = patch["start"]!!; fields["end"] = patch["end"]!!
        fields["start_tz"] = patch["start_tz"] ?: JsonNull; fields["end_tz"] = patch["end_tz"] ?: JsonNull
    } else if (dStart != 0L || dEnd != 0L) {
        fields["start"] = json(shiftWall(m.start, dStart)); fields["end"] = json(shiftWall(m.end, dEnd))
        if (dStart != 0L) { fields["exdates"] = json(m.exdates.map { shiftWall(it, dStart) }); fields["rdates"] = json(m.rdates.map { shiftWall(it, dStart) }) }
    }
    val out = mutableListOf(CalChange(Entities.EVENT, m.id, cal, fields))
    if (dStart == 0L && !allDayNow) return out
    // recurrence_id is immutable: an override of a moved series is replaced by one at the new place
    for (ov in overridesOf(recs, m.id)) {
        out += CalChange(Entities.EVENT, ov.id, cal, emptyMap(), deleted = true)
        if (allDayNow) continue // the old times no longer fit an all-day series
        val f = fieldsOf(ov)
        f["recurrence_id"] = json(shiftWall(ov.str("recurrence_id")!!, dStart))
        f.s("start")?.let { f["start"] = json(shiftWall(it, dStart)) }
        f.s("end")?.let { f["end"] = json(shiftWall(it, dEnd)) }
        out += CalChange(Entities.EVENT, newId(), cal, f)
    }
    return out
}

/** "This and following": the old series ends before this occurrence, a new one (new UID, split_from) carries on. */
private fun split(recs: List<Rec>, o: Occ, patch: Patch, newId: () -> String): List<CalChange> {
    val m = o.master; val cal = m.calendarId; val rid = o.recurrenceId!!
    val dStart = patch.s("start")?.let { wallDiff(o.start, it) } ?: 0L
    val dEnd = patch.s("end")?.let { wallDiff(o.end, it) } ?: 0L
    val (oldRule, newRule) = splitRule(m, rid)
    val nid = newId()
    fun keep(xs: List<String>) = xs.filter { !after(it, rid) }
    fun move(xs: List<String>) = xs.filter { after(it, rid) }.map { shiftWall(it, dStart) }
    val masterFields = recs.find { it.entity == Entities.EVENT && it.id == m.id }?.let(::fieldsOf) ?: mutableMapOf()
    masterFields.remove("raw_ical") // write-only, never pulled anyway
    val rest = patch.filterKeys { it !in TIME }
    val len = wallDiff(m.start, m.end)
    val ridWall = rid.take(if (isAllDay(rid)) 10 else 16)
    val uid = "${java.util.UUID.randomUUID()}@remio"
    val out = mutableListOf(
        CalChange(Entities.EVENT, m.id, cal, patchOf("rrule" to oldRule, "exdates" to keep(m.exdates), "rdates" to keep(m.rdates))),
        CalChange(Entities.EVENT, nid, cal, masterFields + rest + patchOf(
            "uid" to uid, "split_from" to m.id, "rrule" to newRule,
            "start" to shiftWall(ridWall, dStart), "end" to shiftWall(shiftWall(ridWall, len), dEnd),
            "exdates" to move(m.exdates), "rdates" to move(m.rdates),
        )),
    )
    for (ov in overridesOf(recs, m.id)) {
        val r = ov.str("recurrence_id")!!
        if (!after(r, rid)) continue
        out += CalChange(Entities.EVENT, ov.id, cal, emptyMap(), deleted = true)
        val f = fieldsOf(ov)
        f["series_id"] = json(nid); f["uid"] = json(uid); f["recurrence_id"] = json(shiftWall(r, dStart))
        if (same(r, rid)) f.putAll(rest) // the occurrence being edited
        f.s("start")?.let { f["start"] = json(shiftWall(it, dStart)) }
        f.s("end")?.let { f["end"] = json(shiftWall(it, dEnd)) }
        out += CalChange(Entities.EVENT, newId(), cal, f)
    }
    return out
}

/** UNTIL just before `rid` for the old series; COUNT is shared between the two by the occurrences already past. */
fun splitRule(m: EventT, rid: String): Pair<String?, String?> {
    val rule = m.rrule ?: return null to null
    val base = rule.split(";").filter { !it.startsWith("UNTIL=") && !it.startsWith("COUNT=") }
    val count = Regex("COUNT=(\\d+)").find(rule)?.groupValues?.get(1)?.toInt()
    val until = Regex("UNTIL=[^;]+").find(rule)?.value
    if (count != null) {
        val before = expand(ExpandIn(
            SeriesIn(m.start, m.startTz, m.end, m.endTz, rule, emptyList(), emptyList()), emptyList(),
            "1900-01-01T00:00:00Z", "2200-01-01T00:00:00Z", m.startTz ?: "UTC", count.toUInt(),
        )).occurrences.count { !after(it.recurrenceId, rid) }
        return (base + "COUNT=${maxOf(1, before)}").joinToString(";") to (base + "COUNT=${maxOf(1, count - before)}").joinToString(";")
    }
    val prev = if (isAllDay(rid)) shiftWall(rid, -1440) else shiftWall(rid.take(16), -1)
    return (base + "UNTIL=${untilValue(if (isAllDay(prev)) prev else "$prev:59", m.start, m.startTz)}").joinToString(";") to
        (if (until != null) base + until else base).joinToString(";")
}

/** Deletes go to the trash (D-042); a single occurrence becomes an EXDATE of its series. */
fun deleteOccurrence(recs: List<Rec>, o: Occ, scope: Scope): List<CalChange> {
    val m = o.master; val cal = m.calendarId
    if (!o.recurring) return listOf(CalChange(Entities.EVENT, o.ev.id, cal, emptyMap(), deleted = true))
    val ovs = overridesOf(recs, m.id)
    if (scope == Scope.THIS) {
        val out = mutableListOf(CalChange(Entities.EVENT, m.id, cal, patchOf("exdates" to m.exdates + o.recurrenceId!!)))
        if (o.ev.id != m.id) out += CalChange(Entities.EVENT, o.ev.id, cal, emptyMap(), deleted = true)
        return out
    }
    if (scope == Scope.FOLLOWING && !same(o.recurrenceId!!, m.start)) {
        val rid = o.recurrenceId
        return listOf(CalChange(Entities.EVENT, m.id, cal, patchOf(
            "rrule" to splitRule(m, rid).first, "exdates" to m.exdates.filter { !after(it, rid) }, "rdates" to m.rdates.filter { !after(it, rid) },
        ))) + ovs.filter { after(it.str("recurrence_id")!!, rid) }.map { CalChange(Entities.EVENT, it.id, cal, emptyMap(), deleted = true) }
    }
    return (listOf(m.id) + ovs.map { it.id }).map { CalChange(Entities.EVENT, it, cal, emptyMap(), deleted = true) }
}

/**
 * Moves an event (with its overrides and the member's alarms) to another calendar: copies there and the old ones to the
 * trash, since a record cannot change its container. Returns the changes and the new id of the master.
 */
fun moveEvent(recs: List<Rec>, masterId: String, calendarId: String, newId: () -> String): Pair<List<CalChange>, String>? {
    val r = recs.find { it.entity == Entities.EVENT && it.id == masterId && !it.isDeleted } ?: return null
    if (r.listId == calendarId) return null
    val ids = listOf(r.id) + overridesOf(recs, r.id).map { it.id }
    val map = ids.associateWith { newId() }
    val out = mutableListOf<CalChange>()
    for (id in ids) {
        val f = fieldsOf(recs.first { it.entity == Entities.EVENT && it.id == id })
        f.s("series_id")?.let { f["series_id"] = json(map[it]) }
        out += CalChange(Entities.EVENT, map.getValue(id), calendarId, f)
    }
    for (a in recs.filter { it.entity == Entities.EVENT_ALARM && !it.isDeleted && it.str("event_id") in map }) {
        out += CalChange(Entities.EVENT_ALARM, newId(), calendarId, fieldsOf(a).also { it["event_id"] = json(map[a.str("event_id")]) })
    }
    for (id in ids.reversed()) out += CalChange(Entities.EVENT, id, r.listId, emptyMap(), deleted = true)
    return out to map.getValue(r.id)
}
