package cz.remio.android

import cz.remio.android.ui.Layout
import cz.remio.android.ui.Nav
import cz.remio.android.ui.layoutFor
import org.junit.Assert.assertEquals
import org.junit.Test

class NavTest {
    @Test fun widthClasses() {
        assertEquals(Layout.COMPACT, layoutFor(411))
        assertEquals(Layout.MEDIUM, layoutFor(600))
        assertEquals(Layout.MEDIUM, layoutFor(839))
        assertEquals(Layout.EXPANDED, layoutFor(840))
        assertEquals(Layout.EXPANDED, layoutFor(930)) // unfolded Z Fold sideways has no room for three panes (D-053)
        assertEquals(Layout.LARGE, layoutFor(1100))
    }

    @Test fun phoneStacksEveryDestination() {
        assertEquals("home|list:a|task:t", Nav.open(Nav.open("home", "list:a", Layout.COMPACT), "task:t", Layout.COMPACT))
        assertEquals("home|list:a", Nav.back("home|list:a|task:t"))
        assertEquals("home", Nav.back("home"))
    }

    @Test fun wideWindowReplacesViewAndTaskInsteadOfStacking() {
        var s = Nav.open("home", "smart:today", Layout.EXPANDED)
        s = Nav.open(s, "task:t1", Layout.EXPANDED)
        s = Nav.open(s, "task:t2", Layout.EXPANDED)
        assertEquals("home|smart:today|task:t2", s)
        s = Nav.open(s, "list:a", Layout.EXPANDED) // another view clears the task
        assertEquals("home|list:a", s)
        val p = Nav.panes(Nav.open(s, "task:t3", Layout.EXPANDED))
        assertEquals("list:a", p.view); assertEquals("t3", p.task)
    }

    @Test fun overlayCoversThePanesAndHidesTheTask() {
        val s = Nav.open("home|list:a|task:t1", "share:a", Layout.EXPANDED)
        val p = Nav.panes(s)
        assertEquals("share:a", p.overlay); assertEquals(null, p.task); assertEquals("list:a", p.view)
        assertEquals("t1", Nav.panes(Nav.back(s)).task)
    }

    @Test fun searchAndSettingsAreTopLevelAndCoverThePanesOnWideWindows() {
        assertEquals(0, cz.remio.android.ui.topIndex("home"))
        assertEquals(1, cz.remio.android.ui.topIndex("smart:today"))
        assertEquals(2, cz.remio.android.ui.topIndex("search"))
        assertEquals(3, cz.remio.android.ui.topIndex("settings"))
        assertEquals(-1, cz.remio.android.ui.topIndex("list:a"))
        val p = Nav.panes("home|settings")
        assertEquals("settings", p.overlay); assertEquals("smart:today", p.view)
    }

    @Test fun calendarPaneHoldsOneThingAtATimeAndOpensUnderALinkedEvent() {
        val wide = Layout.EXPANDED
        var s = Nav.open("home", "calendar:", wide)
        s = Nav.open(s, "event:e1@", wide)
        s = Nav.open(s, "caltask:t1", wide)
        assertEquals("home|calendar:|caltask:t1", s)
        assertEquals("caltask:t1", Nav.calTop(s))
        s = Nav.open(s, "calshare:c1", wide)
        assertEquals("calshare:c1", Nav.calTop(s))
        // a task's linked event, opened from the tasks module, brings the calendar along
        assertEquals("home|calendar:|event:e2@", Nav.open("home|list:a|task:t1", "event:e2@", wide))
        assertEquals("home|list:a|task:t1|caltask:t1", Nav.open("home|list:a|task:t1", "caltask:t1", Layout.COMPACT))
    }
}
