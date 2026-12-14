package cz.remio.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import cz.remio.android.auth.Auth
import cz.remio.android.auth.ServerProbe
import cz.remio.android.auth.SessionManager
import cz.remio.core.model.Attachment
import cz.remio.core.model.Membership
import cz.remio.core.model.Tag
import cz.remio.core.model.TrashItem
import cz.remio.core.model.parseSmart
import cz.remio.core.model.toAttachment
import cz.remio.core.model.toTag
import cz.remio.core.model.trashItems
import cz.remio.core.model.deletedKids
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import javax.inject.Inject

data class MemberUi(val id: String, val name: String, val owner: Boolean)

data class Data(
    val lists: List<TaskList>, val tasks: List<Task>, val today: String, val userId: String,
    val members: Map<String, List<Membership>> = emptyMap(), val myName: String = "",
    val tags: List<Tag> = emptyList(), val tagsOf: Map<String, List<Tag>> = emptyMap(),
    val attachments: Map<String, List<Attachment>> = emptyMap(), val trash: List<TrashItem> = emptyList(),
) {
    fun shared(listId: String) = (members[listId]?.size ?: 0) > 1
    fun owned(listId: String) = members.isOwner(listId, userId)
}

@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class MainViewModel @Inject constructor(
    private val session: SessionManager, val scheduler: cz.remio.android.reminders.ReminderScheduler,
    @dagger.hilt.android.qualifiers.ApplicationContext private val ctx: android.content.Context,
    val settings: cz.remio.android.auth.SettingsStore,
    val calendar: cz.remio.android.calendar.CalendarSync,
    val notesCache: cz.remio.core.notes.NotesCache,
) : ViewModel() {
    val auth: StateFlow<Auth> = session.auth

    private val loggedIn = session.auth.map { it as? Auth.LoggedIn }

    val data: StateFlow<Data?> = loggedIn.flatMapLatest { a ->
        if (a == null) flowOf(null) else a.repo.records.map { recs -> buildData(recs, a.userId, a.name) }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val syncState: StateFlow<SyncState> = loggedIn.flatMapLatest { it?.repo?.state ?: emptyFlow() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SyncState.Idle)
    val pending: StateFlow<Int> = loggedIn.flatMapLatest { it?.repo?.pending ?: flowOf(0) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    init { viewModelScope.launch { calendar.notice.collect { n -> if (n != null) { toast.value = n; calendar.notice.value = null } } } }

    /** Calendar mirror on or off; off removes our calendars from the device. */
    fun setCalendar(on: Boolean) {
        settings.setCalendarEnabled(on)
        viewModelScope.launch { if (on) calendar.nudge() else calendar.removeAll() }
    }

    // login
    val probe = MutableStateFlow<Result<ServerProbe>?>(null)
    val loginError = MutableStateFlow<Int?>(null)
    /** Technical reason shown under the login error so a failure can be reported. */
    val loginDetail = MutableStateFlow<String?>(null)
    var pendingRequest: net.openid.appauth.AuthorizationRequest? = null

    fun checkServer(input: String) = viewModelScope.launch { probe.value = null; probe.value = session.probe(input) }
    fun prepareLogin(p: ServerProbe, then: (net.openid.appauth.AuthorizationRequest) -> Unit) = viewModelScope.launch {
        loginError.value = null; loginDetail.value = null
        runCatching { session.authRequest(p) }.onSuccess { pendingRequest = it; then(it) }.onFailure { loginError.value = R.string.err_unreachable; loginDetail.value = "discovery: " + it.toString() }
    }
    fun loginResult(serverUrl: String, code: String?, denied: Boolean) = viewModelScope.launch {
        val verifier = pendingRequest?.codeVerifier
        if (code == null || verifier == null) { loginError.value = if (denied) R.string.err_denied else R.string.err_login; loginDetail.value = "code=" + (code != null) + " verifier=" + (verifier != null) + " denied=" + denied; return@launch }
        session.completeLogin(serverUrl, code, verifier).onFailure {
            // an OIDC identity whose email already has a local account is refused by the server (D-075)
            loginError.value = if (cz.remio.core.net.apiErrorCode(it) == "email_taken") R.string.err_oidc_email_taken else R.string.err_login
            loginDetail.value = "exchange: " + it.toString().take(300)
        }.onSuccess { sync() }
    }

    // email and password (D-075)
    val loginBusy = MutableStateFlow(false)
    /** A message for the sign-in screen: sent reset link, account waiting for verification. */
    val loginNotice = MutableStateFlow<Int?>(null)
    /** The password was right but the email is not verified yet: offer to send the link again. */
    val unverified = MutableStateFlow(false)

    fun clearLoginMessages() { loginError.value = null; loginDetail.value = null; loginNotice.value = null; unverified.value = false }

    private fun authError(e: Throwable): Int = when (cz.remio.core.net.apiErrorCode(e)) {
        null -> R.string.err_unreachable
        "invalid_credentials" -> R.string.err_credentials
        "blocked" -> R.string.err_blocked
        "email_unverified" -> R.string.err_unverified
        "email_taken" -> R.string.err_email_taken
        "registration_closed" -> R.string.err_registration_closed
        "local_disabled" -> R.string.err_local_disabled
        "validation" -> R.string.err_validation
        "rate" -> R.string.err_rate
        else -> R.string.err_login
    }

    private fun busy(block: suspend () -> Unit) = viewModelScope.launch {
        if (loginBusy.value) return@launch
        loginBusy.value = true
        clearLoginMessages()
        try { block() } finally { loginBusy.value = false }
    }

    fun loginPassword(serverUrl: String, email: String, password: String) = busy {
        session.loginPassword(serverUrl, email, password).onSuccess { sync() }.onFailure {
            loginError.value = authError(it)
            unverified.value = cz.remio.core.net.apiErrorCode(it) == "email_unverified"
        }
    }

    /** `done(true)`: signed in, `done(false)`: back to the sign-in screen with a note to verify the email. */
    fun register(serverUrl: String, name: String, email: String, password: String, done: (Boolean) -> Unit) = busy {
        session.register(serverUrl, name, email, password)
            .onSuccess { signedIn -> if (signedIn) sync() else loginNotice.value = R.string.verify_sent; done(signedIn) }
            .onFailure { loginError.value = authError(it) }
    }

    fun forgotPassword(serverUrl: String, email: String) = busy {
        session.forgotPassword(serverUrl, email)
            .onSuccess { mail -> loginNotice.value = if (mail) R.string.forgot_sent else R.string.forgot_no_mail }
            .onFailure { loginError.value = authError(it) }
    }

    fun resendVerification(serverUrl: String, email: String) = busy {
        session.resendVerification(serverUrl, email).onSuccess { loginNotice.value = R.string.verify_resent }.onFailure { loginError.value = authError(it) }
    }

    fun refreshAccount() = viewModelScope.launch { session.refreshAccount() }

    /** `done(null)` on success, otherwise the message to show in the dialog. */
    fun changePassword(current: String?, new: String, done: (Int?) -> Unit) = viewModelScope.launch {
        session.changePassword(current, new).onSuccess { toast.value = R.string.password_changed; done(null) }.onFailure {
            done(when (cz.remio.core.net.apiErrorCode(it)) {
                "wrong_password" -> R.string.err_wrong_password
                "validation" -> R.string.err_validation
                "no_email" -> R.string.err_no_email
                "reauth_required" -> R.string.err_reauth
                null -> R.string.err_unreachable
                else -> R.string.err_generic
            })
        }
    }
    /** The all-day time is also sent to the server so the other devices plan the same moment. */
    /** Push choice (D-086): saved, then the other method is unregistered and this one registered. */
    val pushRevision = kotlinx.coroutines.flow.MutableStateFlow(0)
    fun setPushMode(m: cz.remio.core.push.PushMode) { settings.setPushMode(m); reRegisterPush() }
    fun setPushDistributor(pkg: String) { settings.setPushDistributor(pkg); reRegisterPush() }
    private fun reRegisterPush() = viewModelScope.launch {
        runCatching { cz.remio.android.push.Push.register(ctx) }
        pushRevision.value++
    }

    fun setNotifyAssigned(on: Boolean) {
        settings.setNotifyAssigned(on)
        (session.auth.value as? Auth.LoggedIn)?.let { a -> viewModelScope.launch { runCatching { a.api.patchPrefs(cz.remio.core.net.Prefs(notifyAssigned = on)) } } }
    }

    fun setAllDayTime(time: String) {
        settings.setAllDayTime(time)
        (session.auth.value as? Auth.LoggedIn)?.let { a -> viewModelScope.launch { runCatching { a.api.patchPrefs(cz.remio.core.net.Prefs(allDayTime = time)) } } }
    }

    /** Foreground live sync: the server hints over SSE that something changed, then we pull (SYNC.md). */
    suspend fun liveSync() {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        if (!settings.autoSync.value) return
        cz.remio.core.net.runLiveSync(a.conn) { a.repo.sync(); refreshMembers(); uploadPending() }
    }

    fun updateList(l: TaskList, name: String, color: String, icon: String?) {
        val n = name.trim()
        if (n.isNotEmpty() && (n != l.name || color != l.color || icon != l.icon)) {
            edit(Edit(Entities.LIST, l.id, l.id, mapOf("name" to JsonPrimitive(n), "color" to JsonPrimitive(color), "icon" to str(icon))))
        }
    }

    fun signOut() = viewModelScope.launch { session.signOut() }

    /** `done(null)` once the account is gone (the app is then on the sign-in screen), otherwise the message for the dialog. */
    fun deleteAccount(password: String?, done: (Int?) -> Unit) = viewModelScope.launch {
        session.deleteAccount(password).onSuccess { loginNotice.value = R.string.account_deleted; done(null) }.onFailure {
            done(when (cz.remio.core.net.apiErrorCode(it)) {
                "wrong_password" -> R.string.err_password_wrong
                "last_admin" -> R.string.err_last_admin
                "rate" -> R.string.err_rate
                null -> R.string.err_unreachable
                else -> R.string.err_generic
            })
        }
    }
    fun reLogin() = session.expire()

    fun testReminder(urgent: Boolean) = scheduler.set(
        cz.remio.core.model.Reminder("test:${System.currentTimeMillis()}", cz.remio.android.reminders.ReminderReceiver.TEST_TASK, cz.remio.core.model.ReminderKind.DUE, System.currentTimeMillis() + 10_000, urgent, "remio test"),
    )

    // sync: on open, by hand and after edits
    fun sync() { (session.auth.value as? Auth.LoggedIn)?.let { a -> viewModelScope.launch { a.repo.sync(); refreshMembers(); uploadPending() } } }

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

    private fun str(s: String?): JsonElement = if (s == null) JsonNull else JsonPrimitive(s)

    private fun nextPosition(tasks: List<Task>, listId: String, parentId: String?): String =
        FractionalIndex.between(tasks.filter { it.listId == listId && it.parentId == parentId }.maxOfOrNull { it.position }, null)

    /** Returns the id of the new task (null when the title is blank), e.g. for a note that points to it. */
    fun addTask(listId: String, title: String, parentId: String? = null): String? {
        val d = data.value ?: return null
        val fields = mutableMapOf<String, JsonElement>("title" to JsonPrimitive(title.trim()), "position" to JsonPrimitive(nextPosition(d.tasks, listId, parentId)))
        parentId?.let { fields["parent_id"] = JsonPrimitive(it) }
        if (title.isBlank()) return null
        return Uuid7.generate().also { edit(Edit(Entities.TASK, it, listId, fields)) }
    }

    fun setFields(t: Task, fields: Map<String, JsonElement>) = edit(Edit(Entities.TASK, t.id, t.listId, fields))
    /** A repeat needs a date: without one the series starts today. Removing the repeat keeps the date. */
    fun setRepeat(t: Task, rule: cz.remio.core.model.RepeatRule?) {
        val fields = mutableMapOf<String, JsonElement>("repeat_rule" to (rule?.toJson() ?: JsonNull))
        if (rule != null && t.remindDate == null) fields["remind_date"] = JsonPrimitive(data.value?.today ?: LocalDate.now().toString())
        setFields(t, fields)
    }

    fun setEarlyOffset(t: Task, minutes: Int?) = setFields(t, mapOf("early_offset_min" to (minutes?.let { JsonPrimitive(it) } ?: JsonNull)))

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

    fun createList(name: String, color: String, icon: String? = null) {
        val d = data.value ?: return
        val id = Uuid7.generate()
        edit(Edit(Entities.LIST, id, id, mapOf("name" to JsonPrimitive(name.trim()), "color" to JsonPrimitive(color), "position" to JsonPrimitive(FractionalIndex.between(d.lists.lastOrNull()?.position, null))) + (icon?.let { mapOf("icon" to JsonPrimitive(it)) } ?: emptyMap())))
    }
    fun deleteList(l: TaskList) = edit(Edit(Entities.LIST, l.id, l.id, delete = true))
    fun restoreList(l: TaskList) = edit(Edit(Entities.LIST, l.id, l.id, restore = true))
    fun completeAll(listId: String) { data.value?.tasks?.filter { it.listId == listId && it.completedAt == null && it.parentId == null }?.forEach(::toggleDone) }

    /** Smart entry (D-043): date, time, repeat, #tags and priority come out of the typed line; tags reuse the list's tag of the same name. */
    fun addSmart(listId: String, text: String, extra: Map<String, JsonElement> = emptyMap()) {
        val d = data.value ?: return
        val p = parseSmart(text, d.today)
        val id = Uuid7.generate()
        val edits = mutableListOf(Edit(Entities.TASK, id, listId, mapOf("title" to JsonPrimitive(p.title), "position" to JsonPrimitive(nextPosition(d.tasks, listId, null))) + p.fields + extra))
        edits += tagEdits(d, listId, id, p.tags)
        edit(*edits.toTypedArray())
    }

    private fun tagEdits(d: Data, listId: String, taskId: String, names: List<String>): List<Edit> {
        val out = mutableListOf<Edit>()
        val made = mutableMapOf<String, String>()
        for (name in names) {
            val key = name.lowercase()
            val tagId = d.tags.find { it.listId == listId && it.key == key }?.id ?: made[key] ?: Uuid7.generate().also { made[key] = it; out += Edit(Entities.TAG, it, listId, mapOf("name" to JsonPrimitive(name))) }
            out += Edit(Entities.TASK_TAG, Uuid7.generate(), listId, mapOf("task_id" to JsonPrimitive(taskId), "tag_id" to JsonPrimitive(tagId)))
        }
        return out
    }

    fun addTag(t: Task, raw: String) {
        val d = data.value ?: return
        val name = raw.trim().removePrefix("#").take(100)
        if (name.isEmpty() || d.tagsOf[t.id]?.any { it.key == name.lowercase() } == true) return
        edit(*tagEdits(d, t.listId, t.id, listOf(name)).toTypedArray())
    }

    fun removeTag(t: Task, tagId: String) {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        viewModelScope.launch {
            val link = a.repo.records.first().find { r ->
                r.entity == Entities.TASK_TAG && !r.isDeleted && (r.fields["task_id"]?.v as? JsonPrimitive)?.content == t.id && (r.fields["tag_id"]?.v as? JsonPrimitive)?.content == tagId
            } ?: return@launch
            a.repo.commit(Edit(Entities.TASK_TAG, link.id, link.listId, delete = true)); a.repo.sync()
        }
    }

    // tag management: tags belong to a list, the same name in several lists is one tag for the user, so changes go to all of them
    fun renameTag(key: String, raw: String) {
        val d = data.value ?: return
        val name = raw.trim().take(100)
        val mine = d.tags.filter { it.key == key }
        if (name.isEmpty() || name == mine.firstOrNull()?.name) return
        val nk = name.lowercase()
        if (nk != key && d.tags.any { it.key == nk && mine.any { m -> m.listId == it.listId } }) { toast.value = R.string.err_tag_exists; return }
        edit(*mine.map { Edit(Entities.TAG, it.id, it.listId, mapOf("name" to JsonPrimitive(name))) }.toTypedArray())
    }
    fun setTagColor(key: String, color: String) {
        val mine = data.value?.tags?.filter { it.key == key } ?: return
        edit(*mine.map { Edit(Entities.TAG, it.id, it.listId, mapOf("color" to JsonPrimitive(color))) }.toTypedArray())
    }
    /** Goes to the trash with the tag records; the tasks keep existing. Returns what [restoreTags] needs for Undo. */
    fun deleteTag(key: String): List<Tag> {
        val mine = data.value?.tags?.filter { it.key == key } ?: return emptyList()
        edit(*mine.map { Edit(Entities.TAG, it.id, it.listId, delete = true) }.toTypedArray())
        return mine
    }
    fun restoreTags(tags: List<Tag>) = edit(*tags.map { Edit(Entities.TAG, it.id, it.listId, restore = true) }.toTypedArray())

    // trash (D-042): a restore brings the same record back, so tags, members and subtasks come with it
    fun restoreItem(item: TrashItem) {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        viewModelScope.launch {
            val recs = a.repo.records.first()
            val r = recs.find { it.entity == (if (item.kind == "list") Entities.LIST else Entities.TASK) && it.id == item.id } ?: return@launch
            val all = if (item.kind == "task") listOf(r) + deletedKids(recs.filter { it.entity == Entities.TASK }, r) else listOf(r)
            a.repo.commit(all.map { Edit(it.entity, it.id, it.listId, restore = true) })
            a.repo.sync()
        }
    }

    // older completed tasks, read only (D-024)
    data class ArchiveState(val tasks: List<Task> = emptyList(), val more: Boolean = true, val busy: Boolean = false)
    val archive = MutableStateFlow(ArchiveState())

    fun loadArchive() {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        val cur = archive.value
        if (cur.busy || !cur.more) return
        archive.value = cur.copy(busy = true)
        viewModelScope.launch {
            runCatching { a.api.archive(cur.tasks.lastOrNull()?.completedAt, 50) }
                .onSuccess { page ->
                    val known = cur.tasks.map { it.id }.toSet()
                    archive.value = ArchiveState(cur.tasks + page.records.map { it.toTask() }.filter { it.id !in known }, page.hasMore, false)
                }
                .onFailure { archive.value = cur.copy(busy = false); toast.value = R.string.err_generic }
        }
    }

    // attachments: metadata through sync, the file through PUT (SYNC.md). The file waits in app storage until it is uploaded, so adding works offline.
    private val outgoing = java.io.File(ctx.filesDir, "outgoing").apply { mkdirs() }

    fun addAttachment(t: Task, uri: android.net.Uri) {
        viewModelScope.launch(kotlinx.coroutines.Dispatchers.IO) {
            val cr = ctx.contentResolver
            val name = cr.query(uri, null, null, null, null)?.use { c -> if (c.moveToFirst()) c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let(c::getString) else null } ?: "file"
            val id = Uuid7.generate()
            val file = java.io.File(outgoing, id)
            val md = java.security.MessageDigest.getInstance("SHA-256")
            var size = 0L
            runCatching {
                cr.openInputStream(uri)!!.use { input -> file.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) { val n = input.read(buf); if (n < 0) break; size += n; if (size > cz.remio.core.model.MAX_UPLOAD) error("big"); md.update(buf, 0, n); out.write(buf, 0, n) }
                } }
            }.onFailure { file.delete(); toast.value = if (size > cz.remio.core.model.MAX_UPLOAD) R.string.err_too_large else R.string.err_generic; return@launch }
            if (size == 0L) { file.delete(); toast.value = R.string.err_empty_file; return@launch }
            val a = session.auth.value as? Auth.LoggedIn ?: return@launch
            a.repo.commit(Edit(Entities.ATTACHMENT, id, t.listId, mapOf(
                "task_id" to JsonPrimitive(t.id), "filename" to JsonPrimitive(name.take(255)), "mime" to JsonPrimitive((cr.getType(uri) ?: "application/octet-stream").take(127)),
                "size_bytes" to JsonPrimitive(size), "sha256" to JsonPrimitive(md.digest().joinToString("") { "%02x".format(it) }),
            )))
            a.repo.sync()
            uploadPending()
        }
    }

    /** Sends files whose metadata the server already has but whose bytes it does not (status pending). */
    suspend fun uploadPending() {
        val a = session.auth.value as? Auth.LoggedIn ?: return
        val pending = a.repo.records.first().filter { it.entity == Entities.ATTACHMENT && !it.isDeleted && (it.fields["status"]?.v as? JsonPrimitive)?.content != "uploaded" }
        var sent = false
        for (r in pending) {
            val f = java.io.File(outgoing, r.id).takeIf { it.exists() } ?: continue
            try {
                a.api.upload(r.id, f.asRequestBody("application/octet-stream".toMediaType())); f.delete(); sent = true
            } catch (e: retrofit2.HttpException) {
                if (e.code() in listOf(413, 422, 507)) { f.delete(); a.repo.commit(Edit(Entities.ATTACHMENT, r.id, r.listId, delete = true)); toast.value = if (e.code() == 413) R.string.err_too_large else R.string.err_generic }
            } catch (_: java.io.IOException) { /* offline, tried again after the next sync */ }
        }
        if (sent) a.repo.sync()
    }

    fun hasLocalFile(id: String) = java.io.File(outgoing, id).exists()

    fun removeAttachment(a: Attachment, listId: String) {
        java.io.File(outgoing, a.id).delete()
        edit(Edit(Entities.ATTACHMENT, a.id, listId, delete = true))
    }

    /** Downloads on demand into the cache and hands the file to a viewer through the FileProvider. */
    fun openAttachment(a: Attachment) {
        val api = (session.auth.value as? Auth.LoggedIn)?.api ?: return
        viewModelScope.launch(kotlinx.coroutines.Dispatchers.IO) {
            runCatching {
                val dir = java.io.File(ctx.cacheDir, "attachments").apply { mkdirs() }
                val f = java.io.File(dir, a.id + "_" + a.filename.replace(Regex("[^\\w.-]"), "_"))
                if (!f.exists()) api.download(a.id).use { body -> f.outputStream().use { body.byteStream().copyTo(it) } }
                val uri = androidx.core.content.FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", f)
                ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW).setDataAndType(uri, a.mime).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
            }.onFailure { toast.value = R.string.err_generic }
        }
    }

}


