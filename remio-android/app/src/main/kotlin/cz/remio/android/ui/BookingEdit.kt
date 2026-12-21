package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cz.remio.android.CalData
import cz.remio.android.CalendarViewModel
import cz.remio.android.CalendarViewModel.Result
import cz.remio.android.R
import cz.remio.core.net.Booking
import cz.remio.core.net.BookingQuestion
import cz.remio.core.net.BookingType
import cz.remio.core.net.BookingTypeBody
import cz.remio.core.net.UserRef
import cz.remio.core.net.WeekHours
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.ZoneId

/** What the editor holds; hosts keep their name and answer for the list, "new" until saved. */
private data class Draft(
    val title: String = "", val description: String = "", val duration: Int = 30, val calendarId: String = "",
    val locKind: String = "video", val location: String = "", val mode: String = "solo", val hosts: List<Triple<String, String, String>> = emptyList(),
    val hours: WeekHours? = null, val buffer: Int = 0, val notice: Int = 1440, val horizon: Int = 60, val maxPerDay: Int? = null,
    val approval: Boolean = false, val guestChanges: Boolean = true, val changeNotice: Int = 1440,
    val questions: List<BookingQuestion> = emptyList(), val enabled: Boolean = true,
) {
    fun body(tz: String?) = BookingTypeBody(
        title.trim(), description.trim(), duration, calendarId, locKind, location.trim().ifEmpty { null }.takeIf { locKind != "none" }, mode,
        if (mode == "solo") emptyList() else hosts.map { it.first }, hours, buffer, notice, horizon, maxPerDay, approval, guestChanges, changeNotice,
        questions.filter { it.label.isNotBlank() }.map { it.copy(label = it.label.trim()) }, enabled, tz,
    )
}

private fun draftOf(t: BookingType) = Draft(
    t.title, t.description, t.durationMin, t.calendarId.orEmpty(), t.locationKind, t.location.orEmpty(), t.hostsMode,
    t.hosts.map { Triple(it.userId, it.name, it.status) }, t.hours, t.bufferMin, t.noticeMin, t.horizonDays, t.maxPerDay,
    t.approval, t.guestChanges, t.changeNoticeMin, t.questions, t.enabled,
)

private val DURATIONS = listOf(15, 20, 30, 45, 60, 90, 120)
private val BUFFERS = listOf(0, 5, 10, 15, 30, 60)
private val NOTICES = listOf(0, 60, 120, 240, 1440, 2880, 10080)
private val HORIZONS = listOf(7, 14, 30, 60, 90, 180, 365)
private val MAX_PER_DAY = listOf<Int?>(null, 1, 2, 3, 4, 6, 8)

/** A row whose value opens a menu of choices. */
@Composable
private fun <T> PickRow(title: String, value: T, options: List<T>, label: @Composable (T) -> String, icon: Int? = null, onPick: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Fr(icon, title, onClick = { open = true }) { Value(label(value)) }
        DropdownMenu(open, { open = false }) {
            for (o in options) DropdownMenuItem({ Text(label(o)) }, { open = false; onPick(o) }, trailingIcon = if (o == value) ({ Ic(ic.check) }) else null)
        }
    }
}

@Composable
private fun noticeText(min: Int): String = when {
    min == 0 -> stringResource(R.string.bk_anytime)
    min % 1440 == 0 -> stringResource(R.string.bk_days_before, min / 1440)
    else -> stringResource(R.string.bk_hours_before, min / 60)
}

