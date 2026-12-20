package cz.remio.core

import cz.remio.core.net.AuthConfig
import cz.remio.core.net.ChangeResult
import cz.remio.core.net.Health
import cz.remio.core.net.PushToken
import cz.remio.core.net.ApiError
import cz.remio.core.net.ListRemoved
import cz.remio.core.net.Me
import cz.remio.core.net.PullResponse
import cz.remio.core.net.PushRequest
import cz.remio.core.net.PushResponse
import cz.remio.core.net.RemioApi
import cz.remio.core.net.TokenRequest
import cz.remio.core.net.TokenResponse
import cz.remio.core.sync.Change
import cz.remio.core.sync.Edit
import cz.remio.core.sync.Field
import cz.remio.core.sync.HlcClock
import cz.remio.core.sync.LocalStore
import cz.remio.core.sync.Rec
import cz.remio.core.sync.SyncRepo
import cz.remio.core.sync.SyncState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException

class MemStore : LocalStore {
    val recs = MutableStateFlow<Map<Pair<String, String>, Rec>>(emptyMap())
    val queue = mutableListOf<Change>()
    val meta = mutableMapOf<String, String>()
    var puts = 0
    override fun observeRecords(): Flow<List<Rec>> = recs.map { it.values.toList() }
    override fun observeOutboxSize() = MutableStateFlow(queue.size)
    override suspend fun record(entity: String, id: String) = recs.value[entity to id]
    override suspend fun putRecords(recs: List<Rec>) { puts++; this.recs.value = this.recs.value + recs.associateBy { it.entity to it.id } }
    override suspend fun deleteList(listId: String) { recs.value = recs.value.filterValues { it.listId != listId } }
    override suspend fun deleteRecord(entity: String, id: String) { recs.value = recs.value - (entity to id) }
    override suspend fun clearRecords() { recs.value = emptyMap() }
    override suspend fun enqueue(changes: List<Change>) { queue += changes }
    override suspend fun outbox(limit: Int) = queue.take(limit)
    override suspend fun removeOutbox(changeIds: List<String>) { queue.removeAll { it.changeId in changeIds } }
    override suspend fun meta(key: String) = meta[key]
    override suspend fun setMeta(key: String, value: String) { meta[key] = value }
    override suspend fun clearAll() { recs.value = emptyMap(); queue.clear(); meta.clear() }
}

