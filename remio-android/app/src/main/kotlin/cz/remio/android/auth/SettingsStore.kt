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

    private val _dynamic = MutableStateFlow(prefs.getBoolean("dynamic", false)) // D-027: the design's blue is the default, the wallpaper palette is a choice
    val dynamicColors: StateFlow<Boolean> = _dynamic.asStateFlow()
    fun setDynamicColors(v: Boolean) { prefs.edit { putBoolean("dynamic", v) }; _dynamic.value = v }

    private val _calendar = MutableStateFlow(prefs.getBoolean("calendar", false))
    val calendarEnabled: StateFlow<Boolean> = _calendar.asStateFlow()
    fun setCalendarEnabled(v: Boolean) { prefs.edit { putBoolean("calendar", v) }; _calendar.value = v }

    private val _autoSync = MutableStateFlow(prefs.getBoolean("autoSync", true))
    val autoSync: StateFlow<Boolean> = _autoSync.asStateFlow()
    fun setAutoSync(v: Boolean) { prefs.edit { putBoolean("autoSync", v) }; _autoSync.value = v }

    private val _notifyAssigned = MutableStateFlow(prefs.getBoolean("notifyAssigned", true))
    val notifyAssigned: StateFlow<Boolean> = _notifyAssigned.asStateFlow()
    fun setNotifyAssigned(v: Boolean) { prefs.edit { putBoolean("notifyAssigned", v) }; _notifyAssigned.value = v }

    /** Push method the user wants (D-086): auto, fcm or unifiedpush. */
    private val _pushMode = MutableStateFlow(cz.remio.core.push.PushMode.of(prefs.getString("pushMode", null)))
    val pushMode: StateFlow<cz.remio.core.push.PushMode> = _pushMode.asStateFlow()
    fun setPushMode(v: cz.remio.core.push.PushMode) { prefs.edit { putString("pushMode", v.key) }; _pushMode.value = v }

    /** UnifiedPush distributor package the user picked, when more than one is installed. */
    private val _pushDistributor = MutableStateFlow(prefs.getString("pushDistributor", null))
    val pushDistributor: StateFlow<String?> = _pushDistributor.asStateFlow()
    fun setPushDistributor(v: String?) { prefs.edit { putString("pushDistributor", v) }; _pushDistributor.value = v }

    /** The method last registered, so a switch can unregister the other one. */
    private val _pushActive = MutableStateFlow(cz.remio.core.push.PushMethod.of(prefs.getString("pushActive", null)))
    val pushActive: StateFlow<cz.remio.core.push.PushMethod> = _pushActive.asStateFlow()
    fun setPushActive(v: cz.remio.core.push.PushMethod) { prefs.edit { putString("pushActive", v.key) }; _pushActive.value = v }

    /** "system", "light" or "dark" (design: Motiv). */
    private val _theme = MutableStateFlow(prefs.getString("theme", "system") ?: "system")
    val theme: StateFlow<String> = _theme.asStateFlow()
    fun setTheme(v: String) { prefs.edit { putString("theme", v) }; _theme.value = v }

    private val _allDay = MutableStateFlow(prefs.getString("allDay", "09:00") ?: "09:00")
    val allDayTime: StateFlow<String> = _allDay.asStateFlow()
    fun setAllDayTime(v: String, @Suppress("UNUSED_PARAMETER") push: Boolean = true) {
        if (runCatching { LocalTime.parse(v) }.isFailure) return
        prefs.edit { putString("allDay", v) }; _allDay.value = v
    }
}
