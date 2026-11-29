package cz.remio.android.ui

import androidx.compose.foundation.layout.Column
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
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.trash), style = MaterialTheme.typography.titleLarge)
        }
        Text(stringResource(R.string.trash_info), Modifier.padding(horizontal = 16.dp, vertical = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        if (d.trash.isEmpty()) Text(stringResource(R.string.trash_empty), Modifier.padding(32.dp), style = MaterialTheme.typography.titleMedium)
        LazyColumn(Modifier.weight(1f)) {
            items(d.trash, key = { it.kind + it.id }) { item ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ic(if (item.kind == "list") ic.list else ic.circleCheck, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                        Text(item.title.ifBlank { "…" })
                        val extra = listOfNotNull(
                            item.where.ifBlank { null },
                            if (item.subtasks > 0) stringResource(if (item.kind == "list") R.string.trash_tasks else R.string.trash_subtasks, item.subtasks) else null,
                            stringResource(R.string.trash_days_left, item.daysLeft),
                        )
                        Text(extra.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    TextButton({ vm.restoreItem(item) }) { Text(stringResource(R.string.restore)) }
                }
            }
        }
    }
}
