package cz.remio.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.remio.android.auth.Auth
import cz.remio.android.auth.ServerProbe
import cz.remio.android.auth.SessionManager
import cz.remio.core.model.Membership
import cz.remio.core.model.Smart
import cz.remio.core.model.isOwner
import cz.remio.core.model.memberships
import cz.remio.core.model.Task
import cz.remio.core.model.TaskList
import cz.remio.core.model.inSmart
import cz.remio.core.model.toList
import cz.remio.core.model.toTask
import cz.remio.core.model.toggleDoneEdits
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
import java.time.LocalDate
import javax.inject.Inject

data class MemberUi(val id: String, val name: String, val owner: Boolean)

data class Data(
    val lists: List<TaskList>, val tasks: List<Task>, val today: String, val userId: String,
    val members: Map<String, List<Membership>> = emptyMap(), val myName: String = "",
) {
    fun shared(listId: String) = (members[listId]?.size ?: 0) > 1
    fun owned(listId: String) = members.isOwner(listId, userId)
}

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class MainViewModel @Inject constructor(private val session: SessionManager, val scheduler: cz.remio.android.reminders.ReminderScheduler) : ViewModel() {
    val auth: StateFlow<Auth> = session.auth

    private val loggedIn = session.auth.map { it as? Auth.LoggedIn }

    val data: StateFlow<Data?> = loggedIn.flatMapLatest { a ->
        if (a == null) flowOf(null) else a.repo.records.map { recs -> build(recs, a.userId, a.name) }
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

    fun testReminder(urgent: Boolean) = scheduler.set(
        cz.remio.core.model.Reminder("test:${System.currentTimeMillis()}", cz.remio.android.reminders.ReminderReceiver.TEST_TASK, cz.remio.core.model.ReminderKind.DUE, System.currentTimeMillis() + 10_000, urgent, "remio test"),
    )

    // sync: on open, by hand and after edits
    fun sync() { (session.auth.value as? Auth.LoggedIn)?.let { a -> viewModelScope.launch { a.repo.sync(); refreshMembers() } } }

    // sharing: names come from the members endpoint, fetched for shared lists whose membership changed
    val memberNames = MutableStateFlow<Map<String, List<MemberUi>>>(emptyMap())
    val toast = MutableStateFlow<Int?>(null)
    private val memberSig = mutableMapOf<String, String>()

    private suspend fun refreshMembers(force: String? = null) {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        val d = data.value ?: return
        for ((listId, ms) in d.members) {
            val sig = ms.joinToString(",") { it.userId }
            if (listId != force && (ms.size <= 1 || memberSig[listId] == sig)) continue
            runCatching { a.api.members(listId) }.onSuccess { list ->
                memberSig[listId] = sig
                memberNames.value = memberNames.value + (listId to list.map { MemberUi(it.userId, it.displayName, it.role == "owner") })
            }
        }
    }

    fun loadMembers(listId: String) { viewModelScope.launch { refreshMembers(force = listId) } }
    suspend fun searchUsers(q: String): List<cz.remio.core.net.UserRef> =
        (session.auth.value as? Auth.LoggedIn)?.let { runCatching { it.api.searchUsers(q) }.getOrDefault(emptyList()) } ?: emptyList()

    private fun shareCall(listId: String, call: suspend (cz.remio.core.net.RemioApi) -> Unit, after: () -> Unit = {}) {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        viewModelScope.launch {
            runCatching { call(a.api) }.onSuccess { a.repo.sync(); refreshMembers(force = listId); after() }.onFailure { toast.value = R.string.err_generic }
        }
    }
    fun addMember(listId: String, userId: String) = shareCall(listId, { it.addMember(listId, cz.remio.core.net.AddMember(userId)) })
    fun removeMember(listId: String, userId: String) = shareCall(listId, { it.removeMember(listId, userId) })
    /** A member leaves: the list and its tasks disappear from this phone with the next pull (list_removed). */
    fun leaveList(listId: String, userId: String, then: () -> Unit) = shareCall(listId, { it.removeMember(listId, userId) }, then)

    fun setAssignee(t: Task, userId: String?) = setFields(t, mapOf("assignee_id" to str(userId)))

    private fun edit(vararg e: Edit) {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        viewModelScope.launch { a.repo.commit(e.toList()); a.repo.sync(); refreshMembers() }
    }

    private fun build(recs: List<Rec>, userId: String, name: String): Data {
        val lists = recs.filter { it.entity == Entities.LIST && !it.isDeleted }.map { it.toList() }.sortedWith(compareBy({ it.position }, { it.id }))
        val live = lists.map { it.id }.toSet()
        val tasks = recs.filter { it.entity == Entities.TASK && !it.isDeleted && it.listId in live }.map { it.toTask() }
        return Data(lists, tasks, LocalDate.now().toString(), userId, recs.memberships(), name)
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

    fun toggleDone(t: Task) {
        val d = data.value ?: return
        edit(*toggleDoneEdits(t, d.userId, d.today).toTypedArray())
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
