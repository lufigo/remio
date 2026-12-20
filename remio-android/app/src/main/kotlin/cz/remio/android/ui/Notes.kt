package cz.remio.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.key
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.android.auth.Auth
import cz.remio.core.net.runLiveSync
import cz.remio.core.notes.NColl
import cz.remio.core.notes.NNode
import cz.remio.core.notes.NoteTree
import cz.remio.core.notes.NotesApi
import cz.remio.core.notes.NotesStore
import cz.remio.core.notes.SharedNote
import kotlinx.coroutines.launch

/** Where the notes module is: the tree, the trash, or a note (D-064). */
private sealed interface Page {
    data object Tree : Page
    data object Trash : Page
    data class Note(val id: String) : Page
    data class History(val id: String) : Page
    data class Comments(val id: String) : Page
    data class Share(val collection: Boolean, val id: String) : Page
    data object Search : Page
    data object PropSettings : Page
}

private sealed interface Row {
    val key: String
    data class Coll(val c: NColl) : Row { override val key = "c${c.id}" }
    data class Node(val n: NNode, val depth: Int, val open: Boolean) : Row { override val key = n.id }
    data class Shared(val s: SharedNote) : Row { override val key = "s${s.id}" }
    data object SharedHeader : Row { override val key = "sh" }
    data object SharedEmpty : Row { override val key = "se" }
}

