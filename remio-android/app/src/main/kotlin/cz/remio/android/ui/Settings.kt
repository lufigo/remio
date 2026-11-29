package cz.remio.android.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.BuildConfig
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(vm: MainViewModel, onOpen: (String) -> Unit) {
    val auth by vm.auth.collectAsStateWithLifecycle()
    val dynamic by vm.settings.dynamicColors.collectAsStateWithLifecycle()
    val allDay by vm.settings.allDayTime.collectAsStateWithLifecycle()
    val a = auth as? Auth.LoggedIn
    var timeDialog by remember { mutableStateOf(false) }
    val calendarOn by vm.settings.calendarEnabled.collectAsStateWithLifecycle()
    val askCalendar = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions()) { r ->
        if (r.values.all { it }) vm.setCalendar(true) else vm.toast.value = R.string.cal_denied
    }

    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState())) {
        Text(stringResource(R.string.settings), Modifier.padding(16.dp), style = MaterialTheme.typography.headlineMedium)
        Section(R.string.account)
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Avatar(a?.name?.ifBlank { "?" } ?: "?")
            Column(Modifier.padding(start = 16.dp)) {
                Text(a?.name.orEmpty(), style = MaterialTheme.typography.titleMedium)
                Text(a?.serverUrl.orEmpty(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Section(R.string.appearance)
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.dynamic_colors))
                Text(stringResource(R.string.dynamic_colors_text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Switch(dynamic, { vm.settings.setDynamicColors(it) })
        }
        Section(R.string.reminders)
        Row(Modifier.fillMaxWidth().clickable { timeDialog = true }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.all_day_time))
                Text(stringResource(R.string.all_day_time_text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(allDay, color = MaterialTheme.colorScheme.primary)
        }
        Link(R.string.reminders_menu) { onOpen("reminders:") }
        Section(R.string.cal_section)
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(end = 16.dp)) {
                Text(stringResource(R.string.cal_mirror))
                Text(stringResource(R.string.cal_mirror_text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Switch(calendarOn, { on ->
                if (!on) vm.setCalendar(false)
                else if (vm.calendar.hasPermission()) vm.setCalendar(true)
                else askCalendar.launch(arrayOf(android.Manifest.permission.READ_CALENDAR, android.Manifest.permission.WRITE_CALENDAR))
            })
        }
        Section(R.string.data)
        Link(R.string.tags) { onOpen("tags:") }
        Link(R.string.trash) { onOpen("trash:") }
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        Link(R.string.sign_out, danger = true) { vm.signOut() }
        Text(stringResource(R.string.version, BuildConfig.VERSION_NAME), Modifier.padding(16.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
}

@Composable
private fun Section(title: Int) = Text(stringResource(title), Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)

@Composable
private fun Link(title: Int, danger: Boolean = false, onClick: () -> Unit) =
    Text(stringResource(title), Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp), color = if (danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
