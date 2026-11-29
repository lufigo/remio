package cz.remio.android.ui

import android.content.Context
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import cz.remio.core.model.TablerIndex
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.ConcurrentHashMap

/** The whole Tabler outline set (D-046) from `assets/tabler.tsv`, loaded once when a screen first needs a list icon. */
object Tabler {
    @Volatile private var index: TablerIndex? = null
    private val parsed = ConcurrentHashMap<String, List<Path>>()

    fun cached(): TablerIndex? = index

    fun load(ctx: Context): TablerIndex = index ?: synchronized(this) {
        index ?: TablerIndex(ctx.assets.open("tabler.tsv").bufferedReader().use { it.readText() }).also { index = it }
    }

    fun paths(icon: TablerIndex.Icon): List<Path> = parsed.getOrPut(icon.name) { icon.paths.map { PathParser().parsePathString(it).toPath() } }
}

@Composable
fun rememberTabler(): TablerIndex? {
    val ctx = LocalContext.current.applicationContext
    var idx by remember { mutableStateOf(Tabler.cached()) }
    LaunchedEffect(Unit) { if (idx == null) idx = withContext(Dispatchers.IO) { runCatching { Tabler.load(ctx) }.getOrNull() } }
    return idx
}

/** Draws a Tabler icon: 24x24 grid, 2 px round stroke, scaled to [size]. */
@Composable
fun TablerIcon(icon: TablerIndex.Icon, modifier: Modifier = Modifier, tint: Color = LocalContentColor.current, size: Dp = 24.dp) {
    val paths = remember(icon.name) { Tabler.paths(icon) }
    Canvas(modifier.size(size)) {
        val s = this.size.width / 24f
        withTransform({ scale(s, s, Offset.Zero) }) {
            paths.forEach { drawPath(it, tint, style = Stroke(2f, cap = StrokeCap.Round, join = StrokeJoin.Round)) }
        }
    }
}
