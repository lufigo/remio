package cz.remio.android.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import cz.remio.android.CalData
import cz.remio.android.CalendarViewModel
import cz.remio.android.CalendarViewModel.Result
import cz.remio.android.R
import cz.remio.core.calendar.Role
import cz.remio.core.net.Availability
import cz.remio.core.net.AvailabilityBody
import cz.remio.core.net.Booking
import cz.remio.core.net.BookingType
import cz.remio.core.net.WeekHours
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/** Which booking screen is open over the calendar (D-108): the panel and the event detail open them. */
object BookingNav {
    sealed interface Page
    data object Home : Page
    data object Free : Page
    data class Type(val id: String?) : Page
    data class Request(val b: Booking) : Page
    val stack = mutableStateOf<List<Page>>(emptyList())
    fun open(p: Page) { stack.value = stack.value + p }
    fun back() { stack.value = stack.value.dropLast(1) }
    fun close() { stack.value = emptyList() }
}

/** Shows the top booking page; drawn by the calendar screen so it covers the panel too. */
@Composable
fun BookingsHost(d: CalData, cvm: CalendarViewModel, onOpen: (String) -> Unit) {
    val stack by BookingNav.stack
    when (val p = stack.lastOrNull()) {
        null -> {}
        BookingNav.Home -> BookingsScreen(d, cvm, BookingNav::back)
        BookingNav.Free -> FreeTimeScreen(d, cvm, BookingNav::back)
        is BookingNav.Type -> BookingTypeScreen(p.id, d, cvm, BookingNav::back)
        is BookingNav.Request -> BookingRequestScreen(p.b, d, cvm, BookingNav::back) { BookingNav.close(); onOpen(it) }
    }
}

/** A full-screen page with the back arrow (or a cross) and an optional action on the right. */
@Composable
fun BkPage(
    title: String, onClose: () -> Unit, cross: Boolean = false, action: (@Composable () -> Unit)? = null,
    fab: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit,
) {
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
            Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                // the bar stays while the page scrolls, so Save and the way back are always at hand
                Column(Modifier.fillMaxSize()) {
                    Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClose) { Ic(if (cross) ic.x else ic.back, tint = onSv, description = stringResource(if (cross) R.string.close else R.string.back)) }
                        Text(title, Modifier.weight(1f).padding(start = 4.dp), style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        action?.invoke()
                    }
                    Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(bottom = if (fab != null) 96.dp else 24.dp), content = content)
                }
                if (fab != null) Box(Modifier.align(Alignment.BottomEnd).padding(16.dp)) { fab() }
            }
        }
    }
}

// ---------- shared bits ----------
fun bkMs(iso: String): Long = runCatching { Instant.parse(iso).toEpochMilli() }.getOrElse { runCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }.getOrDefault(0L) }
fun bkLocalDate(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalDate()

fun durText(ctx: Context, min: Int): String = when {
    min < 60 -> ctx.getString(R.string.bk_min, min)
    min % 60 == 0 -> ctx.getString(R.string.bk_hours_n, min / 60)
    else -> ctx.getString(R.string.bk_hmin, min / 60, min % 60)
}

/** "Po 21. 12." or "Mon, Dec 21" by the locale, the year only when it is not this one. */
fun bkDay(d: LocalDate): String {
    val loc = java.util.Locale.getDefault()
    val skeleton = if (d.year == LocalDate.now().year) "EEEdMMM" else "EEEdMMMy"
    val f = java.time.format.DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(loc, skeleton), loc)
    return d.format(f).replaceFirstChar { it.titlecase(loc) }
}

/** "Po 21. 12. · 10:00–10:30" in the device's zone. */
fun bkWhen(ctx: Context, start: String, end: String): String {
    val s = bkMs(start); val e = bkMs(end)
    return "${bkDay(bkLocalDate(s))} · ${hm(s)}–${hm(e)}"
}

