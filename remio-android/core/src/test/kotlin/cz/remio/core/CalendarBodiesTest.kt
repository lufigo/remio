package cz.remio.core

import cz.remio.core.net.CalDavConnect
import cz.remio.core.net.RemioJson
import cz.remio.core.net.SubscribeBody
import org.junit.Assert.assertEquals
import org.junit.Test

/** The server's schemas take a missing name or colour but refuse null (`validation`), so the bodies leave them out. */
class CalendarBodiesTest {
    @Test fun subscribeWithoutANameLeavesItOut() {
        assertEquals("""{"url":"https://a.example/c.ics"}""", RemioJson.encodeToString(SubscribeBody.serializer(), SubscribeBody("https://a.example/c.ics")))
        assertEquals("""{"url":"https://a.example/c.ics","name":"Rozvrh"}""", RemioJson.encodeToString(SubscribeBody.serializer(), SubscribeBody("https://a.example/c.ics", "Rozvrh")))
    }

    @Test fun connectingACalDavCalendarLeavesOutWhatIsMissing() {
        assertEquals("""{"url":"https://d.example/cal/"}""", RemioJson.encodeToString(CalDavConnect.serializer(), CalDavConnect("https://d.example/cal/")))
        assertEquals("""{"url":"https://d.example/cal/","name":"Práce","color":"#ff0000"}""", RemioJson.encodeToString(CalDavConnect.serializer(), CalDavConnect("https://d.example/cal/", "Práce", "#ff0000")))
    }
}