class FakeApi : RemioApi {
    val pushed = mutableListOf<PushRequest>()
    var pushResult: (PushRequest) -> PushResponse = { r -> PushResponse(r.changes.map { ChangeResult(it.changeId, "applied") }, "9000.0000.srv") }
    val pulls = ArrayDeque<() -> PullResponse>()
    val pullCursors = mutableListOf<Long>()
    val pullModules = mutableListOf<String?>()
    override suspend fun pull(cursor: Long, limit: Int, modules: String?): PullResponse { pullCursors += cursor; pullModules += modules; return pulls.removeFirst()() }
    override suspend fun push(b: PushRequest): PushResponse { pushed += b; return pushResult(b) }
    override suspend fun health() = Health()
    override suspend fun notesTree() = cz.remio.core.net.NotesTree()
    override suspend fun config() = AuthConfig(issuer = "i", clientId = "c")
    override suspend fun login(b: cz.remio.core.net.LoginRequest) = TokenResponse("a", "r")
    override suspend fun register(b: cz.remio.core.net.RegisterRequest) = cz.remio.core.net.RegisterResponse("a", "r")
    override suspend fun forgotPassword(b: cz.remio.core.net.EmailRequest) = cz.remio.core.net.ForgotResponse()
    override suspend fun resendVerification(b: cz.remio.core.net.EmailRequest) {}
    override suspend fun changePassword(b: cz.remio.core.net.PasswordChange) {}
    override suspend fun deleteAccount(b: Map<String, String>) {}
    override suspend fun token(b: TokenRequest) = TokenResponse("a", "r")
    override suspend fun logout() {}
    override suspend fun me() = Me("u1")
    override suspend fun appPasswords() = cz.remio.core.net.AppPasswords(true, "u1", "https://x/dav/")
    override suspend fun createAppPassword(b: cz.remio.core.net.AppPasswordName) = cz.remio.core.net.NewAppPassword("1", b.name, "p", "u1", "https://x/dav/")
    override suspend fun revokeAppPassword(id: String) {}
    override suspend fun pushToken(deviceId: String, b: PushToken) {}
    override suspend fun vapid() = cz.remio.core.net.VapidKey("")
    override suspend fun patchPrefs(p: cz.remio.core.net.Prefs) = Me("u1")
    override suspend fun searchUsers(q: String) = emptyList<cz.remio.core.net.UserRef>()
    override suspend fun members(listId: String) = emptyList<cz.remio.core.net.MemberDto>()
    override suspend fun addMember(listId: String, b: cz.remio.core.net.AddMember) {}
    override suspend fun removeMember(listId: String, userId: String) {}
    override suspend fun calMembers(id: String) = emptyList<cz.remio.core.net.CalMemberDto>()
    override suspend fun addCalMember(id: String, b: cz.remio.core.net.AddCalMember) {}
    override suspend fun setCalRole(id: String, userId: String, b: cz.remio.core.net.CalRoleBody) {}
    override suspend fun removeCalMember(id: String, userId: String) {}
    override suspend fun icsFeed(id: String) = cz.remio.core.net.IcsFeed()
    override suspend fun issueIcs(id: String, b: cz.remio.core.net.IcsDetail) = cz.remio.core.net.IcsFeed()
    override suspend fun patchIcs(id: String, b: cz.remio.core.net.IcsDetail) = cz.remio.core.net.IcsFeed()
    override suspend fun deleteIcs(id: String) {}
    override suspend fun importPreview(id: String, b: cz.remio.core.net.IcsBody) = cz.remio.core.net.ImportPreview()
    override suspend fun importIcs(id: String, b: cz.remio.core.net.IcsBody) = cz.remio.core.net.ImportResult()
    override suspend fun undoImport(id: String, importId: String) {}
    override suspend fun subscribe(b: cz.remio.core.net.SubscribeBody) = cz.remio.core.net.NewCalendar("x")
    override suspend fun subscription(id: String) = cz.remio.core.net.Subscription()
    override suspend fun setSubscription(id: String, b: cz.remio.core.net.RefreshBody) = cz.remio.core.net.Subscription()
    override suspend fun refreshSubscription(id: String) = cz.remio.core.net.Subscription()
    override suspend fun holidayRegions() = emptyList<cz.remio.core.net.Region>()
    override suspend fun addHolidays(b: cz.remio.core.net.RegionBody) = cz.remio.core.net.NewCalendar("x")
    override suspend fun caldavAccounts() = emptyList<cz.remio.core.net.CalDavAccount>()
    override suspend fun caldavSignIn(b: cz.remio.core.net.CalDavSignIn) = cz.remio.core.net.CalDavAccount("x")
    override suspend fun caldavRemote(id: String) = emptyList<cz.remio.core.net.CalDavRemote>()
    override suspend fun caldavConnect(id: String, b: cz.remio.core.net.CalDavConnect) = cz.remio.core.net.NewCalendar("x")
    override suspend fun caldavPassword(id: String, b: cz.remio.core.net.CalDavPassword) {}
    override suspend fun caldavDisconnect(id: String) {}
    override suspend fun caldavState(id: String) = cz.remio.core.net.CalDavState()
    override suspend fun caldavSync(id: String) {}
    override suspend fun attendees(id: String, eventId: String) = cz.remio.core.net.Attendees()
    override suspend fun invitations() = cz.remio.core.net.Invitations()
    override suspend fun availability(): cz.remio.core.net.Availability = error("no bookings here")
    override suspend fun setAvailability(b: cz.remio.core.net.AvailabilityBody): cz.remio.core.net.Availability = error("no bookings here")
    override suspend fun freeBusy(b: cz.remio.core.net.FreeBusyBody) = cz.remio.core.net.FreeBusy()
    override suspend fun bookingInfo() = cz.remio.core.net.BookingInfo()
    override suspend fun bookingTypes() = emptyList<cz.remio.core.net.BookingType>()
    override suspend fun createBookingType(b: cz.remio.core.net.BookingTypeBody): cz.remio.core.net.BookingType = error("no bookings here")
    override suspend fun patchBookingType(id: String, b: cz.remio.core.net.BookingTypeBody): cz.remio.core.net.BookingType = error("no bookings here")
    override suspend fun deleteBookingType(id: String) {}
    override suspend fun newBookingCode(id: String): cz.remio.core.net.BookingType = error("no bookings here")
    override suspend fun answerHost(id: String, b: cz.remio.core.net.HostAnswer): cz.remio.core.net.BookingType = error("no bookings here")
    override suspend fun bookings(scope: String) = emptyList<cz.remio.core.net.Booking>()
    override suspend fun decideBooking(id: String, action: String) {}
    override suspend fun archive(before: String?, limit: Int) = cz.remio.core.net.ArchivePage()
    override suspend fun upload(id: String, body: okhttp3.RequestBody) {}
    override suspend fun download(id: String): okhttp3.ResponseBody = throw UnsupportedOperationException()
}

