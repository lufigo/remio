package cz.remio.core.calendar

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import uniffi.cal_core.CalCoreException
import uniffi.cal_core.ExpandIn
import uniffi.cal_core.IcsEvent
import uniffi.cal_core.OverrideIn
import uniffi.cal_core.SeriesIn
import uniffi.cal_core.WriteIn
import uniffi.cal_core.bounds
import uniffi.cal_core.describe
import uniffi.cal_core.expand
import uniffi.cal_core.icsParse
import uniffi.cal_core.icsWrite
import uniffi.cal_core.isKnownZone
import uniffi.cal_core.validate

/** The calendar core through its UniFFI bindings (D-098), with the vectors the web, server and Apple share. */
class CalCoreTest {
    private val vectors: JsonObject = Json.parseToJsonElement(
        File(System.getProperty("calcore.vectors"), "recurrence.json").readText()
    ).jsonObject

    private fun JsonObject.str(k: String) = this[k]!!.jsonPrimitive.content
    private fun JsonObject.opt(k: String) = this[k]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content
    private fun JsonObject.list(k: String) = (this[k] as? JsonArray)?.map { it.jsonPrimitive.content } ?: emptyList()

    private fun series(o: JsonObject) = SeriesIn(
        start = o.str("start"), startTz = o.opt("start_tz"), end = o.str("end"), endTz = o.opt("end_tz"),
        rrule = o.opt("rrule"), rdates = o.list("rdates"), exdates = o.list("exdates"),
    )

    private fun expandIn(o: JsonObject) = ExpandIn(
        series = series(o["series"]!!.jsonObject),
        overrides = (o["overrides"] as? JsonArray)?.map {
            val v = it.jsonObject
            OverrideIn(v.str("id"), v.str("recurrence_id"), v.str("start"), v.opt("start_tz"), v.str("end"), v.opt("end_tz"))
        } ?: emptyList(),
        from = o.str("from"), to = o.str("to"), viewerTz = o.str("viewer_tz"),
        limit = o["limit"]?.jsonPrimitive?.content?.toUInt() ?: 1000u,
    )

    private fun cases(name: String): List<JsonObject> = vectors[name]!!.jsonArray.map(JsonElement::jsonObject)

    @Test fun expandVectors() {
        for (c in cases("expand")) {
            val name = c.str("name")
            val got = expand(expandIn(c["input"]!!.jsonObject))
            val want = c["output"]!!.jsonObject
            assertEquals(name, want["truncated"]!!.jsonPrimitive.boolean, got.truncated)
            val occ = want["occurrences"]!!.jsonArray.map { it.jsonObject }
            assertEquals(name, occ.size, got.occurrences.size)
            occ.zip(got.occurrences).forEach { (w, g) ->
                assertEquals(name, w.str("recurrence_id"), g.recurrenceId)
                assertEquals(name, w.str("start"), g.start)
                assertEquals(name, w.opt("start_tz"), g.startTz)
                assertEquals(name, w.str("end"), g.end)
                assertEquals(name, w.opt("end_tz"), g.endTz)
                assertEquals(name, w.str("start_utc"), g.startUtc)
                assertEquals(name, w.str("end_utc"), g.endUtc)
                assertEquals(name, w.opt("override_id"), g.overrideId)
            }
        }
    }

    @Test fun expandErrorVectors() {
        val kinds = mapOf(
            "invalid_time" to CalCoreException.InvalidTime::class, "unknown_zone" to CalCoreException.UnknownZone::class,
            "invalid_rule" to CalCoreException.InvalidRule::class, "invalid_event" to CalCoreException.InvalidEvent::class,
            "invalid_input" to CalCoreException.InvalidInput::class,
        )
        for (c in cases("expand_errors")) {
            try {
                expand(expandIn(c["input"]!!.jsonObject))
                fail("${c.str("name")}: expected an error")
            } catch (e: CalCoreException) {
                assertEquals(c.str("name"), kinds[c.str("error")], e::class)
            }
        }
    }

    @Test fun boundsVectors() {
        for (c in cases("bounds")) {
            val got = bounds(series(c["input"]!!.jsonObject))
            val want = c["output"]!!.jsonObject
            assertEquals(c.str("name"), want.str("start_utc"), got.startUtc)
            assertEquals(c.str("name"), want.opt("end_utc"), got.endUtc)
        }
    }

    @Test fun describesValidatesAndKnowsZones() {
        assertEquals("Každý týden v pondělí a středu", describe("FREQ=WEEKLY;BYDAY=MO,WE", "2027-01-04T09:00:00", "Europe/Prague", "cs"))
        validate(SeriesIn(start = "2027-01-04T09:00:00", startTz = "Europe/Prague", end = "2027-01-04T10:00:00", endTz = "Europe/Prague", rrule = "FREQ=DAILY"))
        try {
            validate(SeriesIn(start = "2027-01-04T09:00:00", startTz = "Europe/Prague", end = "2027-01-04T10:00:00", endTz = "Europe/Prague", rrule = "FREQ=FORTNIGHTLY"))
            fail("expected an invalid rule")
        } catch (_: CalCoreException.InvalidRule) {
        }
        assertTrue(isKnownZone("America/New_York"))
        assertFalse(isKnownZone("Mars/Base"))
    }

    @Test fun icsRoundTrip() {
        val event = IcsEvent(
            uid = "a@remio", recurrenceId = null, title = "Porada týmu", location = "Zasedačka", notes = "Řádek 1\nŘádek 2",
            url = null, conferenceUrl = null, start = "2027-01-04T09:00:00", startTz = "Europe/Prague",
            end = "2027-01-04T10:00:00", endTz = "Europe/Prague", rrule = "FREQ=WEEKLY", rdates = emptyList(),
            exdates = listOf("2027-01-11T09:00:00"), status = "confirmed", transparency = "busy", color = null,
            `private` = false, sequence = 0, lastModified = null, alarms = emptyList(), raw = null,
        )
        val ics = icsWrite(WriteIn(name = "Práce", now = "2027-01-01T00:00:00Z", events = listOf(event)))
        val back = icsParse(ics)
        assertEquals("Práce", back.name)
        assertEquals(1, back.events.size)
        val e = back.events[0]
        assertEquals(event.title, e.title)
        assertEquals(event.notes, e.notes)
        assertEquals(event.start, e.start)
        assertEquals(event.startTz, e.startTz)
        assertEquals(event.exdates, e.exdates)
        assertEquals(event.rrule, e.rrule)
    }
}
