package cz.remio.android.ui

import android.content.Context
import cz.remio.android.R
import cz.remio.core.model.RepeatEnd
import cz.remio.core.model.RepeatRule
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** "Včera", "Dnes", "Zítra", otherwise a short weekday and date in the language of the phone. */
fun dateLabel(ctx: Context, date: String, today: String): String {
    val d = runCatching { LocalDate.parse(date) }.getOrNull() ?: return date
    val t = LocalDate.parse(today)
    return when (d) {
        t.minusDays(1) -> ctx.getString(R.string.yesterday)
        t -> ctx.getString(R.string.today)
        t.plusDays(1) -> ctx.getString(R.string.tomorrow)
        else -> d.format(DateTimeFormatter.ofPattern(if (d.year == t.year) "EEE d. M." else "d. M. yyyy", Locale.getDefault()))
    }
}

fun dateTimeLabel(ctx: Context, date: String?, time: String?, today: String): String? =
    date?.let { dateLabel(ctx, it, today) + (time?.let { t -> " $t" } ?: "") }

/** The long date of the detail screen, e.g. "Pá 30. července 2027". */
fun longDate(date: String): String =
    runCatching { LocalDate.parse(date).format(DateTimeFormatter.ofPattern("EEE d. MMMM yyyy", Locale.getDefault())) }.getOrDefault(date)

/** "Každý měsíc", "Každé 3 měsíce", "Every 2 weeks". */
fun repeatShort(ctx: Context, r: RepeatRule): String {
    val n = r.interval
    if (n == 1) return ctx.getString(when (r.freq) { "day" -> R.string.every_day; "week" -> R.string.every_week; "month" -> R.string.every_month; else -> R.string.every_year })
    val plural = when (r.freq) { "day" -> R.plurals.every_n_days; "week" -> R.plurals.every_n_weeks; "month" -> R.plurals.every_n_months; else -> R.plurals.every_n_years }
    return ctx.resources.getQuantityString(plural, n, n)
}

fun repeatEnd(ctx: Context, r: RepeatRule): String = when (val e = r.end) {
    RepeatEnd.Never -> ctx.getString(R.string.repeat_end_none)
    is RepeatEnd.OnDate -> ctx.getString(R.string.repeat_until, e.date)
    is RepeatEnd.Count -> ctx.getString(R.string.repeat_times, e.count)
}