fun bkErr(code: String): Int = when (code) {
    "offline" -> R.string.err_unreachable
    "not_found" -> R.string.bk_err_not_found
    "not_pending" -> R.string.bk_err_not_pending
    "not_active" -> R.string.bk_err_not_active
    "too_many" -> R.string.bk_err_too_many
    "bad_calendar" -> R.string.bk_err_bad_calendar
    else -> R.string.err_generic
}

fun toast(ctx: Context, res: Int) = Toast.makeText(ctx, res, Toast.LENGTH_SHORT).show()

fun copyLink(ctx: Context, url: String) {
    ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("remio", url))
    // Android 13+ confirms a copy itself
    if (android.os.Build.VERSION.SDK_INT < 33) toast(ctx, R.string.bk_copied)
}

fun shareLink(ctx: Context, title: String, url: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, url)
    ctx.startActivity(Intent.createChooser(send, null))
}

/** "30 min · Všichni · schvaluješ", the line under a type. */
fun typeMeta(ctx: Context, t: BookingType): String = buildList {
    add(durText(ctx, t.durationMin))
    when (t.hostsMode) { "collective" -> add(ctx.getString(R.string.bk_collective)); "round_robin" -> add(ctx.getString(R.string.bk_round_robin)) }
    if (t.approval) add(ctx.getString(R.string.bk_you_approve))
    if (!t.enabled) add(ctx.getString(R.string.bk_off)) else if (!t.usable) add(ctx.getString(R.string.bk_not_usable))
}.joinToString(" · ")

@Composable
fun Tag(text: String, wait: Boolean = false) {
    val s = MaterialTheme.colorScheme
    Text(
        text, Modifier.clip(RoundedCornerShape(8.dp)).background(if (wait) s.tertiaryContainer else s.surfaceVariant).padding(horizontal = 8.dp, vertical = 2.dp),
        style = MaterialTheme.typography.labelMedium, color = if (wait) s.onTertiaryContainer else s.onSurfaceVariant,
    )
}

/** `.rcard`: a card on the tinted surface, 20 dp corners, 16 dp from the edges. */
@Composable
fun BkCard(wait: Boolean = false, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val s = MaterialTheme.colorScheme
    Column(
        Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp))
            .background(if (wait) s.tertiaryContainer.copy(alpha = .45f) else s.surfaceContainerLow)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp), content = content,
    )
}

