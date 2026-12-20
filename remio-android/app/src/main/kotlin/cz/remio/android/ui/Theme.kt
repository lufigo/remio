package cz.remio.android.ui

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The palette of the design (m3.css): a fixed blue by default, and the same tokens from the wallpaper when dynamic colours are on (D-027). */
private val Light = lightColorScheme(
    primary = Color(0xFF0A5DC2), onPrimary = Color.White, primaryContainer = Color(0xFFD8E6FF), onPrimaryContainer = Color(0xFF001A41),
    secondary = Color(0xFF565F71), onSecondary = Color.White, secondaryContainer = Color(0xFFDAE2F4), onSecondaryContainer = Color(0xFF191C20),
    tertiary = Color(0xFF9C4400), onTertiary = Color.White, tertiaryContainer = Color(0xFFFFDBC8), onTertiaryContainer = Color(0xFF331200),
    background = Color(0xFFF9F9FF), onBackground = Color(0xFF191C20), surface = Color(0xFFF9F9FF), onSurface = Color(0xFF191C20),
    surfaceVariant = Color(0xFFE1E2EC), onSurfaceVariant = Color(0xFF43474F), outline = Color(0xFF73777F), outlineVariant = Color(0xFFC3C6CF),
    error = Color(0xFFBA1A1A), onError = Color.White, errorContainer = Color(0xFFFFDAD6), onErrorContainer = Color(0xFF410002),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF1F3FB), surfaceContainer = Color(0xFFECEFF8),
    surfaceContainerHigh = Color(0xFFE6E9F2), surfaceContainerHighest = Color(0xFFE0E3EC), surfaceDim = Color(0xFFD9D9E0), surfaceBright = Color(0xFFF9F9FF),
    inverseSurface = Color(0xFF2E3135), inverseOnSurface = Color(0xFFF0F0F7), inversePrimary = Color(0xFFA8C8FF), scrim = Color.Black,
)

private val Dark = darkColorScheme(
    primary = Color(0xFFA8C8FF), onPrimary = Color(0xFF002F65), primaryContainer = Color(0xFF00458F), onPrimaryContainer = Color(0xFFD6E3FF),
    secondary = Color(0xFFBDC7DC), onSecondary = Color(0xFF273141), secondaryContainer = Color(0xFF3F4759), onSecondaryContainer = Color(0xFFE2E2E9),
    tertiary = Color(0xFFFFB68A), onTertiary = Color(0xFF512300), tertiaryContainer = Color(0xFF743400), onTertiaryContainer = Color(0xFFFFDBC8),
    background = Color(0xFF111318), onBackground = Color(0xFFE2E2E9), surface = Color(0xFF111318), onSurface = Color(0xFFE2E2E9),
    surfaceVariant = Color(0xFF43474E), onSurfaceVariant = Color(0xFFC3C6CF), outline = Color(0xFF8D9199), outlineVariant = Color(0xFF43474E),
    error = Color(0xFFFFB4AB), onError = Color(0xFF690005), errorContainer = Color(0xFF93000A), onErrorContainer = Color(0xFFFFDAD6),
    surfaceContainerLowest = Color(0xFF0C0E13), surfaceContainerLow = Color(0xFF1A1C20), surfaceContainer = Color(0xFF1E2025),
    surfaceContainerHigh = Color(0xFF282A2F), surfaceContainerHighest = Color(0xFF33353A), surfaceDim = Color(0xFF111318), surfaceBright = Color(0xFF37393E),
    inverseSurface = Color(0xFFE2E2E9), inverseOnSurface = Color(0xFF2E3135), inversePrimary = Color(0xFF0A5DC2), scrim = Color.Black,
)

/** The design has no letter spacing and Roboto; the Material defaults add tracking to body and label text, which makes every line wider. */
private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) =
    TextStyle(fontFamily = FontFamily.SansSerif, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight, letterSpacing = 0.sp)

