package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R

/** Rename, recolour or delete a tag. The same name in several lists counts as one tag here (the web does the same). */
@Composable
fun TagsScreen(vm: MainViewModel, onBack: () -> Unit, notify: (String, () -> Unit) -> Unit) {
    val data by vm.data.collectAsStateWithLifecycle()
    val d = data ?: return
    var editing by remember { mutableStateOf<String?>(null) }
    val groups = d.tags.groupBy { it.key }.toSortedMap()
    val used = d.tagsOf.values.flatten().groupingBy { it.key }.eachCount()
    val tagDeleted = stringResource(R.string.tag_deleted)

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.back, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.tags), style = MaterialTheme.typography.titleLarge)
        }
        if (groups.isEmpty()) Text(stringResource(R.string.tags_empty), Modifier.padding(32.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        LazyColumn(Modifier.weight(1f)) {
            items(groups.entries.toList(), key = { it.key }) { (key, tags) ->
                val first = tags.first()
                Row(Modifier.fillMaxWidth().clickable { editing = key }.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(20.dp).clip(CircleShape).background(parseColor(first.color, MaterialTheme.colorScheme.tertiary)))
                    Text("#" + first.name, Modifier.weight(1f).padding(start = 16.dp))
                    Text((used[key] ?: 0).toString(), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }

    editing?.let { key ->
        val tag = groups[key]?.firstOrNull()
        if (tag == null) { editing = null } else {
            var name by remember(key) { mutableStateOf(tag.name) }
            AlertDialog(
                onDismissRequest = { editing = null }, title = { Text("#" + tag.name) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        OutlinedTextField(name, { name = it }, label = { Text(stringResource(R.string.title)) }, singleLine = true)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ListColors.take(6).forEach { c ->
                                Box(Modifier.size(32.dp).clip(CircleShape).background(parseColor(c, Color.Gray)).clickable { vm.setTagColor(key, c) }, Alignment.Center) {
                                    if (tag.color.equals(c, true)) Ic(ic.check, tint = Color.White, size = 18.dp)
                                }
                            }
                        }
                    }
                },
                confirmButton = { TextButton({ vm.renameTag(key, name); editing = null }, enabled = name.isNotBlank()) { Text(stringResource(R.string.save)) } },
                dismissButton = {
                    Row {
                        TextButton({ editing = null; val gone = vm.deleteTag(key); notify(tagDeleted) { vm.restoreTags(gone) } }) { Text(stringResource(R.string.delete), color = MaterialTheme.colorScheme.error) }
                        TextButton({ editing = null }) { Text(stringResource(R.string.cancel)) }
                    }
                },
            )
        }
    }
}