/** The local data as the screens and the calendar mirror see it: live lists and tasks, tags, attachments, members, trash. */
fun buildData(recs: List<Rec>, userId: String, name: String): Data {
    val lists = recs.filter { it.entity == Entities.LIST && !it.isDeleted }.map { it.toList() }.sortedWith(compareBy({ it.position }, { it.id }))
    val live = lists.map { it.id }.toSet()
    val tasks = recs.filter { it.entity == Entities.TASK && !it.isDeleted && it.listId in live }.map { it.toTask() }
    val tags = recs.filter { it.entity == Entities.TAG && !it.isDeleted && it.listId in live }.map { it.toTag() }
    val byTag = tags.associateBy { it.id }
    val tagsOf = recs.filter { it.entity == Entities.TASK_TAG && !it.isDeleted }
        .mapNotNull { r -> (r.fields["task_id"]?.v as? JsonPrimitive)?.content?.let { t -> byTag[(r.fields["tag_id"]?.v as? JsonPrimitive)?.content]?.let { t to it } } }
        .groupBy({ it.first }, { it.second }).mapValues { (_, v) -> v.sortedBy { it.key } }
    val attachments = recs.filter { it.entity == Entities.ATTACHMENT && !it.isDeleted && it.listId in live }.map { it.toAttachment() }.groupBy { it.taskId }
    return Data(lists, tasks, LocalDate.now().toString(), userId, recs.memberships(), name, tags, tagsOf, attachments, trashItems(recs, System.currentTimeMillis()))
}


fun smartOf(key: String): Smart? = runCatching { Smart.valueOf(key.uppercase()) }.getOrNull()
