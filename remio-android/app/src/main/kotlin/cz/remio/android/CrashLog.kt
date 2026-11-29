package cz.remio.android

import android.content.Context
import androidx.core.content.edit

/**
 * Keeps the stack trace of the last crash so the next start can show it. Nothing leaves the phone: the user copies it when reporting a bug.
 * (A phone without a computer to read `adb logcat` is the usual case for a self-hosted app.)
 */
object CrashLog {
    private const val PREFS = "crash"
    private const val KEY = "last"

    fun install(ctx: Context) {
        val app = ctx.applicationContext
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, e ->
            runCatching {
                val text = buildString {
                    append("remio ").append(BuildConfig.VERSION_NAME).append(" · Android ").append(android.os.Build.VERSION.RELEASE).append(" · ").append(android.os.Build.MODEL).append('\n')
                    append("thread ").append(thread.name).append('\n').append(android.util.Log.getStackTraceString(e))
                }.take(8_000)
                app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit(commit = true) { putString(KEY, text) } // commit: the process dies right after
            }
            previous?.uncaughtException(thread, e)
        }
    }

    fun last(ctx: Context): String? = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
    fun clear(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { remove(KEY) }
}
