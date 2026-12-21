package cz.remio.android.ui

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.CalData
import cz.remio.android.CalendarViewModel
import cz.remio.android.R
import cz.remio.core.calendar.CalendarT
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.Role
import cz.remio.core.model.Task
import cz.remio.core.net.CalMemberDto
import cz.remio.core.net.IcsFeed
import cz.remio.core.net.ImportPreview
import cz.remio.core.net.UserRef
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

private val ROLES = listOf("write" to R.string.cal_role_can_edit, "read" to R.string.cal_role_can_view, "busy" to R.string.cal_role_can_busy)
private fun roleLabel(role: String) = when (role) { "owner" -> R.string.cal_role_owner; "write" -> R.string.cal_role_write; "busy" -> R.string.cal_role_busy; else -> R.string.cal_role_read }
private fun shortTime(iso: String?): String? = iso?.let { s ->
    runCatching { Instant.parse(s).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)) }.getOrNull()
}

/**
 * Sharing and settings of a calendar (D-091, D-092, D-093): its people and their roles, the user's own notices and
 * default alerts, and for the owner the secret ICS link. The people and the link go over REST, the rest through sync.
 */
@Composable
fun CalShareScreen(calId: String, onBack: () -> Unit, cvm: CalendarViewModel = hiltViewModel()) {
    val ctx = LocalContext.current
    val res = androidx.compose.ui.platform.LocalResources.current
    val scheme = MaterialTheme.colorScheme
    val d = cvm.data.collectAsStateWithLifecycle().value
    val c = d?.calMap?.get(calId)
    val scope = rememberCoroutineScope()
    var reload by remember { mutableIntStateOf(0) }
    var members by remember { mutableStateOf<List<CalMemberDto>?>(null) }
    var adding by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var alarmPick by remember { mutableStateOf<Boolean?>(null) } // all-day?
    val owner = c?.role == Role.OWNER
    LaunchedEffect(calId, reload, c != null) { if (c != null) members = cvm.members(c) }
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.cal_sharing_settings), Modifier.weight(1f).padding(start = 4.dp), style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (d == null || c == null) return@Column
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).navigationBarsPadding()) {
            Row(Modifier.padding(start = 24.dp, end = 16.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(14.dp).clip(CircleShape).background(calColor(c.color)))
                Spacer(Modifier.width(12.dp))
                Text(c.name, style = MaterialTheme.typography.headlineSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }

            SectionLabel(stringResource(R.string.cal_people), height = 32.dp, bottom = 4.dp)
            Grp {
                members?.forEachIndexed { i, m ->
                    if (i > 0) GrpDivider()
                    MemberRow(m, m.userId == d.userId, owner && m.role != "owner",
                        onRole = { r -> scope.launch { if (cvm.setRole(c, m.userId, r)) reload++ } },
                        onRemove = { scope.launch { if (cvm.removeMember(c, m.userId)) reload++ } })
                }
                if (owner) {
                    if (!members.isNullOrEmpty()) GrpDivider()
                    Fr(ic.plus, stringResource(R.string.cal_add_person), onClick = { adding = true }, leading = { Ic(ic.plus, tint = scheme.primary) })
                }
            }
            Note(stringResource(R.string.cal_role_note))
            if (!owner) Box(Modifier.padding(horizontal = 16.dp).padding(bottom = 12.dp).fillMaxWidth()) {
                OutlinedButton({ leaving = true }, Modifier.fillMaxWidth().height(48.dp)) {
                    Ic(R.drawable.ic_logout, size = 18.dp, tint = scheme.error); Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.cal_leave), color = scheme.error)
                }
            }

            SectionLabel(stringResource(R.string.cal_my_settings), height = 32.dp, bottom = 4.dp)
            Grp {
                Fr(ic.bell, stringResource(R.string.cal_notify_changes), sub = stringResource(R.string.cal_notify_note), subColor = scheme.onSurfaceVariant) { Switch(c.notifyChanges, { cvm.setNotify(c, it) }) }
                GrpDivider()
                Fr(ic.alarm, stringResource(R.string.cal_default_timed), onClick = { alarmPick = false }) {
                    Value(c.defaultAlarms.timed.firstOrNull()?.let { alarmLabel(ctx, it, false) } ?: stringResource(R.string.cal_none))
                }
                GrpDivider()
                Fr(ic.alarm, stringResource(R.string.cal_default_all_day), onClick = { alarmPick = true }) {
                    Value(c.defaultAlarms.allDay.firstOrNull()?.let { alarmLabel(ctx, it, true) } ?: stringResource(R.string.cal_none))
                }
            }
            Note(stringResource(R.string.cal_defaults_note))

            SourceSection(c, cvm, onGone = onBack)
            if (owner) IcsSection(c, cvm)
            Spacer(Modifier.height(24.dp))
        }
    }

    if (adding && c != null) AddPersonDialog(cvm, members.orEmpty().map { it.userId }.toSet(), { adding = false }) { u, role ->
        adding = false
        scope.launch { if (cvm.invite(c, u.id, role)) reload++ }
    }
    if (leaving && c != null && d != null) AlertDialog(
        { leaving = false }, title = { Text(stringResource(R.string.cal_leave_title, c.name)) }, text = { Text(stringResource(R.string.cal_leave_text)) },
        confirmButton = {
            TextButton({
                leaving = false
                scope.launch {
                    if (cvm.removeMember(c, d.userId)) { Toast.makeText(ctx, res.getString(R.string.cal_left, c.name), Toast.LENGTH_SHORT).show(); onBack() }
                }
            }) { Text(stringResource(R.string.leave), color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = { TextButton({ leaving = false }) { Text(stringResource(R.string.cancel)) } },
    )
    alarmPick?.let { allDay ->
        val options = listOf<Int?>(null) + if (allDay) ALL_DAY_ALARMS else TIMED_ALARMS
        AlertDialog(
            { alarmPick = null }, title = { Text(stringResource(if (allDay) R.string.cal_default_all_day else R.string.cal_default_timed)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    val cur = if (allDay) c?.defaultAlarms?.allDay?.firstOrNull() else c?.defaultAlarms?.timed?.firstOrNull()
                    for (o in options) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { c?.let { cvm.setDefaultAlarm(it, allDay, o) }; alarmPick = null }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(o == cur, null)
                        Text(o?.let { alarmLabel(ctx, it, allDay) } ?: stringResource(R.string.cal_none), Modifier.padding(start = 8.dp))
                    }
                }
            },
            confirmButton = {}, dismissButton = { TextButton({ alarmPick = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

@Composable
private fun MemberRow(m: CalMemberDto, me: Boolean, manage: Boolean, onRole: (String) -> Unit, onRemove: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val name = m.displayName?.takeIf { it.isNotBlank() } ?: "?"
    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(name, 32)
        Column(Modifier.weight(1f).padding(start = 16.dp)) {
            Text(if (me) "$name (${stringResource(R.string.you)})" else name, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(stringResource(roleLabel(m.role)), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (manage) Box {
            IconButton({ menu = true }) { Ic(ic.dots, description = stringResource(R.string.more)) }
            DropdownMenu(menu, { menu = false }) {
                for ((r, label) in ROLES) DropdownMenuItem(
                    { Text(stringResource(label)) }, { menu = false; if (r != m.role) onRole(r) },
                    leadingIcon = { if (r == m.role) Ic(ic.check) else Spacer(Modifier.size(24.dp)) },
                )
                DropdownMenuItem({ Text(stringResource(R.string.remove), color = MaterialTheme.colorScheme.error) }, { menu = false; onRemove() }, leadingIcon = { Ic(ic.trash, tint = MaterialTheme.colorScheme.error) })
            }
        }
    }
}

/** Finds people on this server by name; the role is chosen before inviting, "can view" first. */
@Composable
private fun AddPersonDialog(cvm: CalendarViewModel, have: Set<String>, onDismiss: () -> Unit, onPick: (UserRef, String) -> Unit) {
    var q by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("read") }
    var found by remember { mutableStateOf<List<UserRef>>(emptyList()) }
    LaunchedEffect(q) { if (q.length >= 2) { delay(300); found = cvm.searchUsers(q).filter { it.id !in have } } else found = emptyList() }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.cal_add_person)) },
        text = {
            Column {
                OutlinedTextField(q, { q = it }, singleLine = true, label = { Text(stringResource(R.string.search_people)) }, modifier = Modifier.fillMaxWidth())
                for ((r, label) in ROLES) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { role = r }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(role == r, null); Text(stringResource(label), Modifier.padding(start = 8.dp))
                }
                found.forEach { u -> TextButton({ onPick(u, role) }) { Text(u.displayName.ifBlank { "?" }) } }
            }
        },
        confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/**
 * The secret ICS link (D-093): the address is shown once, right after it is made or replaced; replacing and turning
 * off ask first, since apps using the old address stop updating (D-103).
 */
@Composable
private fun IcsSection(c: CalendarT, cvm: CalendarViewModel) {
    val ctx = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var feed by remember { mutableStateOf<IcsFeed?>(null) }
    var fresh by remember { mutableStateOf<IcsFeed?>(null) }
    var ask by remember { mutableStateOf<String?>(null) } // "replace" | "off" | "detail"
    LaunchedEffect(c.id) { feed = cvm.icsFeed(c) }
    val f = feed ?: return
    SectionLabel(stringResource(R.string.cal_ics), height = 32.dp, bottom = 4.dp)
    if (!f.available) { Note(stringResource(R.string.cal_ics_disabled)); return }
    Grp {
        if (!f.enabled) Fr(ic.link, stringResource(R.string.cal_ics_create), onClick = {
            scope.launch { cvm.issueIcs(c, "full")?.let { fresh = it; feed = it } }
        }, leading = { Ic(ic.link, tint = scheme.primary) })
        else {
            Fr(ic.eye, stringResource(R.string.cal_ics_detail), sub = listOfNotNull(
                shortTime(f.createdAt)?.let { stringResource(R.string.cal_ics_active, it) },
                shortTime(f.fetchedAt)?.let { stringResource(R.string.cal_ics_fetched, it) } ?: stringResource(R.string.cal_ics_never),
            ).joinToString(" · "), subColor = scheme.onSurfaceVariant, onClick = { ask = "detail" }) {
                Value(stringResource(if (f.detail == "busy") R.string.cal_ics_busy else R.string.cal_ics_full))
            }
            fresh?.url?.let { url ->
                GrpDivider()
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SelectionContainer { Text(url, style = MaterialTheme.typography.bodySmall, modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(scheme.surfaceContainerHighest).padding(8.dp)) }
                    Text(stringResource(R.string.cal_ics_once), style = MaterialTheme.typography.bodySmall, color = scheme.tertiary)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), onClick = {
                            val cm = ctx.getSystemService(android.content.ClipboardManager::class.java)
                            cm.setPrimaryClip(ClipData.newPlainText("ics", url).apply {
                                description.extras = android.os.PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
                            })
                            Toast.makeText(ctx, R.string.cal_ics_copied, Toast.LENGTH_SHORT).show()
                        }) { Ic(ic.copy, size = 18.dp); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.cal_ics_copy)) }
                        fresh?.webcalUrl?.let { w ->
                            OutlinedButton({ runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(w))) } }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text(stringResource(R.string.cal_ics_webcal), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                }
            }
            GrpDivider()
            Fr(ic.repeat, stringResource(R.string.cal_ics_replace), onClick = { ask = "replace" })
            GrpDivider()
            Fr(ic.x, stringResource(R.string.cal_ics_off), titleColor = scheme.error, onClick = { ask = "off" })
        }
    }
    Note(stringResource(R.string.cal_ics_note))
    when (ask) {
        "replace" -> AlertDialog(
            { ask = null }, title = { Text(stringResource(R.string.cal_ics_replace_title)) }, text = { Text(stringResource(R.string.cal_ics_replace_text)) },
            confirmButton = { TextButton({ ask = null; scope.launch { cvm.issueIcs(c, f.detail ?: "full")?.let { fresh = it; feed = it } } }) { Text(stringResource(R.string.cal_ics_replace)) } },
            dismissButton = { TextButton({ ask = null }) { Text(stringResource(R.string.cancel)) } },
        )
        "off" -> AlertDialog(
            { ask = null }, title = { Text(stringResource(R.string.cal_ics_off_title)) }, text = { Text(stringResource(R.string.cal_ics_off_text)) },
            confirmButton = { TextButton({ ask = null; scope.launch { if (cvm.deleteIcs(c)) { fresh = null; feed = cvm.icsFeed(c) } } }) { Text(stringResource(R.string.cal_ics_off), color = scheme.error) } },
            dismissButton = { TextButton({ ask = null }) { Text(stringResource(R.string.cancel)) } },
        )
        "detail" -> AlertDialog(
            { ask = null }, title = { Text(stringResource(R.string.cal_ics_detail)) },
            text = {
                Column {
                    for ((v, label) in listOf("full" to R.string.cal_ics_full, "busy" to R.string.cal_ics_busy)) Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable {
                            ask = null
                            if (v != f.detail) scope.launch { cvm.patchIcs(c, v)?.let { feed = it.copy(url = null) } }
                        }, verticalAlignment = Alignment.CenterVertically,
                    ) { RadioButton(f.detail == v, null); Text(stringResource(label), Modifier.padding(start = 8.dp)) }
                }
            },
            confirmButton = {}, dismissButton = { TextButton({ ask = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

// ---- import (D-093) ----

private const val MAX_ICS = 5 * 1024 * 1024

/** The panel's "Import .ics": the system picker, then the preview sheet. */
/** Reads at most [limit] bytes: `InputStream.readNBytes` needs API 33, minSdk is 31. */
private fun java.io.InputStream.readUpTo(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buf = ByteArray(64 * 1024)
    while (out.size() < limit) {
        val n = read(buf, 0, minOf(buf.size, limit - out.size()))
        if (n < 0) break
        out.write(buf, 0, n)
    }
    return out.toByteArray()
}

@Composable
fun rememberIcsPicker(cvm: CalendarViewModel): () -> Unit {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val r = withContext(Dispatchers.IO) {
                runCatching {
                    ctx.contentResolver.openInputStream(uri)!!.use { s ->
                        val bytes = s.readUpTo(MAX_ICS + 1)
                        if (bytes.size > MAX_ICS) null else String(bytes, Charsets.UTF_8)
                    }
                }
            }
            val text = r.getOrNull()
            when {
                r.isFailure -> Toast.makeText(ctx, R.string.cal_import_bad, Toast.LENGTH_SHORT).show()
                text == null -> Toast.makeText(ctx, R.string.cal_import_large, Toast.LENGTH_SHORT).show()
                else -> cvm.importing.value = CalendarViewModel.Pending(uri.lastPathSegment.orEmpty(), text)
            }
        }
    }
    return { pick.launch(arrayOf("text/calendar", "text/x-vcalendar", "application/ics", "application/octet-stream", "text/plain")) }
}

/** Calendars an import can go to: the user's own local ones they may write to. */
private fun importTargets(d: CalData) = d.calendars.filter { it.canEdit && (it.kind == "local" || it.kind == "default") }

/** Preview of a picked file: what is new, changed and the same, warnings, the calendar to import into. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ImportSheet(cvm: CalendarViewModel, notify: (String, () -> Unit) -> Unit) {
    val p = cvm.importing.collectAsStateWithLifecycle().value ?: return
    val d = cvm.data.collectAsStateWithLifecycle().value ?: return
    val ctx = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val targets = importTargets(d)
    var target by remember(p) { mutableStateOf((d.defaultCalendar?.takeIf { it in targets } ?: targets.firstOrNull())?.id) }
    var preview by remember(p) { mutableStateOf<ImportPreview?>(null) }
    var busy by remember(p) { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    LaunchedEffect(p, target) { preview = null; target?.let { preview = cvm.importPreview(it, p.ics) } }
    ModalBottomSheet({ cvm.importing.value = null }) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 24.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.cal_import_title), style = MaterialTheme.typography.titleLarge)
            if (targets.isEmpty()) { Text(stringResource(R.string.cal_no_writable), color = scheme.onSurfaceVariant); return@Column }
            Text(stringResource(R.string.cal_import_into), style = MaterialTheme.typography.labelLarge, color = scheme.onSurfaceVariant)
            Box {
                val cur = d.calMap[target]
                OutlinedButton({ menu = true }, Modifier.fillMaxWidth().height(48.dp)) {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(cur?.color)))
                    Spacer(Modifier.width(12.dp))
                    Text(cur?.name.orEmpty(), Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Ic(ic.chevronDown, size = 18.dp)
                }
                DropdownMenu(menu, { menu = false }) {
                    for (c in targets) DropdownMenuItem({ Text(c.name) }, { menu = false; target = c.id }, leadingIcon = { Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(c.color))) })
                }
            }
            val pv = preview
            if (pv == null) Text("…", color = scheme.onSurfaceVariant)
            else {
                Text(stringResource(R.string.cal_import_counts, pv.counts.new, pv.counts.changed, pv.counts.same), style = MaterialTheme.typography.titleMedium)
                for (it in pv.items.filter { it.status != "same" }.take(8)) Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(it.title.ifBlank { stringResource(R.string.cal_untitled) }, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(it.start.replace("T", " "), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                }
                if (pv.warnings.isNotEmpty()) {
                    Text(stringResource(R.string.cal_import_warnings), style = MaterialTheme.typography.labelLarge, color = scheme.tertiary, modifier = Modifier.padding(top = 8.dp))
                    for (w in pv.warnings.take(5)) Text(w.message, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                    if (pv.warnings.size > 5) Text(stringResource(R.string.cal_import_more, pv.warnings.size - 5), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                }
                val n = pv.counts.new + pv.counts.changed
                if (n == 0) Text(stringResource(R.string.cal_import_nothing), color = scheme.onSurfaceVariant)
                Spacer(Modifier.height(8.dp))
                Button({
                    val cal = target ?: return@Button
                    busy = true
                    scope.launch {
                        val r = cvm.importIcs(cal, p.ics)
                        busy = false
                        if (r != null) {
                            cvm.importing.value = null
                            val total = r.counts.new + r.counts.changed
                            val id = r.importId
                            notify(ctx.resources.getQuantityString(R.plurals.cal_imported, total, total)) { if (id != null) cvm.undoImport(cal, id) }
                        }
                    }
                }, Modifier.fillMaxWidth().height(48.dp), enabled = n > 0 && !busy) { Text(stringResource(R.string.cal_import_do)) }
            }
            TextButton({ cvm.importing.value = null }, Modifier.fillMaxWidth().height(48.dp)) { Text(stringResource(R.string.cancel)) }
        }
    }
}

// ---- converting and links (D-095) ----

/** In a task's detail: the events it is linked to, and making one from it. */
@Composable
fun TaskCalendarLinks(t: Task, onOpen: (String) -> Unit, cvm: CalendarViewModel = hiltViewModel()) {
    val d = cvm.data.collectAsStateWithLifecycle().value ?: return
    val ctx = LocalContext.current
    val linked = d.linked("task", t.id)
    SectionLabel(stringResource(R.string.cal_section), height = 32.dp, bottom = 4.dp)
    Grp {
        for (l in linked) {
            val ev = d.events.find { it.id == l.id } ?: continue
            val cal = d.calMap[ev.listId]
            Fr(ic.cal, cz.remio.core.calendar.toEvent(ev).title.ifBlank { stringResource(R.string.cal_untitled) }, sub = cal?.name, subColor = MaterialTheme.colorScheme.onSurfaceVariant, onClick = { onOpen("event:${l.id}@") })
            GrpDivider()
        }
        Fr(R.drawable.ic_calendar_plus, stringResource(R.string.cal_create_event), onClick = {
            val dest = cvm.convertTaskToEvent(t)
            if (dest == null) Toast.makeText(ctx, R.string.cal_no_writable, Toast.LENGTH_SHORT).show() else onOpen(dest)
        }, leading = { Ic(R.drawable.ic_calendar_plus, tint = MaterialTheme.colorScheme.primary) })
    }
}

/** In an event's detail: the tasks it is linked to, and making one from it into a chosen list. */
@Composable
fun EventTaskLinks(o: Occ, d: CalData, cvm: CalendarViewModel, onOpen: (String) -> Unit, notify: (String, () -> Unit) -> Unit) {
    var pick by remember { mutableStateOf(false) }
    val linked = d.linked("event", o.master.id)
    if (d.lists.isEmpty() && linked.isEmpty()) return
    Grp {
        for (l in linked) {
            val t = d.tasks.find { it.id == l.id } ?: continue
            val list = d.lists.find { it.id == t.listId }
            Fr(ic.check, t.title.ifBlank { stringResource(R.string.cal_untitled) }, sub = list?.name?.let { stringResource(R.string.cal_task_in, it) }, subColor = MaterialTheme.colorScheme.onSurfaceVariant, onClick = { onOpen("caltask:${t.id}") })
            GrpDivider()
        }
        if (d.lists.isNotEmpty()) Fr(R.drawable.ic_list_check, stringResource(R.string.cal_create_task), onClick = { pick = true },
            leading = { Ic(R.drawable.ic_list_check, tint = MaterialTheme.colorScheme.primary) })
    }
    val created = stringResource(R.string.cal_task_created)
    if (pick) AlertDialog(
        { pick = false }, title = { Text(stringResource(R.string.cal_pick_list)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                for (l in d.lists) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable {
                    pick = false
                    val undo = cvm.convertEventToTask(o, l)
                    notify(created.replace("%s", l.name), undo)
                }, verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(parseColor(l.color, MaterialTheme.colorScheme.primary)))
                    Text(l.name, Modifier.padding(start = 16.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        },
        confirmButton = {}, dismissButton = { TextButton({ pick = false }) { Text(stringResource(R.string.cancel)) } },
    )
}
