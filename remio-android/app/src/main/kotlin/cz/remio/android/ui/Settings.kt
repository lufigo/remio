package cz.remio.android.ui

import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.BuildConfig
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.android.reminders.Permissions
import cz.remio.android.push.Push
import cz.remio.core.push.PushMethod
import cz.remio.core.push.PushMode
import cz.remio.core.sync.SyncState
import java.util.Locale

/** A Tabler icon chosen by name, for rows whose icon is not one of the few bundled as drawables. */
@Composable
fun NamedIcon(name: String) {
    val idx = rememberTabler()
    val icon = idx?.get(name)
    if (icon != null) TablerIcon(icon, tint = MaterialTheme.colorScheme.onSurfaceVariant) else androidx.compose.foundation.layout.Spacer(Modifier.padding(12.dp))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(vm: MainViewModel, onOpen: (String) -> Unit) {
    val ctx = LocalContext.current
    val auth by vm.auth.collectAsStateWithLifecycle()
    val dynamic by vm.settings.dynamicColors.collectAsStateWithLifecycle()
    val allDay by vm.settings.allDayTime.collectAsStateWithLifecycle()
    val autoSync by vm.settings.autoSync.collectAsStateWithLifecycle()
    val notifyAssigned by vm.settings.notifyAssigned.collectAsStateWithLifecycle()
    val theme by vm.settings.theme.collectAsStateWithLifecycle()
    val calendarOn by vm.settings.calendarEnabled.collectAsStateWithLifecycle()
    val pushMode by vm.settings.pushMode.collectAsStateWithLifecycle()
    val pushRev by vm.pushRevision.collectAsStateWithLifecycle()
    var pushDialog by remember { mutableStateOf(false) }
    var distributorDialog by remember { mutableStateOf(false) }
    val push = remember(pushMode, pushRev) { PushInfo(Push.method(ctx), Push.fcmAvailable(ctx), Push.distributors(ctx), Push.distributor(ctx)) }
    val sync by vm.syncState.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val data by vm.data.collectAsStateWithLifecycle()
    val a = auth as? Auth.LoggedIn
    var timeDialog by remember { mutableStateOf(false) }
    var themeDialog by remember { mutableStateOf(false) }
    val askCalendar = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions()) { r ->
        if (r.values.all { it }) vm.setCalendar(true) else vm.toast.value = R.string.cal_denied
    }
    val perm = Permissions.state(ctx)
    val warnings = listOf(perm.notifications, perm.exactAlarms, perm.fullScreen, perm.unrestrictedBattery).count { !it }
    val trashCount = data?.trash?.size ?: 0
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant

    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState())) {
        Text(stringResource(R.string.settings), Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 8.dp), style = MaterialTheme.typography.headlineLarge)
        Grp(Modifier.padding(top = 8.dp)) {
            Row(Modifier.fillMaxWidth().heightIn(min = 72.dp).clickable { onOpen("account:") }.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(a?.name?.ifBlank { "?" } ?: "?", 40)
                Column(Modifier.weight(1f)) {
                    Text(a?.name.orEmpty(), style = MaterialTheme.typography.bodyLarge)
                    Text(a?.email ?: a?.serverUrl.orEmpty().removePrefix("https://"), style = MaterialTheme.typography.bodyMedium, color = onSv)
                }
                Ic(ic.chevron, tint = onSv, size = 20.dp)
            }
        }

        SectionLabel(stringResource(R.string.sync_section), height = 36.dp, bottom = 4.dp)
        Grp {
            Fr(ic.refresh, stringResource(R.string.sync_auto), stringResource(R.string.sync_auto_text), subColor = onSv) { Switch(autoSync, { vm.settings.setAutoSync(it) }) }
            GrpDivider()
            Fr(ic.refresh, stringResource(R.string.sync_now), when (sync) {
                SyncState.Syncing -> stringResource(R.string.syncing)
                SyncState.Offline -> stringResource(R.string.offline)
                SyncState.AuthRequired -> stringResource(R.string.login_again_title)
                is SyncState.Failed -> stringResource(R.string.sync_failed, (sync as SyncState.Failed).code)
                SyncState.Idle -> if (pending > 0) stringResource(R.string.sync_pending, pending) else stringResource(R.string.synced)
            }, subColor = onSv, onClick = { vm.sync() })
            GrpDivider()
            Fr(null, stringResource(R.string.push), when (push.method) {
                PushMethod.FCM -> stringResource(R.string.push_via_fcm)
                PushMethod.UNIFIED_PUSH -> stringResource(R.string.push_via_up, appLabel(ctx, push.distributor))
                PushMethod.NONE -> stringResource(if (pushMode == PushMode.UNIFIED_PUSH) R.string.push_no_distributor else R.string.push_none)
            }, subColor = onSv, onClick = { pushDialog = true }, leading = { NamedIcon("broadcast") }) {
                Value(stringResource(pushModeLabel(pushMode)), chevron = false)
            }
            if (push.method == PushMethod.UNIFIED_PUSH && push.distributors.size > 1) {
                GrpDivider()
                Fr(null, stringResource(R.string.push_distributor), onClick = { distributorDialog = true }, leading = { androidx.compose.foundation.layout.Spacer(Modifier.padding(12.dp)) }) {
                    Value(appLabel(ctx, push.distributor), chevron = false)
                }
            }
        }

        SectionLabel(stringResource(R.string.reminders), height = 36.dp, bottom = 4.dp)
        Grp {
            Fr(ic.clock, stringResource(R.string.all_day_time), onClick = { timeDialog = true }) { Value(allDay, chevron = false) }
            GrpDivider()
            Fr(ic.alarm, stringResource(R.string.urgent_alarms), stringResource(if (perm.fullScreen && perm.exactAlarms) R.string.allowed_alarm else R.string.not_allowed), onClick = { onOpen("reminders:") }) { Value("") }
            GrpDivider()
            Fr(ic.bell, stringResource(R.string.notify_assigned)) { Switch(notifyAssigned, { vm.setNotifyAssigned(it) }) }
            GrpDivider()
            Fr(ic.alert, stringResource(R.string.reminders_diagnostics), if (warnings > 0) ctx.resources.getQuantityString(R.plurals.warnings, warnings, warnings) else stringResource(R.string.reminders_ok), subColor = if (warnings > 0) MaterialTheme.colorScheme.tertiary else onSv, onClick = { onOpen("reminders:") }) { Value("") }
        }

        SectionLabel(stringResource(R.string.cal_section), height = 36.dp, bottom = 4.dp)
        Grp {
            Fr(ic.cal, stringResource(R.string.cal_mirror), stringResource(R.string.cal_mirror_text), subColor = onSv) {
                Switch(calendarOn, { on ->
                    if (!on) vm.setCalendar(false)
                    else if (vm.calendar.hasPermission()) vm.setCalendar(true)
                    else askCalendar.launch(arrayOf(android.Manifest.permission.READ_CALENDAR, android.Manifest.permission.WRITE_CALENDAR))
                })
            }
        }

        SectionLabel(stringResource(R.string.data), height = 36.dp, bottom = 4.dp)
        Grp {
            Fr(R.drawable.ic_server, stringResource(R.string.server), a?.serverUrl.orEmpty().removePrefix("https://"), subColor = onSv)
            GrpDivider()
            Fr(R.drawable.ic_hash, stringResource(R.string.tags), onClick = { onOpen("tags:") }) { Value("") }
            Fr(R.drawable.ic_file_text, stringResource(R.string.notes_title), onClick = { onOpen("notes:") }) { Value("") }
            GrpDivider()
            Fr(ic.trash, stringResource(R.string.trash), stringResource(R.string.trash_summary, trashCount), subColor = onSv, onClick = { onOpen("trash:") }) { Value("") }
        }

        SectionLabel(stringResource(R.string.look_and_language), height = 36.dp, bottom = 4.dp)
        Grp {
            Fr(null, stringResource(R.string.dynamic_colors), stringResource(R.string.dynamic_colors_text), subColor = onSv, leading = { NamedIcon("droplet") }) { Switch(dynamic, { vm.settings.setDynamicColors(it) }) }
            GrpDivider()
            Fr(null, stringResource(R.string.theme), onClick = { themeDialog = true }, leading = { androidx.compose.foundation.layout.Spacer(Modifier.padding(12.dp)) }) {
                Value(stringResource(when (theme) { "light" -> R.string.theme_light; "dark" -> R.string.theme_dark; else -> R.string.theme_system }), chevron = false)
            }
            GrpDivider()
            Fr(null, stringResource(R.string.language), onClick = if (Build.VERSION.SDK_INT >= 33) ({ ctx.startActivity(Intent(Settings.ACTION_APP_LOCALE_SETTINGS, android.net.Uri.parse("package:${ctx.packageName}"))) }) else null, leading = { androidx.compose.foundation.layout.Spacer(Modifier.padding(12.dp)) }) {
                Value(androidx.compose.ui.text.intl.Locale.current.platformLocale.displayLanguage.replaceFirstChar { it.titlecase() }, chevron = false)
            }
        }
        Text(stringResource(R.string.version, BuildConfig.VERSION_NAME), Modifier.padding(16.dp), style = MaterialTheme.typography.bodySmall, color = onSv)
        androidx.compose.foundation.layout.Spacer(Modifier.height(16.dp))
    }

    if (timeDialog) {
        val (h, m) = allDay.split(":").map { it.toIntOrNull() ?: 0 }
        val st = rememberTimePickerState(h, m, is24Hour = true)
        AlertDialog(
            { timeDialog = false }, text = { TimePicker(st) },
            confirmButton = { TextButton({ vm.setAllDayTime("%02d:%02d".format(st.hour, st.minute)); timeDialog = false }) { Text(stringResource(R.string.ok)) } },
            dismissButton = { TextButton({ timeDialog = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
    if (pushDialog) AlertDialog(
        { pushDialog = false }, title = { Text(stringResource(R.string.push)) },
        text = {
            Column {
                PushMode.entries.forEach { m ->
                    val available = when (m) { PushMode.AUTO -> true; PushMode.FCM -> push.fcmAvailable; PushMode.UNIFIED_PUSH -> push.distributors.isNotEmpty() }
                    TextButton({ vm.setPushMode(m); pushDialog = false }, enabled = available || m == pushMode) {
                        Column(Modifier.fillMaxWidth()) {
                            Text(stringResource(pushModeLabel(m)), color = if (m == pushMode) MaterialTheme.colorScheme.primary else if (available) MaterialTheme.colorScheme.onSurface else onSv)
                            if (!available) Text(stringResource(if (m == PushMode.UNIFIED_PUSH) R.string.push_no_distributor else R.string.push_unavailable), style = MaterialTheme.typography.bodySmall, color = onSv)
                        }
                    }
                }
            }
        },
        confirmButton = {}, dismissButton = { TextButton({ pushDialog = false }) { Text(stringResource(R.string.cancel)) } },
    )
    if (distributorDialog) AlertDialog(
        { distributorDialog = false }, title = { Text(stringResource(R.string.push_distributor)) },
        text = {
            Column {
                push.distributors.forEach { d ->
                    TextButton({ vm.setPushDistributor(d); distributorDialog = false }) {
                        Text(appLabel(ctx, d), color = if (d == push.distributor) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                    }
                }
            }
        },
        confirmButton = {}, dismissButton = { TextButton({ distributorDialog = false }) { Text(stringResource(R.string.cancel)) } },
    )
    if (themeDialog) AlertDialog(
        { themeDialog = false }, title = { Text(stringResource(R.string.theme)) },
        text = {
            Column {
                listOf("system" to R.string.theme_system, "light" to R.string.theme_light, "dark" to R.string.theme_dark).forEach { (k, l) ->
                    TextButton({ vm.settings.setTheme(k); themeDialog = false }) { Text(stringResource(l), color = if (k == theme) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface) }
                }
            }
        },
        confirmButton = {}, dismissButton = { TextButton({ themeDialog = false }) { Text(stringResource(R.string.cancel)) } },
    )
}

private data class PushInfo(val method: PushMethod, val fcmAvailable: Boolean, val distributors: List<String>, val distributor: String?)

private fun pushModeLabel(m: PushMode) = when (m) {
    PushMode.AUTO -> R.string.push_auto
    PushMode.FCM -> R.string.push_fcm
    PushMode.UNIFIED_PUSH -> R.string.push_unifiedpush
}

/** A distributor's name as the launcher shows it (ntfy, …), or its package when it cannot be read. */
private fun appLabel(ctx: android.content.Context, pkg: String?): String {
    if (pkg == null) return ""
    return runCatching { ctx.packageManager.run { getApplicationLabel(getApplicationInfo(pkg, 0)).toString() } }.getOrDefault(pkg)
}
