package cz.remio.android.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.reminders.Permissions

/** Permission guide after the first sign-in and the same list later as diagnostics (design: Oprávnění, Diagnostika připomínek). */
@Composable
fun RemindersScreen(vm: MainViewModel, onboarding: Boolean, onDone: () -> Unit) {
    val ctx = LocalContext.current
    var st by remember { mutableStateOf(Permissions.state(ctx)) }
    var scheduled by remember { mutableStateOf(vm.scheduler.scheduledCount) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { st = Permissions.state(ctx); scheduled = vm.scheduler.scheduledCount }
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { st = Permissions.state(ctx) }

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        if (!onboarding) Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onDone) { Ic(ic.back, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.reminders), style = MaterialTheme.typography.titleLarge)
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            if (onboarding) {
                Text(stringResource(R.string.reminders_title), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 32.dp))
                Text(stringResource(R.string.reminders_intro), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 24.dp))
            } else Text(
                stringResource(if (st.allGranted) R.string.reminders_ok else R.string.reminders_problem), style = MaterialTheme.typography.titleMedium,
                color = if (st.allGranted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 24.dp, vertical = 16.dp),
            )
            Grp {
            PermRow(ic.bell, R.string.perm_notifications, R.string.perm_notifications_text, st.notifications, MaterialTheme.colorScheme.primary,
                if (Build.VERSION.SDK_INT >= 33) R.string.allow else R.string.open_settings) {
                if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) else ctx.startActivity(Permissions.notificationsIntent(ctx))
            }
            GrpDivider()
            PermRow(ic.cal, R.string.perm_exact, R.string.perm_exact_text, st.exactAlarms, MaterialTheme.colorScheme.primary, R.string.open_settings) { ctx.startActivity(Permissions.exactAlarmsIntent(ctx)) }
            GrpDivider()
            PermRow(ic.alarm, R.string.perm_fullscreen, R.string.perm_fullscreen_text, st.fullScreen, UrgentColor, R.string.open_settings) { if (Build.VERSION.SDK_INT >= 34) ctx.startActivity(Permissions.fullScreenIntent(ctx)) }
            GrpDivider()
            PermRow(ic.battery, R.string.perm_battery, R.string.perm_battery_text, st.unrestrictedBattery, Color(0xFFC46F00), R.string.open_settings) { ctx.startActivity(Permissions.batteryIntent()) }
            }
            if (!onboarding) {
                SectionLabel(stringResource(R.string.scheduled_on_device))
                Text(stringResource(R.string.scheduled_count, scheduled), modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
                FilledTonalButton({ vm.testReminder(false) }, Modifier.fillMaxWidth().padding(horizontal = 16.dp)) { Text(stringResource(R.string.send_test)) }
                FilledTonalButton({ vm.testReminder(true) }, Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp)) { Text(stringResource(R.string.send_test) + " · " + stringResource(R.string.urgent)) }
            }
        }
        if (onboarding) Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onDone) { Text(stringResource(R.string.later)) }
            Spacer(Modifier.weight(1f))
            Button(onDone) { Text(stringResource(R.string.continue_)) }
        }
    }
}

@Composable
private fun PermRow(icon: Int, title: Int, text: Int, granted: Boolean, color: Color, action: Int, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(color), Alignment.Center) { Ic(icon, tint = Color.White, size = 20.dp) }
        Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
            Text(stringResource(title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(text), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (granted) Ic(ic.check, tint = Color(0xFF1B6E34), description = stringResource(R.string.granted))
        else FilledTonalButton(onClick) { Text(stringResource(action)) }
    }
}
