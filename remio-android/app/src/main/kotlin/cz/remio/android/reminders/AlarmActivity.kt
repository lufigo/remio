package cz.remio.android.reminders

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import cz.remio.android.R
import cz.remio.android.ui.Ic
import cz.remio.android.ui.RemioTheme
import cz.remio.android.ui.ic
import cz.remio.core.model.Reminder
import cz.remio.core.model.ReminderKind
import java.text.DateFormat
import java.util.Date

/** Full-screen urgent alarm over the lock screen (D-011): loud, repeats until the user completes or snoozes. */
class AlarmActivity : ComponentActivity() {
    private var ringtone: Ringtone? = null
    private lateinit var reminder: Reminder

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge() // Android 15+ draws edge to edge anyway, the column keeps clear of the bars with systemBarsPadding
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        reminder = (ReminderReceiver.read(intent) ?: Reminder("", "", ReminderKind.DUE, System.currentTimeMillis(), true, "")).copy(urgent = true)
        ring()
        val event = reminder.kind == ReminderKind.EVENT
        val time = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(reminder.atMillis))
        val sub = if (event) ReminderReceiver.eventText(this, reminder) else null
        setContent {
            RemioTheme {
                Column(Modifier.fillMaxSize().background(Color(0xFF2A0A14)).systemBarsPadding().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Spacer(Modifier.height(48.dp))
                    Box(Modifier.size(96.dp).clip(CircleShape).background(Color(0xFFA8003F)), Alignment.Center) { Ic(ic.alarm, tint = Color.White, size = 48.dp) }
                    Text(time, fontSize = 72.sp, color = Color(0xFFFFE9EE), modifier = Modifier.padding(top = 32.dp))
                    Text(stringResource(R.string.urgent).uppercase(), color = Color(0xFFFFB3C6), letterSpacing = 1.sp, modifier = Modifier.padding(top = 8.dp))
                    Text(reminder.title, fontSize = 32.sp, color = Color(0xFFFFE9EE), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 24.dp))
                    if (sub != null) Text(sub, fontSize = 18.sp, color = Color(0xFFFFB3C6), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp))
                    Spacer(Modifier.weight(1f))
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Button({ send(ReminderReceiver.DONE) }, Modifier.fillMaxWidth().height(64.dp), colors = ButtonDefaults.buttonColors(Color(0xFFFFD9E2), Color(0xFF3E001D))) {
                            Text(stringResource(if (event) R.string.cal_alarm_ok else R.string.complete), fontSize = 18.sp)
                        }
                        Button({ send(ReminderReceiver.SNOOZE) }, Modifier.fillMaxWidth().height(56.dp), colors = ButtonDefaults.buttonColors(Color(0x1FFFFFFF), Color(0xFFFFE9EE))) {
                            Text(stringResource(R.string.snooze_10))
                        }
                        Text(stringResource(R.string.alarm_repeats), color = Color(0xFFC79AA6), fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                        TextButton({ finish() }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.close), color = Color(0xFFC79AA6)) }
                    }
                }
            }
        }
    }

    private fun send(action: String) {
        sendBroadcast(ReminderReceiver.copy(this, reminder, action).setPackage(packageName))
        finish()
    }

    private fun ring() {
        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        ringtone = RingtoneManager.getRingtone(this, uri)?.apply {
            audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            isLooping = true
            play()
        }
        val vib = getSystemService(VibratorManager::class.java).defaultVibrator
        vib.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 600, 400), 0))
    }

    override fun onDestroy() {
        ringtone?.stop()
        getSystemService(VibratorManager::class.java).defaultVibrator.cancel()
        super.onDestroy()
    }

    companion object {
        fun intent(ctx: Context, r: Reminder) = ReminderReceiver.fill(Intent(ctx, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), r)
    }
}
