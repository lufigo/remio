package cz.remio.android.ui

/**
 * Window width classes (D-047, D-053): phone and the outer display of a foldable, unfolded foldable held upright, unfolded foldable
 * sideways (list and detail), large tablet (lists, list and detail).
 */
enum class Layout { COMPACT, MEDIUM, EXPANDED, LARGE }

fun layoutFor(widthDp: Int) = when {
    widthDp >= 1100 -> Layout.LARGE
    widthDp >= 840 -> Layout.EXPANDED
    widthDp >= 600 -> Layout.MEDIUM
    else -> Layout.COMPACT
}

private val VIEW_KINDS = setOf("smart", "list", "tag")
private val OVERLAY_KINDS = setOf("trash", "share", "reminders", "search", "settings", "tags", "notes", "account", "calendar", "event", "eventedit", "eventnew", "caltask", "calshare")
/** The calendar module's own destinations above "calendar:" (D-089): events, a task of the layer, a calendar's sharing and settings. */
private val EVENT_KINDS = setOf("event", "eventedit", "eventnew", "caltask", "calshare")
fun kindOf(dest: String) = dest.substringBefore(":")

/**
 * Back stack of destinations ("home", "smart:today", "list:<id>", "task:<id>", "share:<id>"...) kept as a string so it survives rotation.
 * On a phone every destination is a screen on top of the last. On wider windows the list and tag views and the open task are panes next to each
 * other, so opening a view replaces the previous one and opening a task replaces the previous task; trash, sharing and reminders still cover everything.
 */
object Nav {
    fun open(stack: String, dest: String, layout: Layout): String {
        if (layout == Layout.COMPACT) return "$stack|$dest"
        val parts = stack.split("|")
        return when (kindOf(dest)) {
            in VIEW_KINDS -> "home|$dest"
            "task" -> (parts.filter { kindOf(it) != "task" && kindOf(it) !in OVERLAY_KINDS } + dest).joinToString("|")
            "calendar" -> "home|$dest"
            // the calendar's pane shows one event at a time; edit stays on top of its detail so back returns to it
            // opened from elsewhere (a task's linked event) the calendar opens under it
            "event", "eventnew", "caltask", "calshare" ->
                if (parts.none { kindOf(it) == "calendar" }) "home|calendar:|$dest" else (parts.filter { kindOf(it) !in EVENT_KINDS } + dest).joinToString("|")
            else -> "$stack|$dest"
        }
    }

    /** On wide layouts: what the calendar shows when it is open ("calendar:" or an event destination), else null. */
    fun calTop(stack: String): String? {
        val parts = stack.split("|")
        val i = parts.indexOfLast { kindOf(it) == "calendar" }
        return if (i >= 0 && parts.drop(i + 1).all { kindOf(it) in EVENT_KINDS }) parts.last() else null
    }

    fun back(stack: String): String = stack.split("|").dropLast(1).joinToString("|").ifEmpty { "home" }

    /** What the panes show: the overlay on top, the current view and the open task. */
    data class Panes(val overlay: String?, val view: String, val task: String?)

    fun panes(stack: String): Panes {
        val parts = stack.split("|")
        val overlay = parts.last().takeIf { kindOf(it) in OVERLAY_KINDS }
        val view = parts.lastOrNull { kindOf(it) in VIEW_KINDS } ?: "smart:today"
        val task = parts.lastOrNull { kindOf(it) == "task" }?.substringAfter(":")
        return Panes(overlay, view, if (overlay == null) task else null)
    }
}

/** Top-level destinations of the bottom bar and the rail. */
val TOP = listOf("home", "smart:today", "search", "settings")
fun topIndex(dest: String): Int = when { dest == "home" -> 0; dest == "smart:today" -> 1; dest == "search" -> 2; dest == "settings" -> 3; else -> -1 }