private fun page(vararg recs: Rec, next: Long = recs.maxOfOrNull { it.seq } ?: 0, more: Boolean = false, removed: List<ListRemoved> = emptyList()) =
    PullResponse(recs.toList(), removed, next, more, "9000.0000.srv")

private fun task(id: String, list: String, seq: Long, title: String, hlc: String) =
    Rec("task", id, list, seq, mapOf("title" to Field(JsonPrimitive(title), hlc)))

private fun http(code: Int) = HttpException(Response.error<Any>(code, "{}".toResponseBody("application/json".toMediaType())))

class SyncRepoTest {
    private val store = MemStore()
    private val api = FakeApi()
    private var ids = 0
    private val repo = SyncRepo(store, api, "dev", "u1", HlcClock("dev", now = { 5_000 }), newId = { "c${ids++}" })

    private fun title(e: String = "t1") = (store.recs.value["task" to e]?.fields?.get("title")?.v as? JsonPrimitive)?.content

    @Test fun editsAreVisibleAtOnceAndPushedThenQueueIsEmpty() = runBlocking {
        repo.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("Dobít O2"))))
        assertEquals("Dobít O2", title()) // before any network
        assertEquals(1, store.queue.size)
        api.pulls += { page(task("t1", "l1", 7, "Dobít O2", "5000.0000.dev")) }
        repo.sync()
        assertEquals(SyncState.Idle, repo.state.value)
        assertTrue(store.queue.isEmpty())
        assertEquals("c0", api.pushed.single().changes.single().changeId)
        assertEquals("7", store.meta["cursor"])
    }

    @Test fun stalePullDoesNotUndoANewerLocalEdit() = runBlocking {
        repo.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("local"))))
        api.pulls += { page(task("t1", "l1", 3, "server older", "1000.0000.other")) }
        repo.sync()
        assertEquals("local", title())
    }

    @Test fun offlineStateAndAuthRequired() = runBlocking {
        repo.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x"))))
        api.pushResult = { throw IOException() }
        repo.sync()
        assertEquals(SyncState.Offline, repo.state.value)
        api.pushResult = { throw http(401) }
        repo.sync()
        assertEquals(SyncState.AuthRequired, repo.state.value)
        assertEquals(1, store.queue.size)
    }

    @Test fun rejectedChangeTriggersResyncAndKeepsOtherQueuedEdits() = runBlocking {
        repo.commit(Edit("task", "bad", "l1", mapOf("title" to JsonPrimitive("rejected"))))
        api.pushResult = { r -> PushResponse(r.changes.map { ChangeResult(it.changeId, "rejected", ApiError("forbidden")) }) }
        api.pulls += { page(task("good", "l1", 4, "from server", "100.0000.srv")) }
        repo.sync()
        assertNull(title("bad")) // rolled back
        assertEquals("from server", title("good"))
        assertEquals(listOf(0L), api.pullCursors)
    }

    @Test fun cursorExpiredDoesAFullResync() = runBlocking {
        store.meta["cursor"] = "50"
        store.meta[SyncRepo.META_MODULES] = SyncRepo.MODULES
        store.putRecords(listOf(task("old", "l1", 1, "gone on server", "1.0000.x")))
        api.pulls += { throw http(410) }
        api.pulls += { page(task("new", "l1", 9, "fresh", "100.0000.srv")) }
        repo.sync()
        assertEquals(listOf(50L, 0L), api.pullCursors)
        assertNull(title("old"))
        assertEquals("fresh", title("new"))
    }

    @Test fun listRemovedDeletesTheListWithItsRecords() = runBlocking {
        store.putRecords(listOf(task("t1", "l1", 1, "a", "1.0000.x"), task("t2", "l2", 2, "b", "1.0000.x")))
        api.pulls += { page(next = 10, removed = listOf(ListRemoved("l1", 10))) }
        repo.sync()
        assertNull(title("t1"))
        assertEquals("b", title("t2"))
    }

    @Test fun deleteThenRestoreComesBackFromTheTrash() = runBlocking {
        repo.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x"))))
        repo.commit(Edit("task", "t1", "l1", delete = true))
        assertTrue(store.recs.value["task" to "t1"]!!.isDeleted)
        repo.commit(Edit("task", "t1", "l1", restore = true))
        assertTrue(!store.recs.value["task" to "t1"]!!.isDeleted)
    }

    @Test fun pagesAreFollowedUntilNoMore() = runBlocking {
        api.pulls += { page(task("a", "l1", 1, "a", "1.0000.s"), more = true) }
        api.pulls += { page(task("b", "l1", 2, "b", "1.0000.s")) }
        repo.sync()
        assertEquals(listOf(0L, 1L), api.pullCursors)
        assertEquals("b", title("b"))
    }

    @Test fun anUnexpectedExceptionDoesNotLeaveTheStateOnSyncing() = runBlocking {
        repo.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x"))))
        api.pushResult = { throw IllegalStateException("bad payload") }
        repo.sync()
        assertEquals(SyncState.Failed("IllegalStateException"), repo.state.value)
        assertEquals(1, store.queue.size) // the edit is still queued
    }

    @Test fun aRejectedEditIsReportedNotJustDropped() = runBlocking {
        repo.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x"))))
        api.pushResult = { r -> PushResponse(r.changes.map { ChangeResult(it.changeId, "rejected", ApiError("hlc_too_far_ahead")) }) }
        api.pulls += { page() }
        repo.sync()
        assertEquals(SyncState.Failed("hlc_too_far_ahead"), repo.state.value)
    }

    @Test fun aClockStoredFarInTheFutureIsClampedOnOpen() = runBlocking {
        store.meta[SyncRepo.META_HLC] = "9999999999999.7"
        val r = SyncRepo.open(store, api, "dev", "u1", now = { 5_000 })
        r.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x"))))
        assertTrue(store.recs.value["task" to "t1"]!!.fields["title"]!!.hlc.startsWith("5000."))
    }

    @Test fun theHlcTagIsARandomIdOfThisInstallNotTheDeviceId() = runBlocking {
        val r = SyncRepo.open(store, api, "dev", "u1", now = { 5_000 })
        r.commit(Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x"))))
        val tag = store.meta[SyncRepo.META_HLC_TAG]!!
        assertTrue(tag.length == 16 && tag != "dev")
        assertTrue(store.recs.value["task" to "t1"]!!.fields["title"]!!.hlc.endsWith(".$tag"))
        SyncRepo.open(store, api, "other", "u1", now = { 5_000 })
        assertEquals(tag, store.meta[SyncRepo.META_HLC_TAG])
    }

    @Test fun whatWeLearnedFromTheServerClockIsPersisted() = runBlocking {
        api.pulls += { page() }
        repo.sync()
        assertTrue(store.meta[SyncRepo.META_HLC]!!.startsWith("9000.")) // server_hlc of the fake is 9000.0000.srv
    }

    @Test fun aPullPageIsWrittenInOneBatch() = runBlocking {
        api.pulls += { page(task("a", "l1", 1, "a", "1.0000.s"), task("b", "l1", 2, "b", "1.0000.s"), task("c", "l1", 3, "c", "1.0000.s")) }
        val before = store.puts
        repo.sync()
        assertEquals(1, store.puts - before)
        assertEquals("c", title("c"))
    }

    @Test fun calendarRecordsKeepTheirCalendarAsContainerAndTravelWithCalendarId() = runBlocking {
        val wire = """{"records":[
            {"entity":"event","id":"e1","calendar_id":"c1","seq":4,"fields":{"title":{"v":"Stand-up","hlc":"1.0000.s"}},"deleted":null,"restored":null},
            {"entity":"event","id":"e2","calendar_id":"c1","seq":5,"fields":{"start":{"v":"2026-12-21T09:00","hlc":"1.0000.s"}},"deleted":null,"restored":null,"busy":true},
            {"entity":"link","id":"k1","list_id":"k1","seq":6,"fields":{},"deleted":null,"restored":null}
          ],"list_removed":[],"calendar_removed":[],"next_cursor":6,"has_more":false}"""
        api.pulls += { cz.remio.core.net.RemioJson.decodeFromString(PullResponse.serializer(), wire) }
        repo.sync()
        assertEquals("tasks,calendar,links", api.pullModules.single())
        assertEquals("c1", store.recs.value["event" to "e1"]!!.listId)
        assertTrue(store.recs.value["event" to "e2"]!!.busy)
        assertEquals("k1", store.recs.value["link" to "k1"]!!.listId)

        repo.commit(listOf(Edit("event", "e1", "c1", mapOf("title" to JsonPrimitive("Daily"))), Edit("task", "t1", "l1", mapOf("title" to JsonPrimitive("x")))))
        val json = store.queue.map { cz.remio.core.net.RemioJson.encodeToString(Change.serializer(), it) }
        assertTrue(json[0].contains("\"calendar_id\":\"c1\""))
        assertTrue(!json[1].contains("calendar_id")) // never a null the server would refuse
    }

    @Test fun aRemovedCalendarTakesItsRecordsAlong() = runBlocking {
        api.pulls += { PullResponse(listOf(Rec("event", "e1", "", 1, calendarId = "c1"), Rec("event", "e2", "", 2, calendarId = "c2")), nextCursor = 2) }
        repo.sync()
        api.pulls += { PullResponse(calendarRemoved = listOf(cz.remio.core.net.CalendarRemoved("c1", 3)), nextCursor = 3) }
        repo.sync()
        assertNull(store.recs.value["event" to "e1"])
        assertEquals("c2", store.recs.value["event" to "e2"]!!.listId)
    }

    @Test fun anInstallThatPulledOnlyTasksStartsTheCursorOverOnce() = runBlocking {
        store.meta[SyncRepo.META_CURSOR] = "40"
        store.recs.value = mapOf(("task" to "t1") to task("t1", "l1", 40, "kept", "1.0000.s"))
        api.pulls += { page() }
        api.pulls += { page(next = 40) }
        repo.sync()
        repo.sync()
        assertEquals(listOf(0L, 0L), api.pullCursors) // the page was empty, so the cursor stays at 0 too
        assertEquals("kept", title())
        assertEquals(SyncRepo.MODULES, store.meta[SyncRepo.META_MODULES])
    }
}