private fun rows(t: NoteTree, expanded: Set<String>, alwaysShared: Boolean): List<Row> = buildList {
    fun walk(cid: String, parent: String?, depth: Int) {
        for (n in t.kids(cid, parent)) {
            val open = n.kind == "folder" && n.id in expanded
            add(Row.Node(n, depth, open))
            if (open) walk(cid, n.id, depth + 1)
        }
    }
    for (c in t.collections) { add(Row.Coll(c)); if (c.id in expanded) walk(c.id, null, 0) }
    if (t.data.shared.isNotEmpty() || alwaysShared) { add(Row.SharedHeader); if (t.data.shared.isEmpty()) add(Row.SharedEmpty); t.data.shared.forEach { add(Row.Shared(it)) } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotesScreen(vm: MainViewModel, initial: String = "", onBack: () -> Unit, onOpenTask: (String) -> Unit = {}, newNote: Int = 0, go: Pair<Int, String> = 0 to "", bar: Boolean = true, onPage: (String) -> Unit = {}, onSettings: () -> Unit = {}, onCalendar: () -> Unit = {}) {
    val auth = vm.auth.collectAsState().value as? Auth.LoggedIn ?: return
    val store = remember(auth.conn) { NotesStore(NotesApi(auth.conn), vm.notesCache) }
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    var stack by remember { mutableStateOf(listOf(initial.takeIf { it.isNotEmpty() }?.let(Page::Note) ?: Page.Tree)) }
    val page = stack.last()
    fun push(p: Page) { stack = stack + p }
    fun pop() { if (stack.size > 1) stack = stack.dropLast(1) else if (initial.isNotEmpty() && page is Page.Note) onBack() else stack = listOf(Page.Tree) }
    var expanded by rememberSaveable { mutableStateOf(emptySet<String>().toList()) }
    val open = expanded.toSet()
    val tree by store.tree.collectAsState()
    val error by store.error.collectAsState()
    val lists = vm.data.collectAsState().value?.lists.orEmpty().map { it.id to it.name }

    LaunchedEffect(store) { store.refresh() }
    // the rail's "new" and "search" buttons act on the notes while they are open
    var seenNew by remember { mutableStateOf(newNote) }
    var seenGo by remember { mutableStateOf(go.first) }
    /** A new note in the first collection that can be written to, opened at once. */
    suspend fun createNote() {
        val cid = (tree ?: store.tree.value)?.collections?.firstOrNull { it.canEdit }?.id ?: return
        store.create(cid, null, "note", "")?.let { id -> expanded = expanded + cid; stack = listOf(Page.Tree, Page.Note(id)) }
    }
    LaunchedEffect(newNote) {
        if (newNote == seenNew) return@LaunchedEffect
        seenNew = newNote
        createNote()
    }
    LaunchedEffect(go) {
        if (go.first == seenGo) return@LaunchedEffect
        seenGo = go.first
        stack = listOf(when (go.second) { "search" -> Page.Search; "trash" -> Page.Trash; "props" -> Page.PropSettings; else -> Page.Tree })
    }
    val pageName = when (page) { Page.Search -> "search"; Page.Trash -> "trash"; Page.PropSettings -> "props"; Page.Tree, is Page.Note -> "tree"; else -> "" }
    LaunchedEffect(pageName) { onPage(pageName) }
    LaunchedEffect(store) { runLiveSync(auth.conn, type = "notes") { store.refresh() } }
    val errText = error?.let { stringResource(errRes(it)) }
    LaunchedEffect(error) { errText?.let { snack.showSnackbar(it); store.clearError() } }
    BackHandler(stack.size > 1 || page != Page.Tree) { pop() }

    fun toggle(id: String) { expanded = if (id in open) expanded - id else expanded + id }
    val undoLabel = stringResource(R.string.undo)
    val deletedText = stringResource(R.string.notes_deleted)
    fun trashed(restore: suspend () -> Unit) = scope.launch {
        if (snack.showSnackbar(deletedText, undoLabel, duration = androidx.compose.material3.SnackbarDuration.Long) == SnackbarResult.ActionPerformed) restore()
    }

    val ctx = androidx.compose.ui.platform.LocalContext.current
    fun exportOf(get: suspend () -> Pair<ByteArray, String>) { scope.launch { runCatching { get() }.onSuccess { (b, n) -> shareExport(ctx, b, n) }.onFailure { store.report(it) } } }
    var importInto by remember { mutableStateOf<String?>(null) }
    val importedText = stringResource(R.string.notes_import_done)
    val pickImport = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.GetContent()) { uri ->
        val target = importInto; importInto = null
        if (uri != null && target != null) scope.launch {
            val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { runCatching { ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull() } ?: return@launch
            val name = ctx.contentResolver.query(uri, null, null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(c.getColumnIndexOrThrow(android.provider.OpenableColumns.DISPLAY_NAME)) else null } ?: "import.md"
            runCatching { store.api.import(target, null, name, bytes) }.onSuccess { snack.showSnackbar(importedText) }.onFailure { store.report(it) }
            store.refresh()
        }
    }
    val title = when (val p = page) {
        Page.Tree -> stringResource(R.string.notes_title)
        Page.Trash -> stringResource(R.string.trash)
        is Page.Note -> tree?.node(p.id)?.title ?: tree?.shared(p.id)?.title ?: ""
        is Page.History -> stringResource(R.string.notes_history)
        is Page.Comments -> stringResource(R.string.notes_comments)
        is Page.Share -> stringResource(R.string.notes_share)
        Page.Search -> stringResource(R.string.notes_search)
        Page.PropSettings -> stringResource(R.string.notes_prop_settings)
    }
    Scaffold(
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            if (page != Page.Search && !(bar && page == Page.Tree)) TopAppBar(
                title = { if (page == Page.Tree) Text(stringResource(R.string.notes_collections)) else Text(title.ifEmpty { stringResource(R.string.notes_untitled) }, maxLines = 1) },
                navigationIcon = { if (page != Page.Tree) IconButton({ if (stack.size == 1) onBack() else pop() }) { Ic(ic.back, description = stringResource(R.string.back)) } },
                actions = {
                    (page as? Page.Note)?.let { n -> Menu {
                        item(R.string.notes_comments) { push(Page.Comments(n.id)) }
                        item(R.string.notes_history) { push(Page.History(n.id)) }
                        item(R.string.notes_share) { push(Page.Share(false, n.id)) }
                        item(R.string.notes_export) { exportOf { store.api.exportNode(n.id) to (tree?.node(n.id)?.title ?: "") } }
                    } }
                },
            )
        },
        floatingActionButton = {
            // like "New task" on the task home: on the phone the tree has the button, wide screens have it in the rail
            if (bar && page == Page.Tree) androidx.compose.material3.ExtendedFloatingActionButton({ scope.launch { createNote() } }, containerColor = NotesColor, contentColor = Color.White) {
                Ic(ic.plus); Text(stringResource(R.string.notes_new_note), Modifier.padding(start = 12.dp))
            }
        },
        bottomBar = {
            val tabs = listOf(Page.Tree to (ic.folder to R.string.notes_title), Page.Search to (ic.search to R.string.search), Page.Trash to (ic.trash to R.string.trash), Page.PropSettings to (ic.tag to R.string.notes_prop_settings))
            if (bar && stack.size == 1 && tabs.any { it.first == page }) androidx.compose.material3.NavigationBar {
                for ((p, v) in tabs) NavigationBarItem(page == p, { stack = listOf(p) }, icon = { Ic(v.first) }, label = { Text(stringResource(v.second), maxLines = 1) })
            }
        },
    ) { pad ->
        val t = tree
        val treePane: @Composable () -> Unit = {
            val offline by store.offline.collectAsState()
            if (t != null) Column {
              if (offline) Text(stringResource(R.string.notes_tree_offline), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
              Box(Modifier.weight(1f)) { TreePage(t, store, open, ::toggle, { if (bar) push(Page.Note(it)) else stack = listOf(Page.Tree, Page.Note(it)) }, ::trashed, { id -> expanded = expanded + id }, { coll, id -> push(Page.Share(coll, id)) }, { importInto = it; pickImport.launch("*/*") }, { c -> exportOf { store.api.exportCollection(c.id) to c.name } },
                top = if (bar) ({ ModuleSearchBar(Module.NOTES, auth.name, rail = false, onModule = { if (it == Module.TASKS) onBack() else onCalendar() }, onSearch = { stack = listOf(Page.Search) }, onSettings = onSettings) }) else null,
                onNewCollection = { name -> scope.launch { store.createCollection(name)?.let { expanded = expanded + it } } },
            ) }
            }
        }
        val noteLink: (String) -> Unit = { push(Page.Note(it)) }
        Box(Modifier.padding(pad).consumeWindowInsets(pad).fillMaxSize().imePadding()) { // the keyboard pushes the comment box and the toolbar up
            when (val p = page) {
                // wide screens: the tree stays on the left, the open note (or a hint) on the right
                Page.Tree, is Page.Note -> if (bar) { if (p is Page.Note) NoteView(auth, store, p.id, lists, { listId, title -> vm.addTask(listId, title) }, noteLink) else treePane() }
                else Row(Modifier.fillMaxSize()) {
                    Box(Modifier.width(340.dp).fillMaxHeight()) { treePane() }
                    androidx.compose.material3.VerticalDivider()
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        if (p is Page.Note) key(p.id) { NoteView(auth, store, p.id, lists, { listId, title -> vm.addTask(listId, title) }, noteLink) }
                        else Text(stringResource(R.string.notes_pick), Modifier.align(Alignment.Center), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                Page.Trash -> TrashPage(store)
                is Page.History -> HistoryPage(store.api, p.id, canEdit = t?.roleOf(p.id)?.let { it != "viewer" } == true, failed = { store.report(it) })
                is Page.Share -> SharePage(store.api, auth.api, auth.serverUrl, p.collection, p.id, auth.userId, canManage = if (p.collection) t?.collection(p.id)?.isOwner == true else t?.roleOf(p.id)?.let { it != "viewer" } == true, failed = { store.report(it) })
                Page.Search -> SearchScreen(vm, onBack = { stack = listOf(Page.Tree) }, onOpen = { onOpenTask(it.substringAfter(":")) }, onOpenNote = { push(Page.Note(it)) }, inNotes = true)
                Page.PropSettings -> PropSettingsPage(store.api) { store.report(it) }
                is Page.Comments -> CommentsPage(store.api, p.id, auth.userId, canResolve = t?.roleOf(p.id)?.let { it != "viewer" } == true, failed = { store.report(it) })
            }
        }
    }
}

private fun errRes(code: String) = when (code) {
    "forbidden", "not_found" -> R.string.notes_err_forbidden
    "network" -> R.string.notes_err_network
    "cycle" -> R.string.notes_err_cycle
    "parent_trashed" -> R.string.notes_err_parent_trashed
    else -> R.string.notes_err_generic
}

@Composable
private fun TreePage(
    t: NoteTree, store: NotesStore, expanded: Set<String>, toggle: (String) -> Unit, openNote: (String) -> Unit,
    trashed: (suspend () -> Unit) -> Unit, expand: (String) -> Unit, share: (Boolean, String) -> Unit, import: (String) -> Unit, export: (NColl) -> Unit,
    top: (@Composable () -> Unit)? = null, onNewCollection: ((String) -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    val tabler = rememberTabler()
    val copyOf = stringResource(R.string.notes_copy_of, "%s")
    var dialog by remember { mutableStateOf<(@Composable () -> Unit)?>(null) }
    fun ask(title: String, initial: String = "", ok: (String) -> Unit) { dialog = { TextDialog(title, initial, { dialog = null }, ok) } }
    fun createIn(cid: String, parent: String?, kind: String, title: String) = scope.launch {
        val id = store.create(cid, parent, kind, title) ?: return@launch
        expand(cid); parent?.let(expand)
        if (kind == "note") openNote(id)
    }
    val items = rows(t, expanded, alwaysShared = top != null)
    var newColl by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize()) {
        top?.let { item("top") { it() } }
        if (onNewCollection != null) item("mine") {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.notes_my_collections), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                // the label is small: the 48 dp area around it takes the tap (Fitts)
                Text(stringResource(R.string.notes_new_collection), Modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(8.dp)).clickable { newColl = true }.heightIn(min = 48.dp).wrapContentHeight(Alignment.CenterVertically).padding(horizontal = 8.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
        }
        items(items, key = { it.key }) { row ->
            when (row) {
                Row.SharedEmpty -> Text(stringResource(R.string.notes_shared_empty), Modifier.padding(horizontal = 16.dp, vertical = 8.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row.SharedHeader -> Text(stringResource(R.string.notes_shared_with_me), Modifier.padding(start = 16.dp, top = 24.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                is Row.Shared -> Fr(ic.file, row.s.title.ifEmpty { stringResource(R.string.notes_untitled) }, sub = row.s.sharedBy, onClick = { openNote(row.s.id) })
                is Row.Coll -> {
                    val c = row.c
                    Fr(
                        title = c.name, sub = if (c.canEdit) null else stringResource(R.string.notes_read_only), subColor = MaterialTheme.colorScheme.onSurfaceVariant,
                        leading = { val i = tabler?.get(c.icon); Box(Modifier.size(40.dp).clip(androidx.compose.foundation.shape.CircleShape).background(parseColor(c.color, MaterialTheme.colorScheme.primary)), Alignment.Center) { if (i != null) TablerIcon(i, tint = Color.White, size = 22.dp) else Ic(ic.folder, tint = Color.White, size = 22.dp) } }, onClick = { toggle(c.id) },
                        trailing = {
                            Ic(ic.chevron, Modifier.rotate(if (c.id in expanded) 90f else 0f), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Menu {
                                if (c.canEdit) {
                                    item(R.string.notes_new_note) { createIn(c.id, null, "note", "") }
                                    item(R.string.notes_new_folder) { ask(it, "") { n -> createIn(c.id, null, "folder", n) } }
                                }
                                item(R.string.notes_share) { share(true, c.id) }
                                if (c.isOwner) item(R.string.notes_rename) { ask(it, c.name) { n -> scope.launch { store.renameCollection(c, n) } } }
                                more {
                                    if (c.isOwner) item(R.string.notes_style) { dialog = { StyleDialog(c.color, c.icon, { dialog = null }) { col, icn -> dialog = null; scope.launch { store.styleCollection(c, col, icn) } } } }
                                    if (c.canEdit) item(R.string.notes_import) { import(c.id) }
                                    item(R.string.notes_export) { export(c) }
                                }
                                if (c.isOwner) delete { scope.launch { if (store.deleteCollection(c)) trashed { store.restoreCollection(c.id) } } }
                            }
                        },
                    )
                }
                is Row.Node -> NodeRow(row, t, tabler, toggle, openNote) { n ->
                    val writable = t.collection(n.collectionId)?.canEdit == true
                    Menu {
                        if (writable) {
                            if (n.kind == "folder") {
                                item(R.string.notes_new_note) { createIn(n.collectionId, n.id, "note", "") }
                                item(R.string.notes_new_folder) { ask(it, "") { x -> createIn(n.collectionId, n.id, "folder", x) } }
                            }
                            if (n.isNote && n.template) item(R.string.notes_from_template) { scope.launch { store.fromTemplate(n, n.parentId)?.let(openNote) } }
                            if (n.isNote) item(R.string.notes_share) { share(false, n.id) }
                            item(R.string.notes_rename) { ask(it, n.title) { x -> scope.launch { store.rename(n, x) } } }
                            item(R.string.notes_move) { dialog = { MoveDialog(t, n, { dialog = null }) { cid, parent -> scope.launch { store.move(n, cid, parent) } } } }
                            if (n.isNote) item(R.string.notes_duplicate) { scope.launch { store.duplicate(n, copyOf.format(n.title.ifEmpty { "…" })) } }
                            more {
                                item(R.string.notes_style) { dialog = { StyleDialog(n.color, n.icon, { dialog = null }) { col, icn -> dialog = null; scope.launch { store.styleNode(n, col, icn) } } } }
                                if (!n.isNote) item(R.string.notes_duplicate) { scope.launch { store.duplicate(n, copyOf.format(n.title.ifEmpty { "…" })) } }
                                if (n.isNote) item(if (n.template) R.string.notes_template_off else R.string.notes_template_on) { scope.launch { store.setTemplate(n, !n.template) } }
                            }
                            delete { scope.launch { if (store.delete(n)) trashed { store.restoreNode(n.id) } } }
                        }
                    }
                }
            }
        }
    }
    dialog?.invoke()
    if (newColl) TextDialog(stringResource(R.string.notes_new_collection), "", { newColl = false }) { onNewCollection?.invoke(it) }
}

@Composable
private fun NodeRow(row: Row.Node, t: NoteTree, tabler: cz.remio.core.model.TablerIndex?, toggle: (String) -> Unit, openNote: (String) -> Unit, menu: @Composable (NNode) -> Unit) {
    val n = row.n
    val icon = tabler?.get(n.icon)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { if (n.kind == "folder") toggle(n.id) else openNote(n.id) }.padding(start = 16.dp + 20.dp * row.depth + 20.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        val tint = parseColor(n.color, MaterialTheme.colorScheme.onSurfaceVariant)
        when {
            icon != null -> TablerIcon(icon, tint = tint)
            n.kind == "folder" -> Ic(ic.folder, tint = tint)
            else -> Ic(if (n.template) ic.template else ic.file, tint = tint)
        }
        Text(n.title.ifEmpty { stringResource(R.string.notes_untitled) }, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1)
        if (n.kind == "folder") Ic(ic.chevron, Modifier.rotate(if (row.open) 90f else 0f), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        menu(n)
    }
}

/** A "more" button with a dropdown; entries are added with [MenuScope.item]. */
class MenuScope internal constructor(private val text: (Int) -> String) {
    internal val entries = mutableListOf<Pair<Int, () -> Unit>>()
    internal val rare = mutableListOf<Pair<Int, () -> Unit>>()
    internal var delete: (() -> Unit)? = null
    private var target = entries
    /** The action gets the entry's own label, handy as the title of the dialog it opens. */
    fun item(label: Int, action: (String) -> Unit) { target += label to { action(text(label)) } }
    /** Entries used rarely: they wait behind More, so the menu has a few choices to read (Hick). */
    fun more(build: MenuScope.() -> Unit) { target = rare; build(); target = entries }
    /** Delete goes last, apart and in red. */
    fun delete(action: () -> Unit) { delete = action }
}
@Composable
private fun Menu(build: MenuScope.() -> Unit) {
    var open by remember { mutableStateOf(false) }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = MenuScope(ctx::getString).apply(build)
    var deep by remember { mutableStateOf(false) }
    if (scope.entries.isEmpty() && scope.rare.isEmpty() && scope.delete == null) return
    Box {
        IconButton({ deep = false; open = true }) { Ic(ic.dots, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.more)) }
        DropdownMenu(open, { open = false }) {
            if (deep) {
                DropdownMenuItem({ Text(stringResource(R.string.more)) }, { deep = false }, leadingIcon = { Ic(ic.back) })
                androidx.compose.material3.HorizontalDivider()
                scope.rare.forEach { (label, action) -> DropdownMenuItem({ Text(stringResource(label)) }, { open = false; action() }) }
            } else {
                scope.entries.forEach { (label, action) -> DropdownMenuItem({ Text(stringResource(label)) }, { open = false; action() }) }
                if (scope.rare.isNotEmpty()) DropdownMenuItem({ Text(stringResource(R.string.more)) }, { deep = true }, trailingIcon = { Ic(ic.chevron) })
                scope.delete?.let { del ->
                    if (scope.entries.isNotEmpty() || scope.rare.isNotEmpty()) androidx.compose.material3.HorizontalDivider()
                    DropdownMenuItem({ Text(stringResource(R.string.delete), color = MaterialTheme.colorScheme.error) }, { open = false; del() })
                }
            }
        }
    }
}

@Composable
private fun TextDialog(title: String, initial: String, onDismiss: () -> Unit, onOk: (String) -> Unit) {
    var text by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(title) },
        text = { OutlinedTextField(text, { text = it }, singleLine = true, label = { Text(stringResource(R.string.notes_name)) }) },
        confirmButton = { TextButton({ onDismiss(); onOk(text.trim()) }, enabled = text.isNotBlank()) { Text(stringResource(R.string.ok)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/** Pick a folder (or the top of a collection) to move a note or folder into. */
@Composable
private fun MoveDialog(t: NoteTree, moving: NNode, onDismiss: () -> Unit, onPick: (String, String?) -> Unit) {
    val owner = t.collection(moving.collectionId)?.isOwner == true
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.notes_move)) },
        text = {
            LazyColumn {
                for (c in t.collections.filter { it.id == moving.collectionId || (owner && it.canEdit) }) {
                    item("c${c.id}") { Text(c.name, Modifier.fillMaxWidth().clickable { onDismiss(); onPick(c.id, null) }.padding(vertical = 12.dp), style = MaterialTheme.typography.titleSmall) }
                    fun folders(parent: String?, depth: Int): List<Pair<NNode, Int>> = t.kids(c.id, parent).filter { it.kind == "folder" && !t.descendsFrom(it.id, moving.id) }.flatMap { listOf(it to depth) + folders(it.id, depth + 1) }
                    items(folders(null, 1), key = { it.first.id }) { (f, d) ->
                        Text(f.title.ifEmpty { stringResource(R.string.notes_untitled) }, Modifier.fillMaxWidth().clickable { onDismiss(); onPick(c.id, f.id) }.padding(start = 16.dp * d, top = 12.dp, bottom = 12.dp))
                    }
                    item("d${c.id}") { HorizontalDivider() }
                }
            }
        },
        confirmButton = {}, dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun TrashPage(store: NotesStore) {
    val trash by store.trash.collectAsState()
    val scope = rememberCoroutineScope()
    LazyColumn(Modifier.fillMaxSize()) {
        item { Note(stringResource(R.string.notes_trash_info), Modifier.padding(top = 12.dp)) }
        items(trash.collections, key = { "c" + it.id }) { c ->
            Fr(ic.folder, c.name, trailing = { TextButton({ scope.launch { store.restoreCollection(c.id) } }) { Text(stringResource(R.string.restore)) } })
        }
        items(trash.nodes, key = { it.id }) { n ->
            Fr(if (n.kind == "folder") ic.folder else ic.file, n.title.ifEmpty { stringResource(R.string.notes_untitled) }, trailing = { TextButton({ scope.launch { store.restoreNode(n.id) } }) { Text(stringResource(R.string.restore)) } })
        }
    }
}


/** Colour and Tabler icon of a collection or folder or note (same pickers as for task lists); "No colour" and the default icon clear them. */
@Composable
private fun StyleDialog(color: String?, icon: String?, onDismiss: () -> Unit, onSave: (String?, String?) -> Unit) {
    var col by remember { mutableStateOf(color) }
    var icn by remember { mutableStateOf(icon) }
    var picker by remember { mutableStateOf(false) }
    val tabler = rememberTabler()
    val shown = parseColor(col, MaterialTheme.colorScheme.primary)
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.notes_style)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (c in ListColors.take(6)) Box(Modifier.size(32.dp).clip(androidx.compose.foundation.shape.CircleShape).background(parseColor(c, Color.Gray)).clickable { col = c }, Alignment.Center) { if (c == col) Ic(ic.check, tint = Color.White, size = 18.dp) }
                }
                Row(Modifier.fillMaxWidth().clickable { picker = true }, verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(androidx.compose.foundation.shape.CircleShape).background(shown), Alignment.Center) { ListIcon(tabler?.get(icn), 22.dp) }
                    Text(stringResource(R.string.icon), Modifier.weight(1f).padding(start = 16.dp)); Text(icn ?: stringResource(R.string.icon_default), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (col != null) TextButton({ col = null }) { Text(stringResource(R.string.notes_style_none)) }
            }
        },
        confirmButton = { TextButton({ onSave(col, icn) }) { Text(stringResource(R.string.save)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
    if (picker) IconPickerDialog(icn, shown, { picker = false }) { icn = it; picker = false }
}
