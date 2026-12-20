import Foundation
import Testing
@testable import RemioCore

/// Scripted server for the engine: pull pages in order, push answered by a closure.
final class FakeTransport: SyncTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var _pushed: [[Change]] = []
    private var _cursors: [Int64] = []
    private var pulls: [() throws(APIError) -> PullResponse] = []
    private var pushResult: ([Change]) throws(APIError) -> PushResponse = { cs in
        PushResponse(results: cs.map { ChangeResult(changeId: $0.changeId, status: "applied") }, serverHlc: "9000.0000.srv")
    }

    var pushed: [[Change]] { lock.withLock { _pushed } }
    var cursors: [Int64] { lock.withLock { _cursors } }
    private var _modules: [String?] = []
    var modules: [String?] { lock.withLock { _modules } }
    func onPull(_ f: @escaping () throws(APIError) -> PullResponse) { lock.withLock { pulls.append(f) } }
    func onPush(_ f: @escaping ([Change]) throws(APIError) -> PushResponse) { lock.withLock { pushResult = f } }

    func pull(cursor: Int64, modules: String?) async throws(APIError) -> PullResponse {
        let next: () throws(APIError) -> PullResponse = lock.withLock {
            _cursors.append(cursor)
            _modules.append(modules)
            return pulls.isEmpty ? { PullResponse(nextCursor: cursor) } : pulls.removeFirst()
        }
        return try next()
    }

    func push(deviceId: String, changes: [Change]) async throws(APIError) -> PushResponse {
        let f = lock.withLock { _pushed.append(changes); return pushResult }
        return try f(changes)
    }

    func liveEvents(type: String) async -> AsyncThrowingStream<Void, any Error> { AsyncThrowingStream { $0.finish() } }
}

private func page(_ recs: Rec..., next: Int64? = nil, more: Bool = false, removed: [ListRemoved] = []) -> PullResponse {
    PullResponse(records: recs, listRemoved: removed, nextCursor: next ?? recs.map(\.seq).max() ?? 0, hasMore: more, serverHlc: "9000.0000.srv")
}

private func task(_ id: String, _ list: String, _ seq: Int64, _ title: String, _ hlc: String) -> Rec {
    Rec(entity: "task", id: id, listId: list, seq: seq, fields: ["title": Field(v: .string(title), hlc: hlc)])
}

private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    func next() -> String { lock.withLock { defer { n += 1 }; return "c\(n)" } }
}

/// The same cases as `SyncRepoTest` on Android, so both clients follow one rule set.
struct SyncEngineTests {
    let db: AppDatabase
    let api = FakeTransport()
    let engine: SyncEngine

    init() throws {
        db = try AppDatabase.inMemory()
        let ids = Counter()
        engine = SyncEngine(db: db, api: api, deviceId: "dev", clock: HlcClock(tag: "dev", now: { 5_000 }), newId: { ids.next() })
    }

    func title(_ id: String = "t1") throws -> String? { try db.record("task", id)?.fields["title"]?.v.string }
    func edit(_ title: String, id: String = "t1") -> Edit { Edit(entity: "task", id: id, listId: "l1", fields: ["title": .string(title)]) }

    @Test func editsAreVisibleAtOnceAndPushedThenTheQueueIsEmpty() async throws {
        try await engine.commit(edit("Dobít O2"))
        #expect(try title() == "Dobít O2") // before any network
        #expect(try db.outboxCount() == 1)
        api.onPull { page(task("t1", "l1", 7, "Dobít O2", "5000.0000.dev")) }
        await engine.sync()
        #expect(await engine.state == .idle)
        #expect(try db.outboxCount() == 0)
        #expect(api.pushed.single?.single?.changeId == "c0")
        #expect(try db.meta("cursor") == "7")
    }

    @Test func aStalePullDoesNotUndoANewerLocalEdit() async throws {
        try await engine.commit(edit("local"))
        api.onPull { page(task("t1", "l1", 3, "server older", "1000.0000.other")) }
        await engine.sync()
        #expect(try title() == "local")
    }

