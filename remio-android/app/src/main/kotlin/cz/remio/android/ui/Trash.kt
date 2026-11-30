package cz.remio.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.HorizontalDivider
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R

/** Deleted tasks and lists for 30 days. There is deliberately no "empty trash": it would clash with the retention rule (D-015). */
@Composable
fun TrashScreen(vm: MainViewModel, onBack: () -> Unit) {
    val data by vm.data.collectAsStateWithLifecycle()
    val d = data ?: return
    val ctx = androidx.compose.ui.platform.LocalContext.current
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.trash), Modifier.padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
        }
        Note(stringResource(R.string.trash_info), Modifier.padding(start = 8.dp))
        if (d.trash.isEmpty()) Text(stringResource(R.string.trash_empty), Modifier.padding(32.dp), style = MaterialTheme.typography.titleMedium)
        val lists = d.trash.filter { it.kind == "list" }
        val tasks = d.trash.filter { it.kind == "task" }
        val color = MaterialTheme.colorScheme.primary
        LazyColumn(Modifier.weight(1f)) {
            if (lists.isNotEmpty()) item("hl") { GroupHeader(stringResource(R.string.lists)) }
            items(lists, key = { "l" + it.id }) { item -> androidx.compose.foundation.layout.Box(rowMotion()) { TrashRow(item, vm, color, listIcon = true) } }
            if (tasks.isNotEmpty()) item("ht") { GroupHeader(stringResource(R.string.tasks)) }
            items(tasks, key = { "t" + it.id }) { item ->
                Column(rowMotion()) {
                TrashRow(item, vm, color, listIcon = false)
                if (item.id != tasks.last().id) HorizontalDivider(Modifier.padding(start = 56.dp, end = 16.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = .5f))
                }
            }
        }
    }
    @Suppress("UNUSED_VARIABLE") val unused = ctx
}

@Composable
private fun TrashRow(item: cz.remio.core.model.TrashItem, vm: MainViewModel, color: androidx.compose.ui.graphics.Color, listIcon: Boolean) {
    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        if (listIcon) ListCircle(color, null) else androidx.compose.foundation.layout.Box(Modifier.size(24.dp).border(2.dp, color, androidx.compose.foundation.shape.CircleShape))
        Column(Modifier.weight(1f)) {
            Text(item.title.ifBlank { "…" }, style = MaterialTheme.typography.bodyLarge)
            val extra = listOfNotNull(
                stringResource(R.string.trash_days_left, item.daysLeft),
                item.where.ifBlank { null },
                if (item.subtasks > 0) stringResource(if (item.kind == "list") R.string.trash_tasks else R.string.trash_subtasks, item.subtasks) else null,
            )
            Text(extra.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        TextButton({ vm.restoreItem(item) }) { Text(stringResource(R.string.restore), style = MaterialTheme.typography.labelLarge) }
    }
}
