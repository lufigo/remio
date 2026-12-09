package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.model.SearchScope
import cz.remio.core.model.searchTasks

@Composable
fun SearchScreen(vm: MainViewModel, onBack: () -> Unit, onOpen: (String) -> Unit, onOpenNote: (String) -> Unit = {}, inNotes: Boolean = false) {
    val data by vm.data.collectAsStateWithLifecycle()
    val archive by vm.archive.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val d = data ?: return
    var query by rememberSaveable { mutableStateOf("") }
    var scope by rememberSaveable { mutableStateOf(SearchScope.ALL) }
    var listFilter by rememberSaveable { mutableStateOf<String?>(null) }
    var tagFilter by rememberSaveable { mutableStateOf<String?>(null) }
    var listMenu by remember { mutableStateOf(false) }
    var tagMenu by remember { mutableStateOf(false) }
    var withArchive by rememberSaveable { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    // global search: notes (full text on the server) next to the tasks, in both modules
    val auth = vm.auth.collectAsStateWithLifecycle().value as? cz.remio.android.auth.Auth.LoggedIn
    val notesApi = remember(auth?.conn) { auth?.conn?.let { cz.remio.core.notes.NotesApi(it) } }
    var noteHits by remember { mutableStateOf(emptyList<cz.remio.core.notes.NoteHit>()) }
    LaunchedEffect(query, notesApi) {
        if (query.isBlank() || notesApi == null) noteHits = emptyList()
        else { kotlinx.coroutines.delay(250); noteHits = runCatching { notesApi.search(query.trim()) }.getOrDefault(emptyList()).take(8) }
    }
    LaunchedEffect(Unit) { focus.requestFocus() }
    val pool = d.tasks + if (withArchive) archive.tasks else emptyList()
    val found = searchTasks(pool, d.tagsOf, query, scope)
        .filter { listFilter == null || it.listId == listFilter }
        .filter { tagFilter == null || d.tagsOf[it.id]?.any { g -> g.key == tagFilter } == true }
    val open = found.filter { it.completedAt == null }
    val done = found.filter { it.completedAt != null }
    val listById = d.lists.associateBy { it.id }
    val archived = archive.tasks.map { it.id }.toSet()
    val onSv = MaterialTheme.colorScheme.onSurfaceVariant

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        // .search with a back arrow, the typed text and a clear button
        Row(
            Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 16.dp).fillMaxWidth().height(56.dp).clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onBack) { Ic(ic.back, tint = onSv, description = stringResource(R.string.back)) }
            BasicTextField(
                query, { query = it }, Modifier.weight(1f).padding(start = 4.dp).focusRequester(focus), singleLine = true,
                textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurface), cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                decorationBox = { inner -> Box { if (query.isEmpty()) Text(stringResource(R.string.search_hint), style = MaterialTheme.typography.bodyLarge, color = onSv); inner() } },
            )
            if (query.isNotEmpty()) IconButton({ query = "" }) { Ic(ic.x, tint = onSv, description = stringResource(R.string.clear)) }
        }
        // the filters are about tasks: in the notes they show only once tasks are among the results
        if (!inNotes || found.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(scope == SearchScope.ALL, { scope = SearchScope.ALL }, colors = chipColors(), label = { Text(stringResource(R.string.all)) }, leadingIcon = { if (scope == SearchScope.ALL) Ic(ic.check, size = 18.dp) })
            FilterChip(scope == SearchScope.OPEN, { scope = SearchScope.OPEN }, colors = chipColors(), label = { Text(stringResource(R.string.not_done)) }, leadingIcon = { if (scope == SearchScope.OPEN) Ic(ic.check, size = 18.dp) })
            FilterChip(scope == SearchScope.DONE, { scope = SearchScope.DONE }, colors = chipColors(), label = { Text(stringResource(R.string.done)) }, leadingIcon = { if (scope == SearchScope.DONE) Ic(ic.check, size = 18.dp) })
            Box {
                FilterChip(listFilter != null, { listMenu = true }, colors = chipColors(), label = { Text(listFilter?.let { listById[it]?.name } ?: stringResource(R.string.list)) })
                DropdownMenu(listMenu, { listMenu = false }) {
                    DropdownMenuItem({ Text(stringResource(R.string.all)) }, { listFilter = null; listMenu = false })
                    d.lists.forEach { l -> DropdownMenuItem({ Text(l.name) }, { listFilter = l.id; listMenu = false }) }
                }
            }
            Box {
                FilterChip(tagFilter != null, { tagMenu = true }, colors = chipColors(), label = { Text(tagFilter?.let { k -> "#" + (d.tags.find { it.key == k }?.name ?: k) } ?: stringResource(R.string.tag_filter)) })
                DropdownMenu(tagMenu, { tagMenu = false }) {
                    DropdownMenuItem({ Text(stringResource(R.string.all)) }, { tagFilter = null; tagMenu = false })
                    d.tags.distinctBy { it.key }.sortedBy { it.key }.forEach { g -> DropdownMenuItem({ Text("#" + g.name) }, { tagFilter = g.key; tagMenu = false }) }
                }
            }
        }
        if (query.isNotBlank() && found.isEmpty() && noteHits.isEmpty()) Text(stringResource(R.string.no_results), Modifier.padding(32.dp), color = onSv)
        LazyColumn(Modifier.weight(1f), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 16.dp)) {
            if (noteHits.isNotEmpty()) {
                item("n") { GroupHeader(stringResource(R.string.search_notes_group)) }
                items(noteHits, key = { "n" + it.id }) { h -> Fr(ic.file, h.title.ifEmpty { stringResource(R.string.notes_untitled) }, sub = h.snippet.ifEmpty { null }, subColor = onSv, onClick = { onOpenNote(h.id) }) }
            }
            if (open.isNotEmpty()) {
                item("o") { GroupHeader(stringResource(R.string.not_done_count, open.size)) }
                items(open, key = { it.id }) { t -> androidx.compose.foundation.layout.Box(rowMotion()) { SearchRow(vm, d, t, query, listById, onOpen, readOnly = false, last = t.id == open.last().id) } }
            }
            if (done.isNotEmpty()) {
                item("d") { GroupHeader(stringResource(R.string.done_count, done.size)) }
                items(done, key = { it.id }) { t -> androidx.compose.foundation.layout.Box(rowMotion()) { SearchRow(vm, d, t, query, listById, onOpen, readOnly = t.id in archived, last = t.id == done.last().id) } }
            }
            if (!inNotes || found.isNotEmpty()) item("a") {
                Column(Modifier.padding(16.dp)) {
                    FilledTonalButton({ withArchive = true; vm.loadArchive() }, Modifier.fillMaxWidth(), enabled = !archive.busy && archive.more) { Text(stringResource(R.string.search_archive), style = MaterialTheme.typography.labelLarge) }
                    Text(stringResource(R.string.archive_note_short), Modifier.padding(8.dp).fillMaxWidth(), style = MaterialTheme.typography.bodySmall, color = onSv, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                }
            }
        }
    }
    @Suppress("UNUSED_VARIABLE") val unused = ctx
}

@Composable
private fun SearchRow(vm: MainViewModel, d: cz.remio.android.Data, t: cz.remio.core.model.Task, query: String, lists: Map<String, cz.remio.core.model.TaskList>, onOpen: (String) -> Unit, readOnly: Boolean, last: Boolean) {
    TaskRow(
        t, emptyList(), lists[t.listId]?.name, parseColor(lists[t.listId]?.color, MaterialTheme.colorScheme.primary), d.today, onToggle = { vm.toggleDone(t) },
        tags = d.tagsOf[t.id].orEmpty(), readOnly = readOnly, highlight = query, modifier = Modifier.clickable(enabled = !readOnly) { onOpen("task:${t.id}") },
    )
    if (!last) HorizontalDivider(Modifier.padding(start = 56.dp, end = 16.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = .5f))
}
