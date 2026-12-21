package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import cz.remio.android.CalData
import cz.remio.android.CalendarViewModel
import cz.remio.android.CalendarViewModel.Result
import cz.remio.android.R
import cz.remio.core.calendar.CalendarT
import cz.remio.core.calendar.Occ
import cz.remio.core.calendar.Response
import cz.remio.core.calendar.Role
import cz.remio.core.net.Attendees
import cz.remio.core.net.CalDavAccount
import cz.remio.core.net.CalDavRemote
import cz.remio.core.net.CalDavState
import cz.remio.core.net.Region
import cz.remio.core.net.Subscription
import cz.remio.core.net.UserRef
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** Calendars from outside (D-093, D-104) and invitations (D-091): what stage 2 adds to the calendar screens. */

enum class AddKind { SUBSCRIPTION, HOLIDAYS, CALDAV }

/** The icon of a calendar's kind, or null for a calendar made in remio. */
fun kindIcon(kind: String): Int? = when (kind) {
    "subscription" -> R.drawable.ic_rss
    "holidays" -> R.drawable.ic_world
    "caldav" -> R.drawable.ic_server
    else -> null
}

/** One sentence for an error code of the subscription, holiday and CalDAV endpoints (and a calendar's `sync_error`). */
fun calErrText(code: String?): Int = when (code?.removePrefix("caldav_")?.removePrefix("feed_")) {
    "invalid_url" -> R.string.cal_err_invalid_url
    "not_public" -> R.string.cal_err_not_public
    "timeout" -> R.string.cal_err_timeout
    "network" -> R.string.cal_err_network
    "http" -> R.string.cal_err_http
    "too_large" -> R.string.cal_err_too_large
    "not_ics" -> R.string.cal_err_not_ics
    "external_disabled" -> R.string.cal_err_external_disabled
    "subscription_limit" -> R.string.cal_err_subscription_limit
    "holidays_exists" -> R.string.cal_err_holidays_exists
    "holidays_limit" -> R.string.cal_err_holidays_limit
    "auth" -> R.string.cal_err_auth
    "forbidden" -> R.string.cal_err_forbidden
    "not_found" -> R.string.cal_err_not_found
    "not_caldav" -> R.string.cal_err_not_caldav
    "invalid_data" -> R.string.cal_err_invalid_data
    "limit" -> R.string.cal_err_limit
    "exists" -> R.string.cal_err_exists
    "connected" -> R.string.cal_err_connected
    "offline" -> R.string.cal_offline_action
    else -> R.string.err_generic
}

private fun whenText(iso: String?): String? = iso?.let { s ->
    runCatching { Instant.parse(s).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)) }.getOrNull()
}

/**
 * Adding a calendar from outside: an address to subscribe to, the holidays of a country, or a CalDAV account (sign in
 * with an app password, then choose its calendars). [onAdded] gets the new calendar, to open its settings.
 */
