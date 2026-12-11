package cz.remio.android.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.ExperimentalAnimationApi
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.IntOffset

/** Motion tokens: strong ease-out for things that enter or leave, quick durations (UI stays under 300 ms). */
object Motion {
    val EaseOut = CubicBezierEasing(0.23f, 1f, 0.32f, 1f)
    const val FAST = 120
    const val BASE = 200
    const val SLOW = 260
}

/** False when the user turned system animations off ("Remove animations" / animator scale 0): then nothing moves. */
val LocalMotionOn = compositionLocalOf { true }

/** Rows of a lazy list fade in, slide to their new place and fade out, so adding, deleting and completing a task is legible. */
@Composable
fun LazyItemScope.rowMotion(): Modifier =
    if (LocalMotionOn.current) Modifier.animateItem(
        fadeInSpec = tween(Motion.BASE, easing = Motion.EaseOut),
        placementSpec = tween<IntOffset>(Motion.SLOW, easing = Motion.EaseOut),
        fadeOutSpec = tween(Motion.FAST, easing = Motion.EaseOut),
    ) else Modifier

/** Press feedback: the element sinks a little under the finger. */
@Composable
fun Modifier.pressScale(source: MutableInteractionSource, to: Float = 0.97f): Modifier {
    val pressed by source.collectIsPressedAsState()
    val s by animateFloatAsState(if (pressed && LocalMotionOn.current) to else 1f, tween(Motion.FAST, easing = Motion.EaseOut), label = "press")
    return graphicsLayer { scaleX = s; scaleY = s }
}

/** A number that rolls to its new value instead of jumping. */
@Composable
fun CountText(count: Int, style: TextStyle, color: Color, modifier: Modifier = Modifier) {
    if (!LocalMotionOn.current) { Text(count.toString(), modifier, style = style, color = color); return }
    AnimatedContent(
        count, modifier,
        transitionSpec = {
            val up = targetState > initialState
            (slideInVertically(tween(Motion.BASE, easing = Motion.EaseOut)) { if (up) it / 3 else -it / 3 } + fadeIn(tween(Motion.BASE, easing = Motion.EaseOut))) togetherWith
                (slideOutVertically(tween(Motion.FAST, easing = Motion.EaseOut)) { if (up) -it / 3 else it / 3 } + fadeOut(tween(Motion.FAST)))
        },
        label = "count",
    ) { Text(it.toString(), style = style, color = color) }
}

/** Opening something slides it in from the right, going back slides it out; switching between the main tabs only cross-fades. */
fun screenTransition(from: String, to: String, on: Boolean): ContentTransform {
    if (!on) return EnterTransition.None togetherWith ExitTransition.None
    val a = depth(from); val b = depth(to)
    return when {
        topIndex(from) >= 0 && topIndex(to) >= 0 || a == b ->
            fadeIn(tween(Motion.BASE, easing = Motion.EaseOut)) togetherWith fadeOut(tween(Motion.FAST, easing = Motion.EaseOut))
        b > a -> (slideInHorizontally(tween(Motion.SLOW, easing = Motion.EaseOut)) { it / 8 } + fadeIn(tween(Motion.BASE, easing = Motion.EaseOut))) togetherWith
            fadeOut(tween(Motion.FAST, easing = Motion.EaseOut))
        else -> (fadeIn(tween(Motion.BASE, easing = Motion.EaseOut)) togetherWith
            (slideOutHorizontally(tween(Motion.BASE, easing = Motion.EaseOut)) { it / 8 } + fadeOut(tween(Motion.BASE, easing = Motion.EaseOut)))).apply { targetContentZIndex = -1f }
    }
}

private fun depth(d: String) = when (kindOf(d)) {
    "home", "search", "settings" -> 0
    "task", "trash", "tags", "share", "reminders", "account" -> 2
    else -> 1
}