    @Test func offlineAndSignedOutKeepTheEditQueued() async throws {
        try await engine.commit(edit("x"))
        api.onPush { _ throws(APIError) in throw .network("offline") }
        await engine.sync()
        #expect(await engine.state == .offline)
        api.onPush { _ throws(APIError) in throw .signedOut }
        await engine.sync()
        #expect(await engine.state == .authRequired)
        #expect(try db.outboxCount() == 1)
    }

    @Test func aRejectedChangeResyncsAndRollsTheEditBack() async throws {
        try await engine.commit(edit("rejected", id: "bad"))
        api.onPush { cs in PushResponse(results: cs.map { ChangeResult(changeId: $0.changeId, status: "rejected", code: "forbidden") }) }
        api.onPull { page(task("good", "l1", 4, "from server", "100.0000.srv")) }
        await engine.sync()
        #expect(try title("bad") == nil)
        #expect(try title("good") == "from server")
        #expect(api.cursors == [0])
        #expect(await engine.state == .failed("forbidden")) // reported, not silently dropped
    }

    @Test func anExpiredCursorDoesAFullResync() async throws {
        try db.setMeta("cursor", "50")
        try db.setMeta("modules", SyncEngine.modules)
        try db.put([task("old", "l1", 1, "gone on server", "1.0000.x")])
        api.onPull { () throws(APIError) in throw .server(status: 410, code: "cursor_expired") }
        api.onPull { page(task("new", "l1", 9, "fresh", "100.0000.srv")) }
        await engine.sync()
        #expect(api.cursors == [50, 0])
        #expect(try title("old") == nil)
        #expect(try title("new") == "fresh")
    }