@Composable
fun AddCalendarDialog(kind: AddKind, cvm: CalendarViewModel, onDismiss: () -> Unit, onAdded: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<Int?>(null) }
    var url by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var user by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var regions by remember { mutableStateOf<List<Region>?>(null) }
    var region by remember { mutableStateOf<String?>(null) }
    var accounts by remember { mutableStateOf<List<CalDavAccount>>(emptyList()) }
    var account by remember { mutableStateOf<CalDavAccount?>(null) }
    var chosen by remember { mutableStateOf(setOf<String>()) }
    LaunchedEffect(kind) {
        when (kind) {
            AddKind.HOLIDAYS -> when (val r = cvm.holidayRegions()) {
                is Result.Ok -> {
                    regions = r.v
                    val guess = java.util.Locale.getDefault().country.uppercase()
                    region = r.v.find { it.code.uppercase() == guess }?.code ?: r.v.firstOrNull()?.code
                }
                is Result.Err -> { regions = emptyList(); error = calErrText(r.code) }
            }
            AddKind.CALDAV -> (cvm.caldavAccounts() as? Result.Ok)?.let { accounts = it.v }
            else -> {}
        }
    }
    fun pick(a: CalDavAccount, remote: List<CalDavRemote>) { account = a.copy(remote = remote); chosen = remote.filter { !it.connected }.map { it.url }.toSet() }
    fun <T> run(block: suspend () -> Result<T>, ok: (T) -> Unit) {
        busy = true; error = null
        scope.launch {
            when (val r = block()) { is Result.Ok -> ok(r.v); is Result.Err -> error = calErrText(r.code) }
            busy = false
        }
    }
    val title = when (kind) { AddKind.SUBSCRIPTION -> R.string.cal_add_sub; AddKind.HOLIDAYS -> R.string.cal_add_holidays; AddKind.CALDAV -> R.string.cal_add_caldav }
    val acc = account
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(stringResource(title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                when {
                    kind == AddKind.SUBSCRIPTION -> {
                        Text(stringResource(R.string.cal_sub_hint), style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(url, { url = it.take(2048) }, label = { Text(stringResource(R.string.cal_sub_url)) }, placeholder = { Text("https://… / webcal://…") },
                            singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(name, { name = it.take(200) }, label = { Text(stringResource(R.string.cal_name)) }, placeholder = { Text(stringResource(R.string.cal_sub_name_auto)) },
                            singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    kind == AddKind.HOLIDAYS -> {
                        Text(stringResource(R.string.cal_holidays_hint), style = MaterialTheme.typography.bodyMedium)
                        if (regions == null) CircularProgressIndicator(Modifier.size(24.dp))
                        for (r in regions.orEmpty()) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { region = r.code }, verticalAlignment = Alignment.CenterVertically) {
                            androidx.compose.material3.RadioButton(region == r.code, null)
                            Text(r.name, Modifier.padding(start = 8.dp))
                        }
                    }
                    acc != null -> {
                        Text(stringResource(R.string.cal_caldav_choose, acc.host), style = MaterialTheme.typography.bodyMedium)
                        if (acc.remote.isEmpty()) Text(stringResource(R.string.cal_caldav_none), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        for (r in acc.remote) Row(
                            Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = !r.connected) { chosen = if (r.url in chosen) chosen - r.url else chosen + r.url },
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(r.connected || r.url in chosen, null, enabled = !r.connected)
                            Box(Modifier.padding(start = 8.dp).size(12.dp).clip(CircleShape).background(calColor(r.color)))
                            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                                Text(r.name.ifBlank { "—" }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                if (r.connected) Text(stringResource(R.string.cal_caldav_connected), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                else if (r.readOnly) Text(stringResource(R.string.cal_role_read), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    else -> {
                        if (accounts.isNotEmpty()) {
                            for (a in accounts) Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = !busy) { run({ cvm.caldavRemote(a.id) }) { pick(a, it) } }, verticalAlignment = Alignment.CenterVertically) {
                                Ic(R.drawable.ic_server, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                Column(Modifier.padding(start = 16.dp)) { Text(a.username); Text(a.host, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            }
                            Text(stringResource(R.string.cal_caldav_other), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(stringResource(R.string.cal_caldav_hint), style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(url, { url = it.take(2048) }, label = { Text(stringResource(R.string.cal_caldav_server)) }, placeholder = { Text("https://cloud.example.com") },
                            singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(user, { user = it.take(500) }, label = { Text(stringResource(R.string.cal_caldav_user)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(password, { password = it.take(1000) }, label = { Text(stringResource(R.string.cal_caldav_password)) }, singleLine = true,
                            visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                        Text(stringResource(R.string.cal_caldav_pw_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                error?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
            }
        },
        confirmButton = {
            when {
                kind == AddKind.SUBSCRIPTION -> TextButton({ run({ cvm.subscribe(url.trim(), name.trim().ifEmpty { null }) }) { onAdded(it.calendarId) } }, enabled = !busy && url.isNotBlank()) {
                    Text(stringResource(if (busy) R.string.cal_sub_loading else R.string.cal_subscribe))
                }
                kind == AddKind.HOLIDAYS -> TextButton({ region?.let { r -> run({ cvm.addHolidays(r) }) { onAdded(it.calendarId) } } }, enabled = !busy && region != null) {
                    Text(stringResource(R.string.add))
                }
                acc != null -> TextButton({ run({ cvm.caldavConnect(acc.id, acc.remote.filter { it.url in chosen }) }) { if (it.isNotEmpty()) onAdded(it) else onDismiss() } }, enabled = !busy && chosen.isNotEmpty()) {
                    Text(stringResource(R.string.cal_caldav_connect, chosen.size))
                }
                else -> TextButton({
                    val pw = password
                    password = "" // never kept on screen longer than the request (D-100)
                    run({ cvm.caldavSignIn(url.trim(), user.trim(), pw) }) { pick(it, it.remote) }
                }, enabled = !busy && url.isNotBlank() && user.isNotBlank() && password.isNotEmpty()) {
                    Text(stringResource(if (busy) R.string.cal_sub_loading else R.string.cal_caldav_sign_in))
                }
            }
        },
        dismissButton = { TextButton(onDismiss, enabled = !busy) { Text(stringResource(R.string.cancel)) } },
    )
}

private val INTERVALS = listOf(15, 30, 60, 180, 360, 720, 1440)

@Composable
private fun intervalText(m: Int): String = when {
    m < 60 -> stringResource(R.string.cal_every_min, m)
    m < 1440 -> androidx.compose.ui.res.pluralStringResource(R.plurals.cal_every_hours, m / 60, m / 60)
    else -> stringResource(R.string.cal_every_day)
}

/**
 * Where a calendar's events come from (settings of a subscription, holidays or CalDAV calendar): address, interval,
 * last sync, error, Refresh or Sync now; for CalDAV also changes waiting to be sent, a new password and Disconnect.
 */
@Composable
fun SourceSection(c: CalendarT, cvm: CalendarViewModel, onGone: () -> Unit) {
    if (c.kind != "subscription" && c.kind != "holidays" && c.kind != "caldav") return
    val scheme = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val owner = c.role == Role.OWNER
    var sub by remember { mutableStateOf<Subscription?>(null) }
    var dav by remember { mutableStateOf<CalDavState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<Int?>(null) }
    var interval by remember { mutableStateOf(false) }
    var newPw by remember { mutableStateOf("") }
    var disconnect by remember { mutableStateOf(false) }
    LaunchedEffect(c.id, c.syncedAt, c.syncError) {
        when (c.kind) {
            "subscription" -> (cvm.subscription(c) as? Result.Ok)?.let { sub = it.v }
            "caldav" -> (cvm.caldavState(c) as? Result.Ok)?.let { dav = it.v }
        }
    }
    fun act(block: suspend () -> Result<*>) {
        busy = true; error = null
        scope.launch {
            (block() as? Result.Err)?.let { error = calErrText(it.code) }
            if (c.kind == "caldav") (cvm.caldavState(c) as? Result.Ok)?.let { dav = it.v }
            busy = false
        }
    }
    SectionLabel(stringResource(R.string.cal_source), height = 32.dp, bottom = 4.dp)
    Grp {
        when (c.kind) {
            "holidays" -> Fr(R.drawable.ic_world, stringResource(R.string.cal_kind_holidays), sub = stringResource(R.string.cal_holidays_source), subColor = scheme.onSurfaceVariant)
            "subscription" -> {
                Fr(R.drawable.ic_rss, sub?.url ?: stringResource(R.string.cal_kind_sub), sub = whenText(sub?.fetchedAt ?: c.syncedAt)?.let { stringResource(R.string.cal_last_sync, it) }, subColor = scheme.onSurfaceVariant)
                if (owner && sub != null) {
                    GrpDivider()
                    Box {
                        Fr(ic.refresh, stringResource(R.string.cal_refresh_every), onClick = { interval = true }) { Value(intervalText(sub!!.refreshMin)) }
                        DropdownMenu(interval, { interval = false }) {
                            for (m in INTERVALS.filter { it >= sub!!.refreshMinMin || it == sub!!.refreshMin }) DropdownMenuItem({ Text(intervalText(m)) }, {
                                interval = false
                                scope.launch { (cvm.setSubscription(c, m) as? Result.Ok)?.let { sub = it.v } }
                            }, leadingIcon = { if (m == sub!!.refreshMin) Ic(ic.check) else Spacer(Modifier.size(24.dp)) })
                        }
                    }
                }
            }
            "caldav" -> {
                Fr(R.drawable.ic_server, dav?.host?.let { stringResource(R.string.cal_caldav_source, it) } ?: stringResource(R.string.cal_kind_caldav),
                    sub = whenText(dav?.syncedAt ?: c.syncedAt)?.let { stringResource(R.string.cal_last_sync, it) }, subColor = scheme.onSurfaceVariant)
                dav?.pending?.takeIf { it > 0 }?.let { GrpDivider(); Fr(ic.upload, stringResource(R.string.cal_pending, it)) }
            }
        }
        c.syncError?.let { GrpDivider(); Fr(ic.alert, stringResource(calErrText(it)), titleColor = scheme.error) }
        if (c.kind == "caldav" && c.syncError == "auth" && dav?.accountId != null) {
            GrpDivider()
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(newPw, { newPw = it.take(1000) }, Modifier.weight(1f), label = { Text(stringResource(R.string.cal_caldav_new_pw)) }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
                TextButton({ val pw = newPw; newPw = ""; act { cvm.caldavPassword(dav!!.accountId!!, pw) } }, enabled = !busy && newPw.isNotEmpty()) { Text(stringResource(R.string.save)) }
            }
        }
        if (c.kind != "holidays" && (owner || (c.kind == "caldav" && c.role == Role.WRITE))) {
            GrpDivider()
            Fr(ic.refresh, stringResource(if (c.kind == "caldav") R.string.cal_sync_now else R.string.cal_refresh_now), onClick = if (busy) null else ({
                act { if (c.kind == "caldav") cvm.caldavSync(c) else cvm.refreshSubscription(c).also { r -> (r as? Result.Ok)?.let { sub = it.v } } }
            }), leading = { if (busy) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) else Ic(ic.refresh, tint = scheme.primary) })
        }
        if (c.kind == "caldav" && dav?.accountId != null) {
            GrpDivider()
            Fr(R.drawable.ic_logout, stringResource(R.string.cal_caldav_disconnect), titleColor = scheme.error, onClick = { disconnect = true })
        }
    }
    error?.let { Text(stringResource(it), Modifier.padding(start = 32.dp, end = 32.dp, bottom = 8.dp), color = scheme.error, style = MaterialTheme.typography.bodySmall) }
    Note(stringResource(if (c.kind == "caldav") R.string.cal_caldav_note else R.string.cal_sub_source))
    if (disconnect) AlertDialog(
        { disconnect = false }, title = { Text(stringResource(R.string.cal_caldav_disconnect)) },
        text = { Text(stringResource(R.string.cal_caldav_disconnect_q, dav?.host ?: "")) },
        confirmButton = {
            TextButton({
                disconnect = false
                scope.launch { if (cvm.caldavDisconnect(dav!!.accountId!!) is Result.Ok) onGone() }
            }) { Text(stringResource(R.string.cal_caldav_disconnect), color = scheme.error) }
        },
        dismissButton = { TextButton({ disconnect = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

private fun responseLabel(r: String?) = when (r) {
    "accepted" -> R.string.cal_resp_accepted; "tentative" -> R.string.cal_resp_tentative; "declined" -> R.string.cal_resp_declined; else -> R.string.cal_resp_none
}

/** My answer to an invitation and the calendar it shows in (D-091). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InvitationSection(o: Occ, d: CalData, cvm: CalendarViewModel, organizer: String?) {
    val inv = o.invite ?: return
    if (o.master.calendarId in d.calMap) return // a member of the organizer's calendar sees it as their own event
    var pick by remember { mutableStateOf(false) }
    SectionLabel(organizer?.let { stringResource(R.string.cal_invited_by, it) } ?: stringResource(R.string.cal_your_answer), height = 32.dp, bottom = 4.dp)
    Grp {
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(12.dp)) {
            val opts = listOf(Response.ACCEPTED to R.string.cal_resp_yes, Response.TENTATIVE to R.string.cal_resp_maybe, Response.DECLINED to R.string.cal_resp_no)
            opts.forEachIndexed { i, (r, label) ->
                SegmentedButton(inv.response == r, { cvm.respond(inv, r) }, SegmentedButtonDefaults.itemShape(i, opts.size)) { Text(stringResource(label)) }
            }
        }
        GrpDivider()
        val shownIn = inv.displayCalendarId?.let(d.calMap::get)
        Box {
            Fr(R.drawable.ic_calendar, stringResource(R.string.cal_show_in), onClick = { pick = true }, leading = {
                Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(o.cal.color)))
            }) { Value(shownIn?.name ?: stringResource(R.string.cal_default_cal)) }
            DropdownMenu(pick, { pick = false }) {
                DropdownMenuItem({ Text(stringResource(R.string.cal_default_cal)) }, { pick = false; cvm.respond(inv, clearDisplay = true) })
                for (c in d.calendars) DropdownMenuItem({ Text(c.name) }, { pick = false; cvm.respond(inv, displayCalendarId = c.id) },
                    leadingIcon = { Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(c.color))) })
            }
        }
    }
    if (!o.master.attendeesEdit) Note(stringResource(R.string.cal_invite_read_only))
}

/**
 * The organizer and the invited people with their answers (D-091). Who may write in a calendar made in remio invites
 * by searching people on the server and removes them; the organizer also decides whether attendees may edit.
 */
@Composable
fun AttendeesSection(o: Occ, d: CalData, cvm: CalendarViewModel, att: Attendees?, onChanged: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val member = o.master.calendarId in d.calMap
    val canInvite = member && d.canEdit(o.master.calendarId) && d.calMap[o.master.calendarId]?.kind in setOf("local", "default")
    val guests = d.guests[o.master.id].orEmpty()
    if (o.ev.busy || (att?.attendees.isNullOrEmpty() && guests.isEmpty() && !canInvite)) return
    var adding by remember { mutableStateOf(false) }
    var finding by remember { mutableStateOf(false) }
    // invitations by e-mail (D-107): asked once, the switch is the admin's and SMTP the server's
    var mail by remember { mutableStateOf<cz.remio.core.net.Invitations?>(null) }
    LaunchedEffect(canInvite) { if (canInvite) mail = cvm.invitations() }
    SectionLabel(stringResource(R.string.cal_attendees), height = 32.dp, bottom = 4.dp)
    Grp {
        att?.organizer?.let { org ->
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(org.displayName.ifBlank { "?" }, 32)
                Text(org.displayName.ifBlank { "?" }, Modifier.weight(1f).padding(start = 16.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(stringResource(R.string.cal_organizer), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            }
        }
        att?.attendees?.forEach { a ->
            GrpDivider()
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(a.displayName.ifBlank { "?" }, 32)
                Column(Modifier.weight(1f).padding(start = 16.dp)) {
                    Text(if (a.userId == d.userId) "${a.displayName} (${stringResource(R.string.you)})" else a.displayName.ifBlank { "?" }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    // my own answer is known here before the list is fetched again
                    val resp = if (a.userId == d.userId) o.invite?.response?.wire ?: a.response else a.response
                    Text(stringResource(responseLabel(resp)), style = MaterialTheme.typography.bodySmall, color = if (resp == "declined") scheme.error else scheme.onSurfaceVariant)
                }
                if (canInvite) IconButton({ cvm.uninvite(o, a.userId); onChanged() }) { Ic(ic.x, description = stringResource(R.string.remove) + ": " + a.displayName) }
            }
        }
        guests.forEach { g ->
            GrpDivider()
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(32.dp).clip(CircleShape).background(scheme.surfaceVariant), contentAlignment = Alignment.Center) {
                    Ic(R.drawable.ic_mail, tint = scheme.onSurfaceVariant)
                }
                Column(Modifier.weight(1f).padding(start = 16.dp)) {
                    Text(g.name ?: g.email, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val resp = g.response.wire
                    Text(
                        (if (g.name != null) g.email + " · " else stringResource(R.string.cal_guest_email) + " · ") + stringResource(responseLabel(resp)),
                        style = MaterialTheme.typography.bodySmall, color = if (resp == "declined") scheme.error else scheme.onSurfaceVariant,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
                if (canInvite) IconButton({ cvm.removeGuest(g) }) { Ic(ic.x, description = stringResource(R.string.remove) + ": " + (g.name ?: g.email)) }
            }
        }
        // Najít čas (D-108): only for a timed event I may move, once there is someone to meet
        if (!att?.attendees.isNullOrEmpty() && !o.allDay && d.canEditOcc(o)) {
            GrpDivider()
            Fr(ic.clock, stringResource(R.string.bk_find_time), onClick = { finding = true }, leading = { Ic(ic.clock, tint = scheme.primary) })
        }
        if (canInvite) {
            if (att != null || guests.isNotEmpty()) GrpDivider()
            Fr(ic.plus, stringResource(R.string.cal_invite_people), onClick = { adding = true }, leading = { Ic(ic.plus, tint = scheme.primary) })
            if (!att?.attendees.isNullOrEmpty()) {
                GrpDivider()
                Fr(ic.edit, stringResource(R.string.cal_attendees_edit)) { Switch(o.master.attendeesEdit, { cvm.setAttendeesEdit(o, it) }) }
            }
        }
    }
    if (finding && att != null) FindTimeScreen(o, d, cvm, att) { finding = false }
    if (adding) InvitePersonDialog(
        cvm, att?.attendees.orEmpty().map { it.userId }.toSet() + d.userId, mail, guests.map { it.email }.toSet(), { adding = false },
        onEmail = { e -> adding = false; cvm.inviteByEmail(o, e) },
    ) { u ->
        adding = false
        cvm.inviteToEvent(o, u.id)
        onChanged()
    }
}

@Composable
private fun InvitePersonDialog(
    cvm: CalendarViewModel, have: Set<String>, mail: cz.remio.core.net.Invitations?, invited: Set<String>,
    onDismiss: () -> Unit, onEmail: (String) -> Unit, onPick: (UserRef) -> Unit,
) {
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<UserRef>>(emptyList()) }
    LaunchedEffect(q) { if (q.length >= 2) { delay(300); found = cvm.searchUsers(q).filter { it.id !in have } } else found = emptyList() }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.cal_invite_people)) },
        text = {
            Column {
                OutlinedTextField(q, { q = it.take(100) }, singleLine = true, label = { Text(stringResource(R.string.search_people)) }, modifier = Modifier.fillMaxWidth())
                found.forEach { u -> TextButton({ onPick(u) }) { Text(u.displayName.ifBlank { "?" }) } }
                // anyone else by address (D-107): the server mails them, they answer on a remio page
                val email = q.trim().lowercase()
                if (cz.remio.core.calendar.looksLikeEmail(email) && email !in invited) {
                    if (mail?.enabled == true) {
                        TextButton({ onEmail(email) }) { Text(stringResource(R.string.cal_invite_email, email), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        Text(stringResource(R.string.cal_guest_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else if (mail != null) {
                        Text(stringResource(R.string.cal_guests_off), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        },
        confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/** Copy to a calendar of mine: for events I cannot change (a subscription, holidays, a calendar I only read). */
@Composable
fun CopyToSection(o: Occ, d: CalData, cvm: CalendarViewModel, onOpen: (String) -> Unit, notify: (String, () -> Unit) -> Unit) {
    if (o.ev.busy || o.invite != null || d.canEditOcc(o)) return
    val targets = d.calendars.filter { it.canEdit }
    if (targets.isEmpty()) return
    var pick by remember { mutableStateOf(false) }
    val ctx = LocalContext.current
    val res = androidx.compose.ui.platform.LocalResources.current
    Grp {
        Box {
            Fr(ic.copy, stringResource(R.string.cal_copy_to), onClick = { pick = true }, leading = { Ic(ic.copy, tint = MaterialTheme.colorScheme.primary) })
            DropdownMenu(pick, { pick = false }) {
                for (c in targets) DropdownMenuItem({ Text(c.name) }, {
                    pick = false
                    val id = cvm.copyOcc(o, c.id)
                    notify(res.getString(R.string.cal_copied, c.name)) { cvm.trashCopy(id, c.id) }
                }, leadingIcon = { Box(Modifier.size(12.dp).clip(CircleShape).background(calColor(c.color))) })
            }
        }
    }
}

/** The side panel's list of invitations still waiting for an answer. */
@Composable
fun PendingInvites(d: CalData, onOpen: (String) -> Unit) {
    if (d.pendingInvites.isEmpty()) return
    Text(stringResource(R.string.cal_invitations), Modifier.padding(start = 28.dp, top = 12.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    for ((inv, r) in d.pendingInvites) {
        val title = (r.fields["title"]?.v as? kotlinx.serialization.json.JsonPrimitive)?.content?.ifBlank { null } ?: stringResource(R.string.cal_untitled)
        val start = (r.fields["start"]?.v as? kotlinx.serialization.json.JsonPrimitive)?.content.orEmpty()
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable { onOpen("event:${inv.eventId}@") }.padding(horizontal = 28.dp), verticalAlignment = Alignment.CenterVertically) {
            Ic(R.drawable.ic_mail, tint = MaterialTheme.colorScheme.primary)
            Column(Modifier.padding(start = 16.dp).weight(1f)) {
                Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (start.length >= 10) Text(shortDate(java.time.LocalDate.parse(start.take(10))) + if (start.length >= 16) " " + start.substring(11, 16) else "",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

