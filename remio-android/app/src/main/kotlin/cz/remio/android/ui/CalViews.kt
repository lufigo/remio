package cz.remio.android.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cz.remio.android.CalData
import cz.remio.android.R
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.daysOf
import cz.remio.core.calendar.layoutDay
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.ChronoUnit

private const val PAGES = 20_000
private const val MID = PAGES / 2
private val EPOCH: LocalDate = LocalDate.of(2000, 1, 1)

/** What the screen reads for an occurrence row: title, or "Busy" for one seen only as busy time (D-091). */
@Composable
fun occTitle(o: Occ): String = when {
    o.ev.busy -> stringResource(R.string.cal_busy)
    o.ev.title.isBlank() -> stringResource(R.string.cal_untitled)
    else -> o.ev.title
}

/** The small month above the agenda: dots under days with events, today ringed, the chosen day filled. */
@Composable
fun MiniMonth(d: CalData, month: YearMonth, selected: LocalDate, onMonth: (YearMonth) -> Unit, onPick: (LocalDate) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val first = firstDayOfWeek()
    val start = month.atDay(1).let { it.minusDays(((it.dayOfWeek.value - first + 7) % 7).toLong()) }
    val occ by rememberOccurrences(d, start, start.plusDays(42))
    val busy = remember(occ) { occ.flatMap { o -> val (a, b) = daysOf(o); generateSequence(LocalDate.parse(a)) { it.plusDays(1) }.takeWhile { !it.isAfter(LocalDate.parse(b)) }.toList() }.toSet() }
    val today = LocalDate.now()
    Column(Modifier.padding(horizontal = 12.dp)) {
        Row(Modifier.fillMaxWidth().height(48.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(monthTitle(month.atDay(1)), Modifier.weight(1f).padding(start = 8.dp), style = MaterialTheme.typography.titleMedium)
            IconButton({ onMonth(month.minusMonths(1)) }) { Ic(R.drawable.ic_chevron_left, description = stringResource(R.string.cal_prev)) }
            IconButton({ onMonth(month.plusMonths(1)) }) { Ic(ic.chevron, description = stringResource(R.string.cal_next)) }
        }
        Row(Modifier.fillMaxWidth()) {
            for (i in 0 until 7) Text(weekdayShort(start.plusDays(i.toLong())), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        for (w in 0 until 6) Row(Modifier.fillMaxWidth()) {
            for (i in 0 until 7) {
                val day = start.plusDays((w * 7 + i).toLong())
                val out = day.month != month.month
                val sel = day == selected
                Box(Modifier.weight(1f).height(44.dp).clip(CircleShape).clickable { onPick(day) }, contentAlignment = Alignment.Center) {
                    Box(
                        Modifier.size(36.dp).clip(CircleShape)
                            .then(if (sel) Modifier.background(CalendarColor) else if (day == today) Modifier.border(1.5.dp, CalendarColor, CircleShape) else Modifier),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(day.dayOfMonth.toString(), style = MaterialTheme.typography.bodyMedium, color = when { sel -> Color.White; out -> scheme.onSurfaceVariant.copy(alpha = .5f); else -> scheme.onSurface })
                    }
                    if (day in busy && !sel) Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 3.dp).size(4.dp).clip(CircleShape).background(scheme.onSurfaceVariant))
                }
            }
        }
    }
}

/** A day of the agenda and the rows in it. */
private data class AgendaDay(val day: LocalDate, val occ: List<Occ>)

/** Agenda (D-099): days from the chosen one on, the small month on top, the list keeps room for the FAB. */
@Composable
fun CalAgenda(d: CalData, selected: LocalDate, onSelect: (LocalDate) -> Unit, onOpen: (Occ) -> Unit, showMonth: Boolean = true) {
    val ctx = LocalContext.current
    var span by remember(selected) { mutableStateOf(60L) }
    val occ by rememberOccurrences(d, selected, selected.plusDays(span))
    val days = remember(occ) {
        val map = sortedMapOf<LocalDate, MutableList<Occ>>()
        for (o in occ) {
            val (a, b) = daysOf(o)
            var x = maxOf(LocalDate.parse(a), selected)
            while (!x.isAfter(LocalDate.parse(b))) { map.getOrPut(x) { mutableListOf() } += o; x = x.plusDays(1) }
        }
        map.map { (k, v) -> AgendaDay(k, v.sortedWith(compareBy<Occ> { !it.allDay }.thenBy { it.startMs })) }
    }
    var month by remember(selected) { mutableStateOf(YearMonth.from(selected)) }
    val state = rememberLazyListState()
    LaunchedEffect(state, span) {
        snapshotFlow { state.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }.collect { last -> if (last >= state.layoutInfo.totalItemsCount - 3 && span < 730) span += 60 }
    }
    val today = LocalDate.now()
    LazyColumn(Modifier.fillMaxSize(), state, contentPadding = PaddingValues(bottom = 96.dp)) {
        if (showMonth) item(key = "mm") { MiniMonth(d, month, selected, { month = it }, onSelect); Spacer(Modifier.height(8.dp)) }
        if (days.isEmpty() && occ.isEmpty()) item(key = "empty") {
            Text(stringResource(R.string.cal_no_events), Modifier.fillMaxWidth().padding(32.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        for (day in days) {
            item(key = "h${day.day}") {
                Text(dayHeader(ctx, day.day, today), Modifier.padding(start = 24.dp, end = 16.dp, top = 16.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge,
                    color = if (day.day == today) CalendarColor else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items(day.occ, key = { "${day.day}/${it.key}" }) { o -> AgendaRow(o, day.day, onOpen) }
        }
    }
}

@Composable
private fun AgendaRow(o: Occ, day: LocalDate, onOpen: (Occ) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val c = calColor(o.ev.color ?: o.cal.color)
    val title = occTitle(o)
    val ctx = LocalContext.current
    val first = !o.allDay && localDateOf(o.startMs) == day
    val last = !o.allDay && localDateOf(maxOf(o.startMs, o.endMs - 1)) == day
    val desc = "$title, ${o.cal.name}, ${occWhen(ctx, o)}"
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable { onOpen(o) }.padding(horizontal = 16.dp, vertical = 8.dp)
            .semantics(mergeDescendants = true) { contentDescription = desc },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.width(76.dp)) {
            if (o.allDay || (!first && !last)) Text(stringResource(R.string.cal_all_day_short), style = MaterialTheme.typography.labelMedium, maxLines = 1)
            else {
                Text(if (first) hm(o.startMs) else "…", style = MaterialTheme.typography.labelLarge, maxLines = 1, softWrap = false)
                Text(if (last) hm(o.endMs) else "…", style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, maxLines = 1, softWrap = false)
            }
        }
        Box(Modifier.padding(horizontal = 8.dp).width(4.dp).height(36.dp).clip(RoundedCornerShape(2.dp)).background(c))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
                textDecoration = if (o.ev.status == "tentative") null else null, fontStyle = if (o.ev.status == "tentative") androidx.compose.ui.text.font.FontStyle.Italic else null)
            val sub = o.ev.location?.takeIf { it.isNotBlank() && !o.ev.busy } ?: if (o.allDay && o.end > cz.remio.core.calendar.addDays(o.start, 1)) stringResource(R.string.cal_until, shortDate(LocalDate.parse(cz.remio.core.calendar.addDays(o.end, -1)))) else null
            if (sub != null) Text(sub, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            val t = scheme.onSurfaceVariant
            if (o.recurring) Ic(ic.repeat, size = 16.dp, tint = t)
            if (!o.ev.conferenceUrl.isNullOrBlank()) Ic(R.drawable.ic_video, size = 16.dp, tint = t)
            if (o.ev.private) Ic(R.drawable.ic_lock, size = 16.dp, tint = t)
        }
    }
}

/** Day view (D-099): week strip, all-day lane and the hours; the day follows the finger and settles on release (D-102). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CalDay(d: CalData, selected: LocalDate, onSelect: (LocalDate) -> Unit, onOpen: (Occ) -> Unit, onNew: (LocalDate, Int) -> Unit) {
    val ctx = LocalContext.current
    val pager = rememberPagerState(MID + ChronoUnit.DAYS.between(EPOCH, selected).toInt() - ChronoUnit.DAYS.between(EPOCH, LocalDate.now()).toInt()) { PAGES }
    fun dayOf(page: Int) = LocalDate.now().plusDays((page - MID).toLong())
    LaunchedEffect(pager) { snapshotFlow { pager.settledPage }.collect { p -> if (dayOf(p) != selected) onSelect(dayOf(p)) } }
    LaunchedEffect(selected) { val p = MID + ChronoUnit.DAYS.between(LocalDate.now(), selected).toInt(); if (p != pager.currentPage) pager.scrollToPage(p) } // a tap jumps without animation
    Column(Modifier.fillMaxSize()) {
        val count by rememberOccurrences(d, selected, selected.plusDays(1))
        Column(Modifier.padding(start = 24.dp, end = 16.dp, top = 4.dp, bottom = 4.dp)) {
            Text(dayHeader(ctx, selected, LocalDate.now()), style = MaterialTheme.typography.titleMedium)
            Text(pluralStringResource(R.plurals.cal_events_count, count.size, count.size), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        WeekStrip(selected, onSelect)
        HorizontalPager(pager, Modifier.weight(1f), beyondViewportPageCount = 1, key = { it }) { page -> DayGrid(d, dayOf(page), onOpen, onNew) }
    }
}

@Composable
private fun WeekStrip(selected: LocalDate, onSelect: (LocalDate) -> Unit) {
    val start = selected.minusDays(((selected.dayOfWeek.value - firstDayOfWeek() + 7) % 7).toLong())
    val today = LocalDate.now()
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp)) {
        for (i in 0 until 7) {
            val day = start.plusDays(i.toLong())
            val sel = day == selected
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).clickable { onSelect(day) }.padding(vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(weekdayShort(day), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Box(Modifier.size(36.dp).clip(CircleShape).then(if (sel) Modifier.background(CalendarColor) else Modifier), contentAlignment = Alignment.Center) {
                    Text(day.dayOfMonth.toString(), style = MaterialTheme.typography.titleSmall, fontWeight = if (day == today) FontWeight.Bold else null,
                        color = if (sel) Color.White else if (day == today) CalendarColor else MaterialTheme.colorScheme.onSurface)
                }
            }
        }
    }
    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
}

private val HOUR = 56.dp
private val GUTTER = 64.dp

@Composable
private fun DayGrid(d: CalData, day: LocalDate, onOpen: (Occ) -> Unit, onNew: (LocalDate, Int) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val occ by rememberOccurrences(d, day, day.plusDays(1))
    val allDay = occ.filter { it.allDay }
    val dayStart = startOfDayMs(day); val dayEnd = startOfDayMs(day.plusDays(1))
    val timed = occ.filter { !it.allDay }
    val placed = remember(timed) { layoutDay(timed, { maxOf(it.startMs, dayStart) }, { minOf(it.endMs, dayEnd) }) }
    val density = LocalDensity.current
    val scroll = rememberScrollState()
    LaunchedEffect(day) { scroll.scrollTo(with(density) { (HOUR * 7).roundToPx() }) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { delay(60_000); now = System.currentTimeMillis() } } // moves once a minute, no transition (D-102)
    Column(Modifier.fillMaxSize().clipToBounds()) {
        if (allDay.isNotEmpty()) Column(Modifier.fillMaxWidth().padding(start = GUTTER, end = 8.dp, top = 4.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            for (o in allDay) {
                val c = calColor(o.ev.color ?: o.cal.color)
                Text(occTitle(o), Modifier.fillMaxWidth().heightIn(min = 32.dp).clip(RoundedCornerShape(8.dp)).background(c.copy(alpha = .22f)).clickable { onOpen(o) }.padding(horizontal = 8.dp, vertical = 6.dp),
                    style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        HorizontalDivider(color = scheme.outlineVariant)
        BoxWithConstraints(Modifier.fillMaxSize().verticalScroll(scroll)) {
            val colW = maxWidth - GUTTER - 8.dp
            Box(Modifier.fillMaxWidth().height(HOUR * 24).pointerInput(day) {
                detectTapGestures(onLongPress = { p ->
                    if (p.x < GUTTER.toPx()) return@detectTapGestures
                    val min = ((p.y / HOUR.toPx()) * 60).toInt() / 15 * 15 // snaps to 15 minutes
                    onNew(day, min.coerceIn(0, 23 * 60 + 45))
                })
            }) {
                for (h in 0 until 24) {
                    Box(Modifier.offset(x = GUTTER, y = HOUR * h).width(colW + 8.dp).height(1.dp).background(scheme.outlineVariant.copy(alpha = .6f)))
                    if (h > 0) Text(hm(h * 60), Modifier.offset(x = 2.dp, y = HOUR * h - 8.dp).width(GUTTER - 6.dp), maxLines = 1, softWrap = false, style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.End)
                }
                for (p in placed) {
                    val o = p.item
                    val top = HOUR * ((maxOf(o.startMs, dayStart) - dayStart) / 3_600_000f)
                    val h = maxOf(HOUR * ((minOf(o.endMs, dayEnd) - maxOf(o.startMs, dayStart)) / 3_600_000f), 24.dp)
                    val w = colW / p.cols
                    val c = calColor(o.ev.color ?: o.cal.color)
                    val title = occTitle(o)
                    val desc = "$title, ${o.cal.name}, ${hm(o.startMs)}–${hm(o.endMs)}"
                    Column(
                        Modifier.offset(x = GUTTER + w * p.col, y = top).width(w - 2.dp).height(h - 2.dp).clip(RoundedCornerShape(8.dp))
                            .background(c.copy(alpha = .22f)).border(width = 0.dp, color = Color.Transparent).clickable { onOpen(o) }
                            .semantics(mergeDescendants = true) { contentDescription = desc },
                    ) {
                        Row(Modifier.fillMaxSize()) {
                            Box(Modifier.width(3.dp).fillMaxHeight().background(c))
                            Column(Modifier.padding(horizontal = 6.dp, vertical = 3.dp)) {
                                Text(title, style = MaterialTheme.typography.labelLarge, maxLines = if (h > 48.dp) 2 else 1, overflow = TextOverflow.Ellipsis)
                                if (h > 40.dp) Text(listOfNotNull(hm(o.startMs), o.ev.location?.takeIf { it.isNotBlank() && !o.ev.busy }).joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
                if (now in dayStart until dayEnd) {
                    val y = HOUR * ((now - dayStart) / 3_600_000f)
                    Box(Modifier.offset(x = GUTTER - 4.dp, y = y - 4.dp).size(8.dp).clip(CircleShape).background(CalendarColor))
                    Box(Modifier.offset(x = GUTTER, y = y - 1.dp).width(colW + 8.dp).height(2.dp).background(CalendarColor))
                }
            }
        }
    }
}

/** Month view: six weeks, up to three events a day; a day opens in the day view. Months follow the finger too (D-102). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CalMonth(d: CalData, selected: LocalDate, onSelect: (LocalDate) -> Unit, onOpenDay: (LocalDate) -> Unit) {
    val base = YearMonth.now()
    val pager = rememberPagerState(MID + ChronoUnit.MONTHS.between(base, YearMonth.from(selected)).toInt()) { PAGES }
    fun monthOf(p: Int) = base.plusMonths((p - MID).toLong())
    LaunchedEffect(pager) { snapshotFlow { pager.settledPage }.collect { p -> if (YearMonth.from(selected) != monthOf(p)) onSelect(monthOf(p).atDay(1)) } }
    LaunchedEffect(selected) { val p = MID + ChronoUnit.MONTHS.between(base, YearMonth.from(selected)).toInt(); if (p != pager.currentPage) pager.scrollToPage(p) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 8.dp).height(48.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(monthTitle(monthOf(pager.currentPage).atDay(1)), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            IconButton({ onSelect(monthOf(pager.currentPage).minusMonths(1).atDay(1)) }) { Ic(R.drawable.ic_chevron_left, description = stringResource(R.string.cal_prev)) }
            IconButton({ onSelect(monthOf(pager.currentPage).plusMonths(1).atDay(1)) }) { Ic(ic.chevron, description = stringResource(R.string.cal_next)) }
        }
        HorizontalPager(pager, Modifier.weight(1f), key = { it }) { page -> MonthGrid(d, monthOf(page), selected, onOpenDay) }
    }
}

@Composable
private fun MonthGrid(d: CalData, month: YearMonth, selected: LocalDate, onOpenDay: (LocalDate) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val first = firstDayOfWeek()
    val start = month.atDay(1).let { it.minusDays(((it.dayOfWeek.value - first + 7) % 7).toLong()) }
    val occ by rememberOccurrences(d, start, start.plusDays(42))
    val byDay = remember(occ) {
        val m = HashMap<LocalDate, MutableList<Occ>>()
        for (o in occ) { val (a, b) = daysOf(o); var x = LocalDate.parse(a); while (!x.isAfter(LocalDate.parse(b))) { m.getOrPut(x) { mutableListOf() } += o; x = x.plusDays(1) } }
        m
    }
    val today = LocalDate.now()
    Column(Modifier.fillMaxSize().padding(horizontal = 4.dp, vertical = 4.dp)) {
        Row(Modifier.fillMaxWidth()) {
            for (i in 0 until 7) Text(weekdayShort(start.plusDays(i.toLong())), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        for (w in 0 until 6) Row(Modifier.fillMaxWidth().weight(1f)) {
            for (i in 0 until 7) {
                val day = start.plusDays((w * 7 + i).toLong())
                val list = byDay[day].orEmpty().sortedWith(compareBy<Occ> { !it.allDay }.thenBy { it.startMs })
                val out = day.month != month.month
                Column(
                    Modifier.weight(1f).fillMaxHeight().padding(1.dp).clip(RoundedCornerShape(8.dp)).clickable { onOpenDay(day) }
                        .then(if (day == selected) Modifier.background(scheme.surfaceContainerHigh) else Modifier).padding(2.dp),
                ) {
                    Box(Modifier.align(Alignment.CenterHorizontally).size(24.dp).clip(CircleShape).then(if (day == today) Modifier.background(CalendarColor) else Modifier), contentAlignment = Alignment.Center) {
                        Text(day.dayOfMonth.toString(), style = MaterialTheme.typography.labelMedium, color = when { day == today -> Color.White; out -> scheme.onSurfaceVariant.copy(alpha = .5f); else -> scheme.onSurface })
                    }
                    for (o in list.take(3)) {
                        val c = calColor(o.ev.color ?: o.cal.color)
                        Text(occTitle(o), Modifier.fillMaxWidth().padding(top = 1.dp).clip(RoundedCornerShape(4.dp)).background(if (o.allDay) c.copy(alpha = .25f) else Color.Transparent).padding(horizontal = 2.dp),
                            style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Clip, color = if (o.allDay) scheme.onSurface else c)
                    }
                    if (list.size > 3) Text("+${list.size - 3}", style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, modifier = Modifier.padding(start = 2.dp))
                }
            }
        }
    }
}