    @Test func calendarRecordsKeepTheirCalendarAsContainerAndTravelWithCalendarId() async throws {
        try db.setMeta("modules", SyncEngine.modules)
        let json = #"{"entity":"event","id":"e1","calendar_id":"c1","seq":4,"fields":{"title":{"v":"Oběd","hlc":"1.0000.x"}},"busy":true}"#
        let ev = try JSONDecoder().decode(Rec.self, from: Data(json.utf8))
        #expect(ev.listId == "c1" && ev.busy)
        let link = try JSONDecoder().decode(Rec.self, from: Data(#"{"entity":"link","id":"k1","seq":5,"fields":{}}"#.utf8))
        #expect(link.listId == "k1") // a link has no container
        api.onPull { page(ev, link) }
        await engine.sync()
        #expect(try db.record("event", "e1")?.busy == true)
        #expect(api.modules == [SyncEngine.modules])
        try await engine.commit(Edit(entity: "event", id: "e2", listId: "c1", fields: ["title": .string("Nové")]))
        let change = try #require(try db.outbox(limit: 1).first)
        let body = try JSONSerialization.jsonObject(with: JSONEncoder().encode(change)) as! [String: Any]
        #expect(body["calendar_id"] as? String == "c1")
        let task = try JSONSerialization.jsonObject(with: JSONEncoder().encode(Change(changeId: "x", entity: "task", id: "t", listId: "l"))) as! [String: Any]
        #expect(task["calendar_id"] == nil)
    }

    @Test func aRemovedCalendarTakesItsRecordsAlong() async throws {
        try db.setMeta("modules", SyncEngine.modules)
        try db.put([Rec(entity: "event", id: "e1", listId: "c1", seq: 2), Rec(entity: "event", id: "e2", listId: "c2", seq: 2)])
        api.onPull { PullResponse(calendarRemoved: [CalendarRemoved(calendarId: "c1", seq: 5)], nextCursor: 5) }
        await engine.sync()
        #expect(try db.record("event", "e1") == nil)
        #expect(try db.record("event", "e2") != nil)
    }

    @Test func anInstallThatPulledOnlyTasksStartsTheCursorOverOnce() async throws {
        try db.setMeta("cursor", "40")
        try db.put([task("kept", "l1", 30, "stays", "1.0000.x")])
        await engine.sync()
        await engine.sync()
        #expect(api.cursors == [0, 0])
        #expect(try title("kept") == "stays")
    }

    @Test func aResyncLaysQueuedEditsBackOnTop() async throws {
        try db.put([task("old", "l1", 1, "gone on server", "1.0000.x")])
        try await engine.commit(edit("first", id: "mine"))
        try await engine.commit(edit("offline edit", id: "mine"))
        try db.resetForResync()
        #expect(try title("old") == nil)
        #expect(try title("mine") == "offline edit")
        #expect(try db.meta("cursor") == "0")
    }

    @Test func listRemovedDeletesTheListWithItsRecords() async throws {
        try db.put([task("t1", "l1", 1, "a", "1.0000.x"), task("t2", "l2", 2, "b", "1.0000.x")])
        api.onPull { page(next: 10, removed: [ListRemoved(listId: "l1", seq: 10)]) }
        await engine.sync()
        #expect(try title("t1") == nil)
        #expect(try title("t2") == "b")
    }

    @Test func aReAddedListIsNotWipedByAnOlderRemoval() async throws {
        api.onPull { page(task("t1", "l1", 12, "back", "1.0000.x"), next: 12, removed: [ListRemoved(listId: "l1", seq: 10)]) }
        await engine.sync()
        #expect(try title("t1") == "back")
    }

    @Test func deleteThenRestoreComesBackFromTheTrash() async throws {
        try await engine.commit(edit("x"))
        try await engine.commit(Edit(entity: "task", id: "t1", listId: "l1", delete: true))
        #expect(try db.record("task", "t1")?.isDeleted == true)
        try await engine.commit(Edit(entity: "task", id: "t1", listId: "l1", restore: true))
        #expect(try db.record("task", "t1")?.isDeleted == false)
    }

    @Test func pagesAreFollowedUntilNoMore() async throws {
        api.onPull { page(task("a", "l1", 1, "a", "1.0000.s"), more: true) }
        api.onPull { page(task("b", "l1", 2, "b", "1.0000.s")) }
        await engine.sync()
        #expect(api.cursors == [0, 1])
        #expect(try title("b") == "b")
    }

    @Test func aDuplicateCompletionIsDroppedNotReported() async throws {
        try await engine.commit(Edit(entity: "completion", id: "k1", listId: "l1", fields: ["task_id": .string("t1")]))
        api.onPush { cs in PushResponse(results: cs.map { ChangeResult(changeId: $0.changeId, status: "rejected", code: "duplicate") }) }
        await engine.sync()
        #expect(try db.record("completion", "k1") == nil)
        #expect(await engine.state == .idle)
    }

    @Test func aClockStoredFarInTheFutureIsClampedOnOpen() async throws {
        try db.setMeta(AppDatabase.MetaKey.hlc, "9999999999999.7")
        let e = try SyncEngine.open(db: db, api: api, deviceId: "dev", now: { 5_000 })
        try await e.commit(edit("x"))
        #expect(try db.record("task", "t1")?.fields["title"]?.hlc.hasPrefix("5000.") == true)
    }

    @Test func theClockLearnedFromTheServerIsPersistedAndRestored() async throws {
        api.onPull { page() }
        await engine.sync()
        #expect(try db.meta(AppDatabase.MetaKey.hlc)?.hasPrefix("9000.") == true)
        let e = try SyncEngine.open(db: db, api: api, deviceId: "dev", now: { 5_000 })
        try await e.commit(edit("after restart"))
        #expect(try db.record("task", "t1")?.fields["title"]?.hlc == "9000.0001.\(try db.meta(AppDatabase.MetaKey.hlcTag)!)")
    }

    @Test func theHlcTagIsARandomIdOfThisInstallNotTheDeviceId() async throws {
        let e = try SyncEngine.open(db: db, api: api, deviceId: "dev", now: { 5_000 })
        try await e.commit(edit("x"))
        let tag = try #require(try db.meta(AppDatabase.MetaKey.hlcTag))
        #expect(tag.count == 16 && tag != "dev")
        #expect(try db.record("task", "t1")?.fields["title"]?.hlc.hasSuffix(".\(tag)") == true)
        _ = try SyncEngine.open(db: db, api: api, deviceId: "other", now: { 5_000 })
        #expect(try db.meta(AppDatabase.MetaKey.hlcTag) == tag)
    }

    @Test func concurrentSyncCallsShareOneRun() async throws {
        try await engine.commit(edit("x"))
        async let a: Void = engine.sync()
        async let b: Void = engine.sync()
        _ = await (a, b)
        #expect(api.pushed.count == 1) // the second round found the outbox empty
        #expect(await engine.state == .idle)
    }
}

struct SSEParserTests {
    @Test func everySeqEventIsDispatchedAndPingsAreIgnored() {
        var p = SSEParser()
        let lines = ["retry: 5000", ": ping", "event: seq", #"data: {"seq":3}"#, "event: notes", "data: {}", "event: seq", #"data: {"seq":4}"#]
        #expect(lines.compactMap { p.feed($0) } == ["seq", "notes", "seq"])
    }

    @Test func dataWithoutAnEventIsAMessage() {
        var p = SSEParser()
        #expect(p.feed("data: x") == "message")
    }
}

extension APIClientTests {
    @Test func pullAndPushSpeakTheWireFormat() async throws {
        FakeServer.seen = []
        FakeServer.handler = { req in
            switch req.url!.path {
            case "/api/v1/sync/pull":
                #expect(req.url!.query == "cursor=7&limit=500")
                return (200, #"{"records":[{"entity":"task","id":"t1","list_id":"l1","seq":8,"fields":{"title":{"v":"A","hlc":"1.0000.x"}},"deleted":null,"restored":null}],"list_removed":[{"list_id":"l2","seq":8}],"next_cursor":8,"has_more":false,"server_hlc":"9.0000.srv"}"#)
            case "/api/v1/sync/push":
                let body = try! JSONSerialization.jsonObject(with: req.httpBody!) as! [String: Any]
                #expect(body["device_id"] as? String == "d1")
                let change = (body["changes"] as! [[String: Any]])[0]
                #expect(change["change_id"] as? String == "c1" && change["list_id"] as? String == "l1")
                #expect(change["deleted"] == nil) // absent, not null
                return (200, #"{"results":[{"change_id":"c1","status":"applied"}],"server_hlc":"9.0000.srv"}"#)
            default: return (404, "{}")
            }
        }
        let store = MemoryTokenStore()
        store.save(Tokens(access: "A", refresh: "R", deviceId: "d1"))
        let api = APIClient(server: URL(string: "https://remio.test")!, tokens: store, session: FakeServer.session())
        let p = try await api.pull(cursor: 7, modules: nil)
        #expect(p.records.single?.fields["title"]?.v == .string("A"))
        #expect(p.listRemoved == [ListRemoved(listId: "l2", seq: 8)])
        let r = try await api.push(deviceId: "d1", changes: [Change(changeId: "c1", entity: "task", id: "t1", listId: "l1",
                                                                     fields: ["title": Field(v: .string("A"), hlc: "1.0000.d1")])])
        #expect(r.results.single?.status == "applied")
        #expect(FakeServer.seen.last == "POST /api/v1/sync/push Bearer A")
    }
}

extension Array {
    var single: Element? { count == 1 ? first : nil }
}

@Suite struct MergeBusyTests {
    private func f(_ v: String, _ hlc: String = "100.0000.a") -> Field { Field(v: .string(v), hlc: hlc) }

    @Test func busyFromTheServerDropsWhatWasReadable() {
        let read = Rec(entity: "event", id: "e1", listId: "c1", seq: 5, fields: ["title": f("Onkologie"), "start": f("2026-12-17T10:30:00")])
        let busy = Rec(entity: "event", id: "e1", listId: "c1", seq: 9, fields: ["start": f("2026-12-17T10:30:00")], busy: true)
        let m = mergeRec(read, busy)
        #expect(m.busy)
        #expect(Set(m.fields.keys) == ["start"])
        // an older page that still says busy does not wipe a record already readable again
        var newer = read; newer.seq = 12
        let again = mergeRec(newer, busy)
        #expect(Set(again.fields.keys) == ["title", "start"])
        #expect(!again.busy)
    }
}