// ---------- Typ schůzky (AndroidRezTyp) ----------
@Composable
fun BookingTypeScreen(id: String?, d: CalData, cvm: CalendarViewModel, onClose: () -> Unit) {
    val ctx = LocalContext.current
    val res = androidx.compose.ui.platform.LocalResources.current
    val scope = rememberCoroutineScope()
    var type by remember { mutableStateOf<BookingType?>(null) }
    var draft by remember { mutableStateOf<Draft?>(if (id == null) Draft(calendarId = d.defaultCalendar?.id.orEmpty()) else null) }
    var gone by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var confirmReplace by remember { mutableStateOf(false) }
    LaunchedEffect(id) {
        if (id == null) return@LaunchedEffect
        when (val r = cvm.bookingTypes()) {
            is Result.Ok -> r.v.find { it.id == id && it.mine }?.let { type = it; draft = draftOf(it) } ?: run { gone = true }
            is Result.Err -> { gone = true; toast(ctx, bkErr(r.code)) }
        }
    }
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    val cals = d.calendars.filter { it.canEdit && it.kind in setOf("local", "default") }
    fun save() {
        val x = draft ?: return
        if (x.title.isBlank() || x.calendarId.isEmpty() || busy) return
        busy = true
        scope.launch {
            when (val r = cvm.saveBookingType(id, x.body(ZoneId.systemDefault().id))) {
                is Result.Ok -> { toast(ctx, R.string.bk_saved); onClose() }
                is Result.Err -> toast(ctx, bkErr(r.code))
            }
            busy = false
        }
    }
    BkPage(stringResource(if (id == null) R.string.bk_new_type else R.string.bk_type), onClose, cross = true, action = {
        Button(::save, Modifier.padding(end = 12.dp), enabled = !busy && draft?.title?.isNotBlank() == true && draft?.calendarId?.isNotEmpty() == true) { Text(stringResource(R.string.save)) }
    }) {
        if (gone) { Note(stringResource(R.string.bk_type_gone)); return@BkPage }
        val x = draft ?: return@BkPage
        OutlinedTextField(x.title, { draft = x.copy(title = it.take(200)) }, Modifier.fillMaxWidth().padding(horizontal = 16.dp), singleLine = true,
            label = { Text(stringResource(R.string.bk_name)) }, placeholder = { Text(stringResource(R.string.bk_title_ph)) })
        OutlinedTextField(x.description, { draft = x.copy(description = it.take(2000)) }, Modifier.fillMaxWidth().padding(16.dp), minLines = 2,
            label = { Text(stringResource(R.string.bk_description)) }, placeholder = { Text(stringResource(R.string.bk_description_ph)) })
        Grp {
            PickRow(stringResource(R.string.bk_duration), x.duration, (DURATIONS + x.duration).distinct().sorted(), { durText(ctx, it) }, ic.clock) { draft = x.copy(duration = it) }
            GrpDivider()
            Box {
                var open by remember { mutableStateOf(false) }
                val c = d.calMap[x.calendarId]
                Fr(title = c?.name ?: stringResource(R.string.bk_pick_calendar), onClick = { open = true }, leading = {
                    if (c != null) Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) { Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(c.color))) } else Ic(ic.cal)
                }) { Value("") }
                DropdownMenu(open, { open = false }) {
                    for (k in cals) DropdownMenuItem({ Text(k.name) }, { open = false; draft = x.copy(calendarId = k.id) },
                        leadingIcon = { Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(k.color))) })
                }
            }
            GrpDivider()
            val locIcon = mapOf("video" to R.drawable.ic_video, "place" to R.drawable.ic_map_pin, "phone" to R.drawable.ic_device_mobile, "none" to R.drawable.ic_map_pin)
            PickRow(stringResource(R.string.bk_location), x.locKind, listOf("video", "place", "phone", "none"), { stringResource(locText(it)) }, locIcon[x.locKind]) { draft = x.copy(locKind = it) }
            if (x.locKind != "none") OutlinedTextField(x.location, { draft = x.copy(location = it.take(500)) }, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 12.dp), singleLine = true,
                placeholder = { Text(stringResource(when (x.locKind) { "video" -> R.string.bk_video_hint; "phone" -> R.string.bk_phone; else -> R.string.bk_place_ph })) })
        }
        SectionLabel(stringResource(R.string.bk_hosts))
        val modes = listOf("solo" to R.string.bk_solo, "collective" to R.string.bk_collective, "round_robin" to R.string.bk_round_robin)
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
            modes.forEachIndexed { i, (m, label) ->
                SegmentedButton(x.mode == m, { draft = x.copy(mode = m) }, SegmentedButtonDefaults.itemShape(i, modes.size)) { Text(stringResource(label), maxLines = 1) }
            }
        }
        if (x.mode != "solo") {
            Note(stringResource(if (x.mode == "collective") R.string.bk_collective_hint else R.string.bk_rr_hint))
            Grp {
                Fr(title = cvm.myName + " (" + stringResource(R.string.you) + ")", leading = { Avatar(cvm.myName.ifBlank { "?" }, 32) })
                for (h in x.hosts) {
                    GrpDivider()
                    Fr(title = h.second.ifBlank { "?" }, sub = stringResource(hostStatus(h.third)), subColor = if (h.third == "declined") MaterialTheme.colorScheme.error else onSv,
                        leading = { Avatar(h.second.ifBlank { "?" }, 32) }) {
                        IconButton({ draft = x.copy(hosts = x.hosts - h) }) { Ic(ic.x, tint = onSv, description = stringResource(R.string.remove) + ": " + h.second) }
                    }
                }
                GrpDivider()
                Fr(title = stringResource(R.string.bk_add_host), onClick = { adding = true }, leading = { Ic(ic.plus, tint = MaterialTheme.colorScheme.primary) })
            }
            Note(stringResource(R.string.bk_hosts_hint))
        }
        SectionLabel(stringResource(R.string.bk_availability))
        Grp {
            Fr(title = stringResource(R.string.bk_when), sub = stringResource(if (x.hours == null) R.string.bk_when_hint else R.string.bk_own_hours), subColor = onSv, onClick = { BookingNav.open(BookingNav.Free) }) {
                if (x.hours != null) TextButton({ draft = x.copy(hours = null) }) { Text(stringResource(R.string.bk_use_work_hours)) } else Value("")
            }
            GrpDivider()
            PickRow(stringResource(R.string.bk_buffer), x.buffer, (BUFFERS + x.buffer).distinct().sorted(), { res.getString(R.string.bk_min, it) }) { draft = x.copy(buffer = it) }
            GrpDivider()
            PickRow(stringResource(R.string.bk_notice), x.notice, (NOTICES + x.notice).distinct().sorted(), { noticeText(it) }) { draft = x.copy(notice = it) }
            GrpDivider()
            PickRow(stringResource(R.string.bk_horizon), x.horizon, (HORIZONS + x.horizon).distinct().sorted(), { res.getString(R.string.bk_days_ahead, it) }) { draft = x.copy(horizon = it) }
            GrpDivider()
            PickRow(stringResource(R.string.bk_max_per_day), x.maxPerDay, (MAX_PER_DAY + x.maxPerDay).distinct(), { it?.toString() ?: res.getString(R.string.bk_unlimited) }) { draft = x.copy(maxPerDay = it) }
        }
        SectionLabel(stringResource(R.string.bk_confirm))
        Grp {
            Fr(title = stringResource(R.string.bk_approval), sub = stringResource(R.string.bk_approval_hint), subColor = onSv) { Switch(x.approval, { draft = x.copy(approval = it) }) }
            GrpDivider()
            Fr(title = stringResource(R.string.bk_guest_changes)) { Switch(x.guestChanges, { draft = x.copy(guestChanges = it) }) }
            if (x.guestChanges) {
                GrpDivider()
                PickRow(stringResource(R.string.bk_change_until), x.changeNotice, (NOTICES + x.changeNotice).distinct().sorted(), { noticeText(it) }) { draft = x.copy(changeNotice = it) }
            }
        }
        SectionLabel(stringResource(R.string.bk_questions))
        Grp {
            Fr(ic.message, stringResource(R.string.bk_name_email), sub = stringResource(R.string.bk_always), subColor = onSv)
            x.questions.forEachIndexed { i, q ->
                GrpDivider()
                Column(Modifier.padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        OutlinedTextField(q.label, { v -> draft = x.copy(questions = x.questions.toMutableList().also { it[i] = q.copy(label = v.take(200)) }) },
                            Modifier.weight(1f), singleLine = true, label = { Text(stringResource(R.string.bk_question)) }, placeholder = { Text(stringResource(R.string.bk_question_ph)) })
                        IconButton({ draft = x.copy(questions = x.questions.toMutableList().also { it.removeAt(i) }) }) { Ic(ic.trash, tint = onSv, description = stringResource(R.string.remove)) }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CheckLabel(q.required, stringResource(R.string.bk_required)) { v -> draft = x.copy(questions = x.questions.toMutableList().also { it[i] = q.copy(required = v) }) }
                        CheckLabel(q.long, stringResource(R.string.bk_long)) { v -> draft = x.copy(questions = x.questions.toMutableList().also { it[i] = q.copy(long = v) }) }
                    }
                }
            }
            if (x.questions.size < 10) {
                GrpDivider()
                Fr(title = stringResource(R.string.bk_add_question), onClick = { draft = x.copy(questions = x.questions + BookingQuestion(label = "")) }, leading = { Ic(ic.plus, tint = MaterialTheme.colorScheme.primary) })
            }
        }
        SectionLabel(stringResource(R.string.bk_link))
        Grp {
            Fr(title = stringResource(R.string.bk_page_on)) { Switch(x.enabled, { draft = x.copy(enabled = it) }) }
            val t = type
            if (t != null) {
                GrpDivider()
                val link = cvm.bookingLink(t.url)
                Fr(ic.link, link) {}
                Row(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton({ copyLink(ctx, link) }) { Text(stringResource(R.string.bk_copy)) }
                    OutlinedButton({ confirmReplace = true }) { Text(stringResource(R.string.bk_replace)) }
                }
            }
        }
        Note(stringResource(if (type == null) R.string.bk_link_later else R.string.bk_replace_hint))
        if (type != null) Grp { Fr(ic.trash, stringResource(R.string.bk_delete), titleColor = MaterialTheme.colorScheme.error, onClick = { confirmDelete = true }) }
    }
    if (adding) HostSearchDialog(cvm, draft?.hosts.orEmpty().map { it.first }.toSet() + d.userId, { adding = false }) { u ->
        adding = false
        draft = draft?.let { it.copy(hosts = it.hosts + Triple(u.id, u.displayName, "new")) }
    }
    if (confirmDelete) type?.let { t ->
        AlertDialog({ confirmDelete = false }, text = { Text(stringResource(R.string.bk_delete_q, t.title)) }, confirmButton = { TextButton({
            confirmDelete = false
            scope.launch { when (val r = cvm.deleteBookingType(t.id)) { is Result.Ok -> onClose(); is Result.Err -> toast(ctx, bkErr(r.code)) } }
        }) { Text(stringResource(R.string.delete), color = MaterialTheme.colorScheme.error) } }, dismissButton = { TextButton({ confirmDelete = false }) { Text(stringResource(R.string.cancel)) } })
    }
    if (confirmReplace) type?.let { t ->
        AlertDialog({ confirmReplace = false }, text = { Text(stringResource(R.string.bk_replace_q)) }, confirmButton = { TextButton({
            confirmReplace = false
            scope.launch { when (val r = cvm.newBookingCode(t.id)) { is Result.Ok -> { type = r.v; toast(ctx, R.string.bk_link_replaced) }; is Result.Err -> toast(ctx, bkErr(r.code)) } }
        }) { Text(stringResource(R.string.bk_replace)) } }, dismissButton = { TextButton({ confirmReplace = false }) { Text(stringResource(R.string.cancel)) } })
    }
}

