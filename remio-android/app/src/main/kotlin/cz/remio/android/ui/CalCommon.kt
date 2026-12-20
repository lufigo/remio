package cz.remio.android.ui

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.produceState
import androidx.compose.ui.graphics.Color
import cz.remio.android.CalData
import cz.remio.android.R
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.occurrences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.WeekFields
import java.util.Locale

/** Calendar colours mixed for dark surfaces stay readable; the colour is never the only carrier (D-103). */
fun calColor(hex: String?): Color = parseColor(hex, CalendarColor)

/** Occurrences of a range, expanded off the main thread (cal-core over UniFFI). Stays on the last result while recomputing. */
@Composable
fun rememberOccurrences(d: CalData, from: LocalDate, toExclusive: LocalDate): State<List<Occ>> {
    val zone = ZoneId.systemDefault()
    return produceState(initialValue = emptyList(), d, from, toExclusive) {
        value = withContext(Dispatchers.Default) {
            occurrences(d.events, d.calMap, from.atStartOfDay(zone).toInstant().toEpochMilli(), toExclusive.atStartOfDay(zone).toInstant().toEpochMilli(), zone, d.invited)
        }
    }
}

fun firstDayOfWeek(): Int = WeekFields.of(Locale.getDefault()).firstDayOfWeek.value
fun startOfDayMs(d: LocalDate): Long = d.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
fun localDateOf(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalDate()

private val timeFmt get() = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(Locale.getDefault())
fun hm(ms: Long): String = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalTime().format(timeFmt)
fun hm(minutes: Int): String = java.time.LocalTime.of(minutes / 60 % 24, minutes % 60).format(timeFmt)

private fun cap(s: String) = s.replaceFirstChar { it.titlecase(Locale.getDefault()) }

/** "Dnes · sobota 19. prosince", "Zítra · …", otherwise "Pondělí 21. prosince" (with the year when it is not this one). */
fun dayHeader(ctx: Context, d: LocalDate, today: LocalDate): String {
    val long = d.format(DateTimeFormatter.ofPattern(if (d.year == today.year) "EEEE d. MMMM" else "EEEE d. MMMM yyyy", Locale.getDefault()))
    return when (d) {
        today -> "${ctx.getString(R.string.today)} · $long"
        today.plusDays(1) -> "${ctx.getString(R.string.tomorrow)} · $long"
        else -> cap(long)
    }
}

fun monthTitle(d: LocalDate): String = cap(d.format(DateTimeFormatter.ofPattern("LLLL yyyy", Locale.getDefault())))
fun shortDate(d: LocalDate): String = cap(d.format(DateTimeFormatter.ofPattern("EEE d. M. yyyy", Locale.getDefault())))
fun weekdayShort(d: LocalDate): String = cap(d.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT_STANDALONE, Locale.getDefault()).trimEnd('.'))

/** When an occurrence happens, for the detail: "Středa 16. prosince · 10:30–11:30", all-day ones as dates. */
fun occWhen(ctx: Context, o: Occ): String {
    val today = LocalDate.now()
    if (o.allDay) {
        val s = LocalDate.parse(o.start.take(10)); val e = LocalDate.parse(o.end.take(10)).minusDays(1)
        val a = dayHeader(ctx, s, today)
        return if (!e.isAfter(s)) "$a · ${ctx.getString(R.string.cal_all_day_short)}" else "$a – ${cap(e.format(DateTimeFormatter.ofPattern("EEEE d. MMMM", Locale.getDefault())))}"
    }
    val s = localDateOf(o.startMs); val e = localDateOf(maxOf(o.startMs, o.endMs - 1))
    return if (s == e) "${dayHeader(ctx, s, today)} · ${hm(o.startMs)}–${hm(o.endMs)}"
    else "${dayHeader(ctx, s, today)} ${hm(o.startMs)} – ${cap(e.format(DateTimeFormatter.ofPattern("EEEE d. MMMM", Locale.getDefault())))} ${hm(o.endMs)}"
}

/** Reminder offsets the editor offers (D-092), for timed and all-day events (minutes from the start, all-day ones from midnight). */
val TIMED_ALARMS = listOf(0, -5, -10, -15, -30, -60, -120, -1440, -2880)
val ALL_DAY_ALARMS = listOf(540, -900, -2340, -9540)
val TRAVEL = listOf(5, 15, 30, 60, 90, 120)

fun alarmLabel(ctx: Context, offset: Int?, allDay: Boolean): String {
    val o = offset ?: return ctx.getString(R.string.cal_alarm_at_time)
    val r = ctx.resources
    if (allDay) {
        val days = if (o >= 0) 0 else (-o + 1439) / 1440
        val time = hm(days * 1440 + o)
        return if (days == 0) ctx.getString(R.string.cal_alarm_same_day, time) else r.getQuantityString(R.plurals.cal_alarm_days_at, days, days, time)
    }
    val m = -o
    return when {
        m == 0 -> ctx.getString(R.string.cal_alarm_at_start)
        m < 0 -> r.getQuantityString(R.plurals.cal_alarm_after, -m, -m)
        m % 1440 == 0 -> r.getQuantityString(R.plurals.cal_alarm_days, m / 1440, m / 1440)
        m % 60 == 0 -> r.getQuantityString(R.plurals.cal_alarm_hours, m / 60, m / 60)
        else -> r.getQuantityString(R.plurals.cal_alarm_minutes, m, m)
    }
}

fun repeatLabel(ctx: Context, p: cz.remio.core.calendar.Preset, rrule: String?, start: String, startTz: String?): String = when (p) {
    cz.remio.core.calendar.Preset.NONE -> ctx.getString(R.string.cal_repeat_none)
    cz.remio.core.calendar.Preset.DAILY -> ctx.getString(R.string.every_day)
    cz.remio.core.calendar.Preset.WEEKDAYS -> ctx.getString(R.string.cal_repeat_weekdays)
    cz.remio.core.calendar.Preset.WEEKLY -> ctx.getString(R.string.every_week)
    cz.remio.core.calendar.Preset.BIWEEKLY -> ctx.resources.getQuantityString(R.plurals.every_n_weeks, 2, 2)
    cz.remio.core.calendar.Preset.MONTHLY -> ctx.getString(R.string.every_month)
    cz.remio.core.calendar.Preset.YEARLY -> ctx.getString(R.string.every_year)
    cz.remio.core.calendar.Preset.CUSTOM -> rrule?.let {
        runCatching { uniffi.cal_core.describe(it, start, startTz, if (Locale.getDefault().language == "cs") "cs" else "en") }.getOrNull()
    } ?: ctx.getString(R.string.cal_repeat_custom)
}
