package cz.remio.android.ui

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.webkit.MimeTypeMap
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.foundation.background
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import cz.remio.core.notes.NotesApi
import cz.remio.core.notes.UUID_FORMAT
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/** The notes REST client of the open note, for the blocks that load files. */
val LocalNotesApi = compositionLocalOf<NotesApi?> { null }

/**
 * Only files of our own server are fetched: the client sends the bearer token with every request, so a note that points an
 * image at another site must not make the app call it.
 */
private val FILE_SRC = Regex("^/api/v1/notes/files/($UUID_FORMAT)$")
fun fileIdOf(src: String): String? = FILE_SRC.matchEntire(src)?.groupValues?.get(1)

private val cache = object : LruCache<String, Bitmap>(24 * 1024 * 1024) { override fun sizeOf(key: String, value: Bitmap) = value.byteCount }

private const val MAX_PIXELS = 16_000_000L

private fun decode(bytes: ByteArray, maxWidth: Int = 1600): Bitmap? {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
    if (o.outWidth <= 0 || o.outHeight <= 0) return null
    var sample = 1
    // Width and total pixels are capped: a file of a few kB can claim a billion pixels.
    while (o.outWidth / (sample * 2) >= maxWidth || o.outWidth.toLong() * o.outHeight / (sample.toLong() * sample) > MAX_PIXELS) sample *= 2
    return try { BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) } catch (_: OutOfMemoryError) { null }
}

@Composable
fun NoteImage(src: String, alt: String) {
    val api = LocalNotesApi.current
    val id = fileIdOf(src)
    val bmp by produceState<Bitmap?>(id?.let(cache::get), id, api) {
        if (id == null || api == null || value != null) return@produceState
        value = withContext(Dispatchers.IO) { runCatching { decode(api.fileBytes(id)) }.getOrNull() }?.also { cache.put(id, it) }
    }
    val b = bmp
    // an image that arrives from the network is revealed top to bottom; one already in memory shows at once
    val fromMemory = androidx.compose.runtime.remember(id) { id?.let(cache::get) != null }
    val reveal = androidx.compose.runtime.remember(id) { androidx.compose.animation.core.Animatable(if (fromMemory) 1f else 0f) }
    val motion = LocalMotionOn.current
    androidx.compose.runtime.LaunchedEffect(b != null) {
        if (b != null && reveal.value < 1f) { if (motion) reveal.animateTo(1f, androidx.compose.animation.core.tween(450, easing = Motion.EaseOut)) else reveal.snapTo(1f) }
    }
    if (b != null) Image(
        b.asImageBitmap(), alt,
        Modifier.fillMaxWidth().drawWithContent { clipRect(bottom = size.height * reveal.value) { this@drawWithContent.drawContent() } }
            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp)),
        contentScale = ContentScale.FillWidth,
    )
    else FileChip(ic.file, alt.ifEmpty { src }, null)
}

@Composable
fun AttachmentRow(id: String, name: String, size: Long) {
    val api = LocalNotesApi.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    FileChip(ic.clip, name, size.takeIf { it > 0 }?.let(::sizeText), onClick = api?.let { { scope.launch { openAttachment(ctx, it, id, name) } } })
}

@Composable
fun LinkRow(url: String) {
    val ctx = LocalContext.current
    val ok = url.startsWith("https://") || url.startsWith("http://")
    FileChip(ic.link, url, null, onClick = if (ok) ({ runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }) else null)
}

@Composable
private fun FileChip(icon: Int, title: String, sub: String?, onClick: (() -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp)).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Ic(icon, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(title, Modifier.padding(start = 12.dp).weight(1f), style = MaterialTheme.typography.bodyMedium, maxLines = 2)
        sub?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

private fun sizeText(b: Long) = when { b >= 1 shl 20 -> "%.1f MB".format(b / 1048576.0); b >= 1024 -> "${b / 1024} kB"; else -> "$b B" }

/** Downloads to the cache and hands it to whatever app opens that kind of file. The name on disk is the id plus the extension, never the note's text. */
private suspend fun openAttachment(ctx: Context, api: NotesApi, id: String, name: String) {
    if (!UUID_FORMAT.matches(id)) return // the id comes from note text and becomes a file name
    val ext = name.substringAfterLast('.', "").filter { it.isLetterOrDigit() }.take(8)
    val file = withContext(Dispatchers.IO) {
        runCatching { File(ctx.cacheDir, "attachments").apply { mkdirs() }.let { File(it, if (ext.isEmpty()) id else "$id.$ext") }.also { it.writeBytes(api.fileBytes(id)) } }.getOrNull()
    } ?: return
    val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", file)
    val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.lowercase()) ?: "application/octet-stream"
    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)) }
}
