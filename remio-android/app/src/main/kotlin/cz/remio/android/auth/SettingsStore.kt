package cz.remio.android.auth

import android.content.Context
import androidx.core.content.edit
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.time.LocalTime
import javax.inject.Inject
import javax.inject.Singleton

/** Local preferences. The all-day time also lives on the server (`prefs.all_day_time`), so other devices agree. */
@Singleton
class SettingsStore @Inject constructor(@ApplicationContext ctx: Context) {
    private val prefs = ctx.getSharedPreferences("settings", Context.MODE_PRIVATE)

    private val _dynamic = MutableStateFlow(prefs.getBoolean("dynamic", true)) // D-027
    val dynamicColors: StateFlow<Boolean> = _dynamic.asStateFlow()
    fun setDynamicColors(v: Boolean) { prefs.edit { putBoolean("dynamic", v) }; _dynamic.value = v }

    private val _calendar = MutableStateFlow(prefs.getBoolean("calendar", false))
    val calendarEnabled: StateFlow<Boolean> = _calendar.asStateFlow()
    fun setCalendarEnabled(v: Boolean) { prefs.edit { putBoolean("calendar", v) }; _calendar.value = v }

    private val _allDay = MutableStateFlow(prefs.getString("allDay", "09:00") ?: "09:00")
    val allDayTime: StateFlow<String> = _allDay.asStateFlow()
    fun setAllDayTime(v: String, @Suppress("UNUSED_PARAMETER") push: Boolean = true) {
        if (runCatching { LocalTime.parse(v) }.isFailure) return
        prefs.edit { putString("allDay", v) }; _allDay.value = v
    }
}
