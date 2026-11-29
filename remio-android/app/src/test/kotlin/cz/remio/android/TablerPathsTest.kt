package cz.remio.android

import androidx.compose.ui.graphics.vector.PathParser
import cz.remio.core.model.TablerIndex
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Every icon of the bundled set must parse: a path the parser rejects would crash the screen that draws that list icon. */
class TablerPathsTest {
    @Test fun everyBundledIconPathParses() {
        val index = TablerIndex(File("src/main/assets/tabler.tsv").readText())
        assertTrue(index.icons.size > 5000)
        val bad = index.icons.flatMap { icon -> icon.paths.mapNotNull { d -> runCatching { PathParser().parsePathString(d).toNodes() }.exceptionOrNull()?.let { "${icon.name}: ${it.message}" } } }
        assertEquals(emptyList<String>(), bad.take(10))
    }
}