@Composable
private fun RowScope.CheckLabel(on: Boolean, label: String, onChange: (Boolean) -> Unit) {
    Row(Modifier.clickable { onChange(!on) }.padding(end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(on, onChange); Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

fun locText(kind: String) = when (kind) { "video" -> R.string.bk_loc_video; "place" -> R.string.bk_loc_place; "phone" -> R.string.bk_loc_phone; else -> R.string.bk_loc_none }
private fun hostStatus(s: String) = when (s) {
    "accepted" -> R.string.bk_host_accepted; "declined" -> R.string.bk_host_declined; "new" -> R.string.bk_host_new; else -> R.string.bk_host_pending
}

@Composable
private fun HostSearchDialog(cvm: CalendarViewModel, have: Set<String>, onDismiss: () -> Unit, onPick: (UserRef) -> Unit) {
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<UserRef>>(emptyList()) }
    LaunchedEffect(q) { if (q.length >= 2) { delay(300); found = cvm.searchUsers(q).filter { it.id !in have } } else found = emptyList() }
    AlertDialog(onDismiss, title = { Text(stringResource(R.string.bk_add_host)) }, text = {
        Column {
            OutlinedTextField(q, { q = it.take(100) }, singleLine = true, label = { Text(stringResource(R.string.search_people)) }, modifier = Modifier.fillMaxWidth())
            found.forEach { u -> TextButton({ onPick(u) }) { Text(u.displayName.ifBlank { "?" }) } }
        }
    }, confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } })
}

