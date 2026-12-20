package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cz.remio.android.CalData
import cz.remio.android.CalendarViewModel
import cz.remio.android.CalendarViewModel.Result
import cz.remio.android.R
import cz.remio.core.calendar.FindTime
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.formatWall
import cz.remio.core.calendar.toPatch
import cz.remio.core.net.Attendees
import cz.remio.core.net.Availability
import cz.remio.core.net.FreeBusyUser
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

private data class Person(val id: String, val name: String)

/**
 * Najít čas (AndroidRezNajit, D-108): the busy times of the people at an event, only of those who share them, and the
 * first three times when everyone known is free. Using one moves the event; a series asks for the scope as always.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FindTimeScreen(o: Occ, d: CalData, cvm: CalendarViewModel, att: Attendees, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val zone = ZoneId.systemDefault()
    val people = remember(att) {
        val out = mutableListOf<Person>()
        fun person(id: String, name: String) { if (out.none { p -> p.id == id }) out += Person(id, name) }
        person(d.userId, cvm.myName)
        att.organizer?.let { person(it.userId, it.displayName) }
        for (a in att.attendees) if (a.response != "declined") person(a.userId, a.displayName)
        out.take(20)
    }
    val today = LocalDate.now()
    var day by remember { mutableStateOf(if (o.startMs > System.currentTimeMillis()) bkLocalDate(o.startMs) else today) }
    var dur by remember { mutableIntStateOf(maxOf(15, ((o.endMs - o.startMs) / 60_000).toInt())) }
    var workOnly by remember { mutableStateOf(true) }
    var sel by remember { mutableStateOf<Long?>(o.startMs) }
    var mine by remember { mutableStateOf<Availability?>(null) }
    var data by remember { mutableStateOf<Pair<LocalDate, List<FreeBusyUser>>?>(null) }
    var failed by remember { mutableStateOf(false) }
    var timeDialog by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { (cvm.availability() as? Result.Ok)?.let { mine = it.v } }
    // one request covers the day and the week after it, for the suggestions
    LaunchedEffect(day, people) {
        failed = false
        val from = day.atStartOfDay(zone).toInstant().toString(); val to = day.plusDays(8).atStartOfDay(zone).toInstant().toString()
        when (val r = cvm.freeBusy(people.map { it.id }, from, to, o.master.id)) { is Result.Ok -> data = day to r.v.users; is Result.Err -> failed = true }
    }
    val byId = data?.second.orEmpty().associateBy { it.userId }
    val blocks = byId.mapValues { (_, u) -> u.busy.map { FindTime.Block(bkMs(it.start), bkMs(it.end)) } }
    val known = byId.values.filter { it.known }.map { blocks.getValue(it.userId) }
    val unknown = people.filter { byId[it.id]?.known == false }
    val suggestions = if (data == null) emptyList() else FindTime.suggestions(known, day, zone, dur, mine?.hours, mine != null, workOnly, System.currentTimeMillis())

    // the hours the timeline shows: working hours of the day, or 6 to 22
    val span = if (!workOnly) 6 to 22 else FindTime.rangesOf(mine?.hours, day).let { rs ->
        if (rs.isEmpty()) 8 to 18 else rs.minOf { it.first.hour } to minOf(24, rs.maxOf { it.second.hour + if (it.second.minute > 0) 1 else 0 })
    }
    val dayStart = day.atStartOfDay(zone).toInstant().toEpochMilli()
    fun frac(ms: Long) = (((ms - dayStart) / 3_600_000f) - span.first) / (span.second - span.first)
    val scheme = MaterialTheme.colorScheme
    val onSv = scheme.onSurfaceVariant

    fun use() {
        val s = sel ?: return
        fun wall(ms: Long, tz: String?) = formatWall(Instant.ofEpochMilli(ms).atZone(tz?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: zone).toLocalDateTime(), false)
        val patch = mutableMapOf<String, Any?>("start" to wall(s, o.startTz), "end" to wall(s + dur * 60_000L, o.endTz))
        onClose()
        cvm.editOcc(o, patch.toPatch())
    }

    BkPage(stringResource(R.string.bk_find_time), onClose, cross = true, action = {
        Button(::use, Modifier.padding(end = 12.dp), enabled = sel != null) { Text(stringResource(R.string.bk_use)) }
    }) {
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (i in 0 until 14) {
                val dd = today.plusDays(i.toLong())
                FilterChip(dd == day, { day = dd }, label = { Text(bkDay(dd)) }, colors = chipColors())
            }
        }
        // the timelines: one row per person, busy blocks filled, the chosen time outlined; a tap picks a start
        Column(Modifier.padding(horizontal = 16.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(scheme.surfaceContainerLow).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row {
                Spacer(Modifier.width(80.dp))
                Box(Modifier.weight(1f)) {
                    BoxWithConstraints(Modifier.fillMaxWidth()) {
                        val w = maxWidth
                        val step = if (span.second - span.first > 10) 2 else 1
                        for (h in span.first..span.second step step) Text(h.toString(), Modifier.offset(x = w * ((h - span.first).toFloat() / (span.second - span.first)) - 6.dp),
                            style = MaterialTheme.typography.labelSmall, color = onSv)
                    }
                }
            }
            for (p in people) {
                val u = byId[p.id]
                val label = when {
                    u == null -> p.name
                    !u.known -> "${p.name}: ${stringResource(R.string.bk_unknown)}"
                    else -> p.name
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(if (p.id == d.userId) stringResource(R.string.you) else p.name.ifBlank { "?" }, Modifier.width(80.dp).padding(end = 8.dp),
                        maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
                    BoxWithConstraints(Modifier.weight(1f).height(28.dp).clip(RoundedCornerShape(6.dp))
                        .background(if (u?.known == false) scheme.surfaceVariant.copy(alpha = .5f) else scheme.surface)
                        .semantics { contentDescription = label }
                        .pointerInput(day, span) {
                            detectTapGestures { pos ->
                                val x = pos.x / size.width
                                val m = Math.round((span.first + x * (span.second - span.first)) * 60 / 15f) * 15
                                sel = dayStart + m * 60_000L
                            }
                        }) {
                        val w = maxWidth
                        if (u?.known == false) Text(stringResource(R.string.bk_not_shared), Modifier.align(Alignment.Center), style = MaterialTheme.typography.labelSmall, color = onSv)
                        for (b in blocks[p.id].orEmpty()) {
                            val a = frac(b.start).coerceIn(0f, 1f); val e = frac(b.end).coerceIn(0f, 1f)
                            if (e > a) Box(Modifier.offset(x = w * a).width(w * (e - a)).fillMaxHeight().background(scheme.primary.copy(alpha = .55f)))
                        }
                        sel?.takeIf { bkLocalDate(it) == day }?.let { s ->
                            val a = frac(s).coerceIn(0f, 1f); val e = frac(s + dur * 60_000L).coerceIn(0f, 1f)
                            if (e > a) Box(Modifier.offset(x = w * a).width(w * (e - a)).fillMaxHeight().border(2.dp, scheme.tertiary, RoundedCornerShape(4.dp)))
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(12.dp).background(scheme.primary.copy(alpha = .55f))); Text(stringResource(R.string.bk_busy_word), style = MaterialTheme.typography.labelSmall, color = onSv)
                Box(Modifier.size(12.dp).border(2.dp, scheme.tertiary)); Text(stringResource(R.string.bk_selected), style = MaterialTheme.typography.labelSmall, color = onSv)
            }
        }
        if (failed) Note(stringResource(R.string.bk_find_err), Modifier.padding(top = 8.dp))
        Spacer(Modifier.height(12.dp))
        Grp {
            Fr(ic.clock, stringResource(R.string.bk_start), onClick = { timeDialog = true }) { Value(sel?.let { hm(it) } ?: "") }
            GrpDivider()
            var open by remember { mutableStateOf(false) }
            Box {
                Fr(title = stringResource(R.string.bk_duration), onClick = { open = true }) { Value(durText(ctx, dur)) }
                androidx.compose.material3.DropdownMenu(open, { open = false }) {
                    for (m in listOf(15, 30, 45, 60, 90, 120)) androidx.compose.material3.DropdownMenuItem({ Text(durText(ctx, m)) }, { open = false; dur = m })
                }
            }
            GrpDivider()
            Fr(title = stringResource(R.string.bk_work_only)) { Switch(workOnly, { workOnly = it }) }
        }
        SectionLabel(stringResource(R.string.bk_suggestions))
        if (data != null && suggestions.isEmpty()) Note(stringResource(R.string.bk_no_suggestions))
        if (suggestions.isNotEmpty()) Grp {
            suggestions.forEachIndexed { i, s ->
                if (i > 0) GrpDivider()
                val chosen = sel == s
                Fr(if (chosen) ic.check else null, "${bkDay(bkLocalDate(s))} · ${hm(s)}–${hm(s + dur * 60_000L)}",
                    titleColor = if (chosen) scheme.primary else androidx.compose.ui.graphics.Color.Unspecified,
                    onClick = { sel = s; day = bkLocalDate(s) }, leading = if (chosen) null else ({ Spacer(Modifier.size(24.dp)) }))
            }
        }
        if (unknown.isNotEmpty()) Note(stringResource(R.string.bk_unknown_hint, unknown.joinToString(", ") { it.name }), Modifier.padding(top = 4.dp))
    }
    if (timeDialog) {
        val cur = sel?.let { Instant.ofEpochMilli(it).atZone(zone).toLocalTime() } ?: java.time.LocalTime.of(9, 0)
        val st = rememberTimePickerState(cur.hour, cur.minute, is24Hour = true)
        AlertDialog({ timeDialog = false }, text = { TimePicker(st) }, confirmButton = { TextButton({
            timeDialog = false
            sel = day.atTime(st.hour, st.minute).atZone(zone).toInstant().toEpochMilli()
        }) { Text(stringResource(R.string.ok)) } }, dismissButton = { TextButton({ timeDialog = false }) { Text(stringResource(R.string.cancel)) } })
    }
}