private val Type = Typography(
    displayLarge = style(57, 64), displayMedium = style(45, 52), displaySmall = style(36, 44),
    headlineLarge = style(32, 40), headlineMedium = style(28, 36), headlineSmall = style(24, 32),
    titleLarge = style(22, 28), titleMedium = style(16, 24, FontWeight.Medium), titleSmall = style(14, 20, FontWeight.Medium),
    bodyLarge = style(16, 24), bodyMedium = style(14, 20), bodySmall = style(12, 16),
    labelLarge = style(14, 20, FontWeight.Medium), labelMedium = style(12, 16, FontWeight.Medium), labelSmall = style(11, 16, FontWeight.Medium),
)

private val Shape = Shapes(
    extraSmall = RoundedCornerShape(4.dp), small = RoundedCornerShape(8.dp), medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp), extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun RemioTheme(dynamic: Boolean = false, mode: String = "system", content: @Composable () -> Unit) {
    val dark = when (mode) { "dark" -> true; "light" -> false; else -> isSystemInDarkTheme() }
    val scheme: ColorScheme = when {
        dynamic && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> if (dark) dynamicDarkColorScheme(LocalContext.current) else dynamicLightColorScheme(LocalContext.current)
        dark -> Dark
        else -> Light
    }
    MaterialTheme(colorScheme = scheme, typography = Type, shapes = Shape, content = content)
}

/** Colours of meaning stay fixed under every palette (design: Dynamické barvy), with a brighter variant on dark surfaces. */
class Tile(val bg: Color, val fg: Color, val accent: Color)
object Tiles {
    private val L = mapOf(
        "today" to null, // primary container, taken from the theme
        "scheduled" to Tile(Color(0xFFFFDAD6), Color(0xFF410002), Color(0xFFB3261E)),
        "all" to Tile(Color(0xFFE1E2EC), Color(0xFF191C20), Color(0xFF44474E)),
        "urgent" to Tile(Color(0xFFFFD9E2), Color(0xFF3E001D), Color(0xFFA8003F)),
        "done" to Tile(Color(0xFFE2E2E9), Color(0xFF191C20), Color(0xFF5B5F66)),
    )
    private val D = mapOf(
        "today" to Tile(Color(0xFF14305C), Color(0xFFD6E3FF), Color(0xFF3D82E0)),
        "scheduled" to Tile(Color(0xFF4D1F1B), Color(0xFFFFDAD6), Color(0xFFD9453C)),
        "all" to Tile(Color(0xFF2A2D34), Color(0xFFE2E2E9), Color(0xFF6B6F78)),
        "urgent" to Tile(Color(0xFF4D1832), Color(0xFFFFD9E2), Color(0xFFD9386F)),
        "done" to Tile(Color(0xFF26282E), Color(0xFFE2E2E9), Color(0xFF6B6F78)),
    )

    @Composable
    fun of(kind: String): Tile {
        val dark = MaterialTheme.colorScheme.surface.luminance() < .5f
        return (if (dark) D else L)[kind] ?: Tile(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer, MaterialTheme.colorScheme.primary)
    }
}

/** The list colours of the design, offered when a list is created or restyled. */
val ListColors = listOf("#0a5dc2", "#1b8a3d", "#c46f00", "#8e3fc8", "#d9386f", "#00838f", "#6d4c41", "#5b5f66")
val ScheduledColor = Color(0xFFB3261E)
val UrgentColor = Color(0xFFA8003F)
val FlagColor = Color(0xFFC46F00)
val OkColor = Color(0xFF1B8A3D)

/** The colours of the modules (tasks, notes): their badge in the switcher and their "new" buttons, fixed in light and dark and not dynamic. */
val TasksColor = Color(0xFF0071E3)
val NotesColor = Color(0xFF0F8B8D)
val CalendarColor = Color(0xFFE5243B)

fun parseColor(hex: String?, fallback: Color): Color = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(fallback)

/** A tag chip: the tag colour as a soft background with a darker (light theme) or lighter (dark theme) text, like the pairs in the design. */
@Composable
fun tagColors(hex: String?): Pair<Color, Color> {
    val dark = MaterialTheme.colorScheme.surface.luminance() < .5f
    val surface = MaterialTheme.colorScheme.surface
    val base = parseColor(hex, MaterialTheme.colorScheme.primary)
    return if (dark) base.copy(alpha = .28f).compositeOver(surface) to lerp(base, Color.White, .55f)
    else base.copy(alpha = .16f).compositeOver(surface) to lerp(base, Color.Black, .4f)
}