// ---------- Žádost o rezervaci (AndroidRezZadost) ----------
@Composable
fun BookingRequestScreen(b: Booking, d: CalData, cvm: CalendarViewModel, onClose: () -> Unit, onOpen: (String) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<String?>(null) }
    var type by remember { mutableStateOf<BookingType?>(null) }
    LaunchedEffect(b.typeId) { (cvm.bookingTypes() as? Result.Ok)?.let { r -> type = r.v.find { it.id == b.typeId } } }
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant
    val pending = b.status == "pending"
    fun act(action: String) {
        if (busy) return
        busy = true
        scope.launch {
            when (val r = cvm.decideBooking(b.id, action)) {
                is Result.Ok -> { toast(ctx, when (action) { "approve" -> R.string.bk_done_approve; "decline" -> R.string.bk_done_decline; "propose" -> R.string.bk_done_propose; else -> R.string.bk_done_cancel }); onClose() }
                is Result.Err -> toast(ctx, bkErr(r.code))
            }
            busy = false
        }
    }
    BkPage(stringResource(if (pending) R.string.bk_request else R.string.bk_booking), onClose) {
        BkCard(wait = pending) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar(b.guestName.ifBlank { "?" }, 40)
                Text(b.guestName, Modifier.weight(1f).padding(start = 12.dp), style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Tag(stringResource(if (pending) R.string.bk_waits_for_you else statusText(b.status)), wait = pending)
            }
            Row(verticalAlignment = Alignment.CenterVertically) { Ic(ic.cal, tint = onSv, size = 18.dp); Spacer(Modifier.width(8.dp)); Text(bkWhen(ctx, b.start, b.end)) }
            type?.takeIf { it.locationKind != "none" }?.let { t ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Ic(when (t.locationKind) { "video" -> R.drawable.ic_video; "phone" -> R.drawable.ic_device_mobile; else -> R.drawable.ic_map_pin }, tint = onSv, size = 18.dp)
                    Spacer(Modifier.width(8.dp)); Text(if (t.locationKind == "video") stringResource(R.string.bk_loc_video) else t.location.orEmpty())
                }
            }
            if (b.guestTz.isNotEmpty() && b.guestTz != ZoneId.systemDefault().id) Row(verticalAlignment = Alignment.CenterVertically) {
                Ic(R.drawable.ic_world, tint = onSv, size = 18.dp); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.bk_guest_tz, b.guestTz))
            }
            Spacer(Modifier.size(4.dp))
            Text(stringResource(R.string.bk_email), style = MaterialTheme.typography.labelMedium, color = onSv)
            Text(b.guestEmail)
            for (a in b.answers) {
                Text(a.label, style = MaterialTheme.typography.labelMedium, color = onSv)
                Text(a.answer)
            }
        }
        Note("${b.typeTitle} · " + stringResource(if (pending) R.string.bk_request_hint else R.string.bk_booking_hint), Modifier.padding(top = 8.dp))
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (pending) {
                Button({ act("approve") }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !busy) { Text(stringResource(R.string.bk_approve)) }
                OutlinedButton({ confirm = "propose" }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !busy) { Text(stringResource(R.string.bk_propose)) }
                TextButton({ confirm = "decline" }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !busy, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) {
                    Text(stringResource(R.string.bk_decline))
                }
            } else if (b.status == "confirmed") {
                b.eventId?.let { e -> OutlinedButton({ onOpen("event:$e@") }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text(stringResource(R.string.bk_open_event)) } }
                TextButton({ confirm = "cancel" }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !busy, colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) {
                    Text(stringResource(R.string.bk_cancel_meeting))
                }
            }
        }
    }
    confirm?.let { action ->
        val text = when (action) {
            "decline" -> stringResource(R.string.bk_decline_q, b.guestName)
            "propose" -> stringResource(R.string.bk_propose_q, b.guestName)
            else -> stringResource(R.string.bk_cancel_q, b.guestName)
        }
        AlertDialog({ confirm = null }, text = { Text(text) }, confirmButton = { TextButton({ confirm = null; act(action) }) {
            Text(stringResource(when (action) { "decline" -> R.string.bk_refuse; "propose" -> R.string.bk_send; else -> R.string.bk_cancel_meeting }),
                color = if (action == "propose") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error)
        } }, dismissButton = { TextButton({ confirm = null }) { Text(stringResource(R.string.cancel)) } })
    }
}