// ---------- Rezervace (AndroidRezTypy) ----------
@Composable
fun BookingsScreen(d: CalData, cvm: CalendarViewModel, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var available by remember { mutableStateOf(true) }
    var types by remember { mutableStateOf<List<BookingType>?>(null) }
    var pending by remember { mutableStateOf<List<Booking>>(emptyList()) }
    var upcoming by remember { mutableStateOf<List<Booking>>(emptyList()) }
    var past by remember { mutableStateOf<List<Booking>?>(null) }
    var error by remember { mutableStateOf<Int?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var answering by remember { mutableStateOf<BookingType?>(null) }
    var cancelling by remember { mutableStateOf<Booking?>(null) }
    // the list changes behind the editor and the request page: load again whenever this page is on top
    val top = BookingNav.stack.value.lastOrNull() == BookingNav.Home
    LaunchedEffect(reload, top) {
        if (!top) return@LaunchedEffect
        error = null
        (cvm.bookingInfo() as? Result.Ok)?.let { available = it.v.available }
        when (val r = cvm.bookingTypes()) { is Result.Ok -> types = r.v; is Result.Err -> error = bkErr(r.code) }
        (cvm.bookings("pending") as? Result.Ok)?.let { pending = it.v }
        (cvm.bookings("upcoming") as? Result.Ok)?.let { upcoming = it.v.filter { b -> b.status != "pending" } }
    }
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    BkPage(stringResource(R.string.bk_title), onClose, fab = {
        ExtendedFloatingActionButton({ BookingNav.open(BookingNav.Type(null)) }) { Ic(ic.plus); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.bk_type_fab)) }
    }) {
        if (!available) Note(stringResource(R.string.bk_unavailable), Modifier.padding(top = 4.dp))
        error?.let { Note(stringResource(it)) }
        for (b in pending) BkCard(wait = true, onClick = { BookingNav.open(BookingNav.Request(b)) }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.clock, tint = MaterialTheme.colorScheme.onTertiaryContainer)
                Text(stringResource(R.string.bk_waiting), Modifier.padding(start = 8.dp), style = MaterialTheme.typography.titleSmall)
            }
            Text("${b.guestName} · ${b.typeTitle}\n${bkWhen(ctx, b.start, b.end)}")
            Row { Button({ BookingNav.open(BookingNav.Request(b)) }) { Text(stringResource(R.string.bk_show)) } }
        }
        // invitations to host someone else's type
        val invites = types.orEmpty().filter { t -> !t.mine && t.hosts.any { it.userId == d.userId && it.status == "pending" } }
        for (t in invites) BkCard(wait = true) {
            Text(stringResource(R.string.bk_host_invite, t.ownerName), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.bk_host_invite_hint, t.title), style = MaterialTheme.typography.bodyMedium, color = onSv)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({ answering = t }) { Text(stringResource(R.string.bk_agree)) }
                OutlinedButton({ scope.launch { val r = cvm.answerHost(t.id, false, null); if (r is Result.Err) toast(ctx, bkErr(r.code)); reload++ } }) { Text(stringResource(R.string.bk_refuse)) }
            }
        }
        SectionLabel(stringResource(R.string.bk_types))
        val shown = types.orEmpty().filter { t -> t.mine || t.hosts.any { it.userId == d.userId && it.status == "accepted" } }
        if (types != null && shown.isEmpty()) Note(stringResource(R.string.bk_no_types))
        for (t in shown) BkCard(onClick = if (t.mine) ({ BookingNav.open(BookingNav.Type(t.id)) }) else null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(t.title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                HostAvatars(listOf(if (t.mine) cvm.myName else t.ownerName) + t.hosts.filter { it.status == "accepted" }.map { it.name })
            }
            Text(if (t.mine) typeMeta(ctx, t) else typeMeta(ctx, t) + " · " + stringResource(R.string.bk_host_of, t.ownerName), color = onSv, style = MaterialTheme.typography.bodyMedium)
            val waitingHosts = t.hosts.count { it.status == "pending" }
            if (t.mine && waitingHosts > 0) Text(stringResource(R.string.bk_hosts_waiting, waitingHosts), color = onSv, style = MaterialTheme.typography.bodySmall)
            if (t.enabled && t.code.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val link = cvm.bookingLink(t.url)
                OutlinedButton({ copyLink(ctx, link) }) { Ic(ic.copy, size = 18.dp); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.bk_copy_link)) }
                OutlinedButton({ shareLink(ctx, t.title, link) }) { Ic(ic.share, size = 18.dp); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.bk_share)) }
            }
            if (!t.mine) TextButton({ scope.launch { val r = cvm.answerHost(t.id, false, null); if (r is Result.Err) toast(ctx, bkErr(r.code)); reload++ } }) { Text(stringResource(R.string.bk_leave)) }
        }
        SectionLabel(stringResource(R.string.bk_upcoming))
        if (upcoming.isEmpty()) Note(stringResource(R.string.bk_no_upcoming))
        else Grp {
            upcoming.forEachIndexed { i, b ->
                if (i > 0) GrpDivider()
                Fr(title = b.guestName, sub = "${b.typeTitle} · ${bkWhen(ctx, b.start, b.end)}", subColor = onSv, onClick = { BookingNav.open(BookingNav.Request(b)) }) {
                    IconButton({ cancelling = b }) { Ic(ic.x, tint = onSv, description = stringResource(R.string.bk_cancel) + ": " + b.guestName) }
                }
            }
        }
        val p = past
        if (p == null) TextButton({ scope.launch { (cvm.bookings("past") as? Result.Ok)?.let { past = it.v } } }, Modifier.padding(horizontal = 16.dp)) { Text(stringResource(R.string.bk_show_past)) }
        else {
            SectionLabel(stringResource(R.string.bk_past))
            if (p.isEmpty()) Note(stringResource(R.string.bk_no_past))
            else Grp {
                p.forEachIndexed { i, b ->
                    if (i > 0) GrpDivider()
                    Fr(title = b.guestName, sub = "${b.typeTitle} · ${bkWhen(ctx, b.start, b.end)} · ${stringResource(statusText(b.status))}", subColor = onSv)
                }
            }
        }
        SectionLabel(stringResource(R.string.bk_free))
        Grp { Fr(ic.clock, stringResource(R.string.bk_free_title), onClick = { BookingNav.open(BookingNav.Free) }) { Value("") } }
    }
    answering?.let { t ->
        CalendarPickDialog(d, stringResource(R.string.bk_host_cal), { answering = null }) { cal ->
            answering = null
            scope.launch { val r = cvm.answerHost(t.id, true, cal); if (r is Result.Err) toast(ctx, bkErr(r.code)); reload++ }
        }
    }
    cancelling?.let { b ->
        AlertDialog(
            { cancelling = null }, title = { Text(stringResource(R.string.bk_cancel_q, b.guestName)) },
            confirmButton = { TextButton({
                cancelling = null
                scope.launch { when (val r = cvm.decideBooking(b.id, "cancel")) { is Result.Ok -> toast(ctx, R.string.bk_done_cancel); is Result.Err -> toast(ctx, bkErr(r.code)) }; reload++ }
            }) { Text(stringResource(R.string.bk_cancel_meeting), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton({ cancelling = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

fun statusText(s: String) = when (s) {
    "confirmed" -> R.string.bk_st_confirmed; "cancelled" -> R.string.bk_st_cancelled; "declined" -> R.string.bk_st_declined; else -> R.string.bk_st_pending
}

@Composable
fun HostAvatars(names: List<String>) {
    Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) { for (n in names.take(3)) Avatar(n.ifBlank { "?" }, 28) }
}

/** A calendar of mine to write into: bookings land there. */
@Composable
fun CalendarPickDialog(d: CalData, title: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val cals = d.calendars.filter { it.canEdit && it.kind in setOf("local", "default") }
    AlertDialog(onDismiss, title = { Text(title) }, text = {
        Column {
            for (c in cals) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { onPick(c.id) }, verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(c.color))); Spacer(Modifier.width(16.dp)); Text(c.name)
            }
        }
    }, confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } })
}

// ---------- Volný čas (AndroidRezVolno) ----------
/** "09:00" from the server in the device's own time format. */
private fun hhmm(v: String) = runCatching { LocalTime.parse(v).let { hm(it.hour * 60 + it.minute) } }.getOrDefault(v)

val DEFAULT_HOURS: WeekHours = (1..5).associate { it.toString() to listOf(listOf("09:00", "17:00")) }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FreeTimeScreen(d: CalData, cvm: CalendarViewModel, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var a by remember { mutableStateOf<Availability?>(null) }
    var error by remember { mutableStateOf<Int?>(null) }
    var editing by remember { mutableStateOf<Pair<String, Int>?>(null) }
    LaunchedEffect(Unit) { when (val r = cvm.availability()) { is Result.Ok -> a = r.v; is Result.Err -> error = bkErr(r.code) } }
    // every change saves at once, as the web does; a failure puts the old state back
    fun save(next: Availability) {
        val before = a
        a = next
        scope.launch {
            val body = AvailabilityBody(next.enabled, next.visibility, next.calendarIds, next.hours, next.timezone ?: ZoneId.systemDefault().id)
            when (val r = cvm.saveAvailability(body)) { is Result.Ok -> a = r.v; is Result.Err -> { a = before; toast(ctx, bkErr(r.code)) } }
        }
    }
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    BkPage(stringResource(R.string.bk_free_title), onClose) {
        error?.let { Note(stringResource(it)) }
        val v = a ?: return@BkPage
        Grp { Fr(title = stringResource(R.string.bk_free_on), sub = stringResource(R.string.bk_free_on_hint), subColor = onSv) { Switch(v.enabled, { save(v.copy(enabled = it)) }) } }
        SectionLabel(stringResource(R.string.bk_counted))
        Grp {
            d.calendars.filter { it.kind != "holidays" }.forEachIndexed { i, c ->
                if (i > 0) GrpDivider()
                val on = c.id in v.calendarIds
                Fr(title = c.name, sub = if (c.role != Role.OWNER) stringResource(R.string.cal_shared) else null, subColor = onSv, leading = {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(c.color)))
                }) { Switch(on, { save(v.copy(calendarIds = if (it) (v.calendarIds + c.id).distinct() else v.calendarIds - c.id)) }, enabled = v.enabled) }
            }
        }
        Note(stringResource(if (v.enabled) R.string.bk_counted_hint else R.string.bk_counted_off))
        SectionLabel(stringResource(R.string.bk_who_sees))
        Grp {
            for ((i, vis) in listOf("nobody" to R.string.bk_vis_nobody, "instance" to R.string.bk_vis_instance).withIndex()) {
                if (i > 0) GrpDivider()
                val enabled = v.enabled && v.freeBusyAllowed
                Fr(title = stringResource(vis.second), onClick = if (enabled) ({ save(v.copy(visibility = vis.first)) }) else null,
                    titleColor = if (enabled) androidx.compose.ui.graphics.Color.Unspecified else onSv) {
                    RadioButton(v.visibility == vis.first, if (enabled) ({ save(v.copy(visibility = vis.first)) }) else null, enabled = enabled)
                }
            }
        }
        Note(stringResource(if (v.freeBusyAllowed) R.string.bk_who_sees_hint else R.string.bk_free_busy_off))
        SectionLabel(stringResource(R.string.bk_hours))
        Grp {
            for (day in 1..7) {
                if (day > 1) GrpDivider()
                val key = day.toString()
                val r = v.hours[key].orEmpty()
                val name = java.time.DayOfWeek.of(day).getDisplayName(java.time.format.TextStyle.FULL_STANDALONE, androidx.compose.ui.platform.LocalConfiguration.current.locales[0]).replaceFirstChar { it.titlecase() }
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 4.dp, end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(r.isNotEmpty(), { on ->
                        val h = v.hours.toMutableMap(); if (on) h[key] = DEFAULT_HOURS.getValue("1") else h.remove(key); save(v.copy(hours = h))
                    })
                    Text(name, Modifier.weight(1f))
                    if (r.isEmpty()) Text(stringResource(R.string.bk_day_off), color = onSv)
                    else {
                        TextButton({ editing = key to 0 }) { Text(hhmm(r[0][0])) }
                        Text("–", color = onSv)
                        TextButton({ editing = key to 1 }) { Text(hhmm(r[0][1])) }
                        if (r.size > 1) Text("+${r.size - 1}", color = onSv, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            GrpDivider()
            Fr(ic.clock, stringResource(R.string.bk_zone), sub = v.timezone ?: ZoneId.systemDefault().id, subColor = onSv)
        }
        Note(stringResource(R.string.bk_hours_hint))
    }
    val v = a
    editing?.let { (key, i) ->
        val cur = v?.hours?.get(key)?.firstOrNull() ?: listOf("09:00", "17:00")
        val t = runCatching { LocalTime.parse(cur[i]) }.getOrDefault(LocalTime.of(9, 0))
        val st = rememberTimePickerState(t.hour, t.minute, is24Hour = true)
        AlertDialog({ editing = null }, text = { TimePicker(st) }, confirmButton = { TextButton({
            editing = null
            val nv = "%02d:%02d".format(st.hour, st.minute)
            val next = if (i == 0) listOf(nv, cur[1]) else listOf(cur[0], nv)
            // one range per day here; the others of that day (from another client) stay after it
            if (v != null && next[0] < next[1]) save(v.copy(hours = v.hours + (key to listOf(next) + v.hours[key].orEmpty().drop(1))))
            else toast(ctx, R.string.bk_bad_range)
        }) { Text(stringResource(R.string.ok)) } }, dismissButton = { TextButton({ editing = null }) { Text(stringResource(R.string.cancel)) } })
    }
}

