package cz.remio.android.ui

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

/** D-027: palette from the wallpaper on Android 12+, fixed blue otherwise. Colours of meaning (Scheduled, Urgent, list colours) stay fixed. */
@Composable
fun RemioTheme(dynamic: Boolean = true, content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val scheme = when {
        dynamic && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> if (dark) dynamicDarkColorScheme(LocalContext.current) else dynamicLightColorScheme(LocalContext.current)
        dark -> darkColorScheme(primary = Color(0xFFA8C8FF))
        else -> lightColorScheme(primary = Color(0xFF0A5DC2))
    }
    MaterialTheme(colorScheme = scheme, content = content)
}

val ListColors = listOf("#0a84ff", "#34c759", "#ff9f0a", "#ff375f", "#af52de", "#5e5ce6", "#64d2ff", "#8e8e93")
val ScheduledColor = Color(0xFFB3261E)
val UrgentColor = Color(0xFFA8003F)

fun parseColor(hex: String?, fallback: Color): Color = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(fallback)
