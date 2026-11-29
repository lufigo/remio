package cz.remio.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.foundation.clickable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.model.SearchScope
import cz.remio.core.model.searchTasks

@Composable
fun SearchScreen(vm: MainViewModel, onOpen: (String) -> Unit) {
    val data by vm.data.collectAsStateWithLifecycle()
    val d = data ?: return
    var query by rememberSaveable { mutableStateOf("") }
    var scope by rememberSaveable { mutableStateOf(SearchScope.ALL) }
    val found = searchTasks(d.tasks, d.tagsOf, query, scope)
    val names = d.lists.associate { it.id to it.name }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        OutlinedTextField(
            query, { query = it }, Modifier.fillMaxWidth().padding(16.dp), singleLine = true, shape = androidx.compose.foundation.shape.CircleShape,
            placeholder = { Text(stringResource(R.string.search_hint)) }, leadingIcon = { Ic(R.drawable.ic_search) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        )
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp)) {
            listOf(SearchScope.ALL to R.string.all, SearchScope.OPEN to R.string.scope_open, SearchScope.DONE to R.string.done).forEach { (sc, label) ->
                FilterChip(scope == sc, { scope = sc }, label = { Text(stringResource(label)) })
            }
        }
        if (query.isNotBlank() && found.isEmpty()) Text(stringResource(R.string.no_results), Modifier.padding(32.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        LazyColumn(Modifier.weight(1f)) {
            items(found, key = { it.id }) { t ->
                TaskRow(t, emptyList(), names[t.listId], MaterialTheme.colorScheme.primary, d.today, onToggle = { vm.toggleDone(t) }, tags = d.tagsOf[t.id].orEmpty(),
                    modifier = Modifier.clickable { onOpen("task:${t.id}") })
            }
        }
    }
}
