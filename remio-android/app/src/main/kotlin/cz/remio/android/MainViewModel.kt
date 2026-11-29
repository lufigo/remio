package cz.remio.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.remio.android.auth.Auth
import cz.remio.android.auth.ServerProbe
import cz.remio.android.auth.SessionManager
import cz.remio.core.model.Smart
import cz.remio.core.model.Task
import cz.remio.core.model.TaskList
import cz.remio.core.model.advance
import cz.remio.core.model.inSmart
import cz.remio.core.model.toList
import cz.remio.core.model.toTask
import cz.remio.core.sync.Edit
import cz.remio.core.sync.Entities
import cz.remio.core.sync.FractionalIndex
import cz.remio.core.sync.Rec
import cz.remio.core.sync.SyncState
import cz.remio.core.sync.Uuid7
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import javax.inject.Inject

data class Data(val lists: List<TaskList>, val tasks: List<Task>, val today: String, val userId: String)

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class MainViewModel @Inject constructor(private val session: SessionManager) : ViewModel() {
    val auth: StateFlow<Auth> = session.auth

    private val loggedIn = session.auth.map { it as? Auth.LoggedIn }

    val data: StateFlow<Data?> = loggedIn.flatMapLatest { a ->
        if (a == null) flowOf(null) else a.repo.records.map { recs -> build(recs, a.userId) }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val syncState: StateFlow<SyncState> = loggedIn.flatMapLatest { it?.repo?.state ?: emptyFlow() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SyncState.Idle)
    val pending: StateFlow<Int> = loggedIn.flatMapLatest { it?.repo?.pending ?: flowOf(0) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    // login
    val probe = MutableStateFlow<Result<ServerProbe>?>(null)
    val loginError = MutableStateFlow<Int?>(null)
    var pendingRequest: net.openid.appauth.AuthorizationRequest? = null

    fun checkServer(input: String) = viewModelScope.launch { probe.value = null; probe.value = session.probe(input) }
    fun prepareLogin(p: ServerProbe, then: (net.openid.appauth.AuthorizationRequest) -> Unit) = viewModelScope.launch {
        loginError.value = null
        runCatching { session.authRequest(p) }.onSuccess { pendingRequest = it; then(it) }.onFailure { loginError.value = R.string.err_unreachable }
    }
    fun loginResult(serverUrl: String, code: String?, denied: Boolean) = viewModelScope.launch {
        val verifier = pendingRequest?.codeVerifier
        if (code == null || verifier == null) { loginError.value = if (denied) R.string.err_denied else R.string.err_login; return@launch }
        session.completeLogin(serverUrl, code, verifier).onFailure { loginError.value = R.string.err_login }.onSuccess { sync() }
    }
    fun signOut() = viewModelScope.launch { session.signOut() }
    fun reLogin() = session.expire()

    // sync: on open, by hand and after edits
    fun sync() { (session.auth.value as? Auth.LoggedIn)?.let { a -> viewModelScope.launch { a.repo.sync() } } }

    private fun edit(vararg e: Edit) {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        viewModelScope.launch { a.repo.commit(e.toList()); a.repo.sync() }
    }

    private fun build(recs: List<Rec>, userId: String): Data {
        val lists = recs.filter { it.entity == Entities.LIST && !it.isDeleted }.map { it.toList() }.sortedWith(compareBy({ it.position }, { it.id }))
        val live = lists.map { it.id }.toSet()
        val tasks = recs.filter { it.entity == Entities.TASK && !it.isDeleted && it.listId in live }.map { it.toTask() }
        return Data(lists, tasks, LocalDate.now().toString(), userId)
    }

    private fun str(s: String?): JsonElement = if (s == null) JsonNull else JsonPrimitive(s)

    private fun nextPosition(tasks: List<Task>, listId: String, parentId: String?): String =
        FractionalIndex.between(tasks.filter { it.listId == listId && it.parentId == parentId }.maxOfOrNull { it.position }, null)

    fun addTask(listId: String, title: String, parentId: String? = null) {
        val d = data.value ?: return
        val fields = mutableMapOf<String, JsonElement>("title" to JsonPrimitive(title.trim()), "position" to JsonPrimitive(nextPosition(d.tasks, listId, parentId)))
        parentId?.let { fields["parent_id"] = JsonPrimitive(it) }
        if (title.isNotBlank()) edit(Edit(Entities.TASK, Uuid7.generate(), listId, fields))
    }

    fun setFields(t: Task, fields: Map<String, JsonElement>) = edit(Edit(Entities.TASK, t.id, t.listId, fields))
    fun setDate(t: Task, date: String?) = setFields(t, mapOf("remind_date" to str(date)) + if (date == null) mapOf("remind_time" to JsonNull) else emptyMap())
    fun setTime(t: Task, time: String?) = setFields(t, mapOf("remind_time" to str(time)))

    /** SYNC.md: a recurring task gets a completion record for the occurrence plus the move to the next date, in one batch. */
    fun toggleDone(t: Task) {
        val d = data.value ?: return
        if (t.completedAt != null) { setFields(t, mapOf("completed_at" to JsonNull, "completed_by" to JsonNull)); return }
        val done = mapOf("completed_at" to JsonPrimitive(Instant.now().toString()), "completed_by" to JsonPrimitive(d.userId))
        val rule = t.rule
        if (t.recurring && rule != null) {
            val next = advance(rule, t.remindDate, d.today)
            edit(
                Edit(Entities.COMPLETION, Uuid7.generate(), t.listId, mapOf("task_id" to JsonPrimitive(t.id), "occurrence_date" to JsonPrimitive(t.remindDate ?: d.today)) + done),
                Edit(Entities.TASK, t.id, t.listId, if (next != null) mapOf("remind_date" to JsonPrimitive(next.date), "repeat_rule" to next.rule.toJson()) else done),
            )
        } else setFields(t, done)
    }

    /** Deleting goes to the trash (D-042) together with subtasks; [restoreTasks] is the Undo. Returns the ids to restore. */
    fun deleteTask(t: Task): List<Task> {
        val all = listOf(t) + (data.value?.tasks?.filter { it.parentId == t.id } ?: emptyList())
        edit(*all.map { Edit(Entities.TASK, it.id, it.listId, delete = true) }.toTypedArray())
        return all
    }
    fun restoreTasks(ts: List<Task>) = edit(*ts.map { Edit(Entities.TASK, it.id, it.listId, restore = true) }.toTypedArray()) // the parent first

    fun createList(name: String, color: String) {
        val d = data.value ?: return
        val id = Uuid7.generate()
        edit(Edit(Entities.LIST, id, id, mapOf("name" to JsonPrimitive(name.trim()), "color" to JsonPrimitive(color), "position" to JsonPrimitive(FractionalIndex.between(d.lists.lastOrNull()?.position, null)))))
    }
    fun deleteList(l: TaskList) = edit(Edit(Entities.LIST, l.id, l.id, delete = true))
    fun restoreList(l: TaskList) = edit(Edit(Entities.LIST, l.id, l.id, restore = true))
    fun completeAll(listId: String) { data.value?.tasks?.filter { it.listId == listId && it.completedAt == null && it.parentId == null }?.forEach(::toggleDone) }
}

fun smartOf(key: String): Smart? = runCatching { Smart.valueOf(key.uppercase()) }.getOrNull()
