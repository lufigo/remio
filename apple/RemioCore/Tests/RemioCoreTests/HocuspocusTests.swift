import Foundation
import Testing
import YrsBridge
@testable import RemioCore

private let note = "01890000-0000-7000-8000-0000000000aa"

private func vectorUpdate() -> Data {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appendingPathComponent("../../../../yrs-bridge/tests/vector1.json").standardized
    let all = try! JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! [String: Any]
    let s = Array((all["update"] as! String).utf8)
    var out = Data()
    var i = 0
    while i + 1 < s.count { out.append(UInt8(String(bytes: s[i...i + 1], encoding: .ascii)!, radix: 16)!); i += 2 }
    return out
}

private func text(_ d: YrsDoc) -> String { d.fragmentJson(name: "default") }

/// Plays the server side of the protocol with a Yrs document, the way Hocuspocus does it.
private final class FakeHocuspocus: @unchecked Sendable {
    let doc = YrsDoc()
    private let lock = NSLock()
    private(set) var updates = 0

    func answer(_ msg: Data, reply: (Data) -> Void) {
        let r = Lib0Reader(msg)
        _ = try! r.string()
        let frame = { (type: Int) in Lib0Writer().string(note).uint(type) }
        guard (try? r.uint()) == 0 else { return }
        switch try! r.uint() {
        case 0: // step 1: answer with step 2 and ask for the client's state
            reply(frame(0).uint(1).bytes(try! doc.encodeDiff(stateVector: try! r.bytes())).data)
            reply(frame(0).uint(0).bytes(doc.encodeStateVector()).data)
        case 1, 2:
            try! doc.applyUpdate(update: try! r.bytes())
            lock.withLock { updates += 1 }
            reply(frame(8).uint(1).data)
        default: break
        }
    }
}

/// A channel straight into a `FakeHocuspocus`, which can be taken offline.
private final class FakeChannel: NoteChannel, @unchecked Sendable {
    let server: FakeHocuspocus
    private let lock = NSRecursiveLock()
    private var session: HocuspocusSession?
    var online: Bool
    init(_ server: FakeHocuspocus, online: Bool = true) { self.server = server; self.online = online }

    func send(_ data: Data) {
        lock.withLock {
            guard online, let session else { return }
            server.answer(data) { session.receive($0) }
        }
    }
    func start(_ session: HocuspocusSession) { lock.withLock { self.session = session }; if online { session.onOpen() } }
    func stop() { session?.onClosed() }
    func goOnline() { online = true; session?.onOpen() }
}

private actor MemoryDocs: NoteDocCache {
    var docs: [String: CachedNoteDoc] = [:]
    func doc(_ id: String) -> CachedNoteDoc? { docs[id] }
    func put(_ doc: CachedNoteDoc) { docs[doc.id] = doc }
    func metas() -> [NoteDocMeta] { docs.values.map { NoteDocMeta(id: $0.id, dirty: $0.dirty, openedAt: $0.openedAt) } }
    func delete(_ ids: [String]) { for id in ids { docs[id] = nil } }
}

struct HocuspocusTests {
    @Test func varintsMatchLib0() throws {
        #expect(Lib0Writer().uint(300).data == Data([0xAC, 0x02]))
        #expect(try Lib0Reader(Lib0Writer().uint(300).data).uint() == 300)
        #expect(try Lib0Reader(Lib0Writer().string("čau").data).string() == "čau")
        #expect(try Lib0Reader(Data([1])).int() == 1)
        #expect(try Lib0Reader(Data([0x41])).int() == -1)
        #expect(try Lib0Reader(Data([0x80, 0x01])).int() == 64)
        #expect(throws: Lib0Reader.Malformed.self) { try Lib0Reader(Data([5, 1])).bytes() }
    }

    @Test func handshakeThenEditsReachTheServerAndAreAcknowledged() throws {
        let server = FakeHocuspocus()
        try server.doc.applyUpdate(update: vectorUpdate())
        let channel = FakeChannel(server)
        let session = HocuspocusSession(name: note, doc: YrsDoc()) { channel.send($0) }
        channel.start(session)

        #expect(session.state.synced)
        #expect(text(server.doc) == text(session.doc))
        #expect(!session.state.saving)

        try session.edit { try $0.textInsert(fragment: "default", path: [0, 0], offset: 5, text: "!", marks: []) }
        #expect(text(server.doc).contains("Title!"))
        #expect(!session.state.saving)
        #expect(!session.state.dirty)
    }

    private func awareness(_ id: Int, _ state: String) -> Data {
        Lib0Writer().string(note).uint(1).bytes(Lib0Writer().uint(1).uint(id).uint(1).string(state).data).data
    }

    @Test func presenceComesAndGoesAndWeAnnounceOurselves() {
        final class Box: @unchecked Sendable { var t = Date(timeIntervalSince1970: 0); var sent: [Data] = [] }
        let box = Box()
        let session = HocuspocusSession(name: note, doc: YrsDoc(), me: NotePeer(name: "Me", color: "#fff"), now: { box.t }) { box.sent.append($0) }
        session.onOpen()
        #expect(box.sent.contains { String(decoding: $0, as: UTF8.self).contains("\"name\":\"Me\"") })
        session.receive(awareness(7, ##"{"user":{"name":"Jana","color":"#f00"}}"##))
        session.receive(awareness(8, ##"{"user":{"name":"Jana","color":"#f00"}}"##)) // a second window of the same person
        session.receive(awareness(9, #"{"cursor":null}"#)) // no user: not a person to show
        #expect(session.state.peers == [NotePeer(name: "Jana", color: "#f00")])
        box.sent = []
        session.receive(Lib0Writer().string(note).uint(3).data) // query awareness: answer with ours
        #expect(box.sent.count == 1)
        box.t = Date(timeIntervalSince1970: 31)
        session.heartbeat() // quiet for 30 s: gone
        #expect(session.state.peers.isEmpty)
        session.receive(awareness(7, #"{"user":{"name":"Jana"}}"#))
        session.receive(awareness(7, "null"))
        #expect(session.state.peers.isEmpty)
        box.sent = []
        session.close()
        #expect(String(decoding: box.sent.last!, as: UTF8.self).hasSuffix("null")) // leaving
    }

    @Test func carets_goOutWithOurStateAndComeInFromTheWebShape() throws {
        final class Box: @unchecked Sendable { var sent: [Data] = [] }
        let box = Box()
        let doc = YrsDoc()
        let session = HocuspocusSession(name: note, doc: doc, me: NotePeer(name: "Me", color: "#0a7aff")) { box.sent.append($0) }
        session.onOpen()
        let e = NoteEdits(doc: doc)
        e.replace(0, 0, with: "Hello")
        let pos = try #require(NoteCursors.sticky(doc, e.flow(), offset: 3))
        box.sent = []
        session.setCursor(anchor: pos, head: pos)
        let out = String(decoding: try #require(box.sent.last), as: UTF8.self)
        #expect(out.contains("\"cursor\":{") && out.contains("\"anchor\":{\"") && out.contains("\"assoc\":-1"))
        box.sent = []
        session.setCursor(anchor: nil, head: nil)
        #expect(String(decoding: try #require(box.sent.last), as: UTF8.self).contains("\"cursor\":null"))
        box.sent = []
        session.setCursor(anchor: nil, head: nil) // already gone: nothing to say
        #expect(box.sent.isEmpty)
        // what y-tiptap sends: relative positions with type, tname and item
        let item = try #require(try JSONSerialization.jsonObject(with: Data(pos.utf8)) as? [String: Any])["item"]!
        let itemJSON = String(decoding: try JSONSerialization.data(withJSONObject: item), as: UTF8.self)
        let rel = #"{"type":null,"tname":null,"item":"# + itemJSON + #","assoc":-1}"#
        session.receive(awareness(7, ##"{"user":{"name":"Jana","color":"#ff3b30"},"cursor":{"anchor":"## + rel + #","head":"# + rel + "}}"))
        let c = try #require(session.state.cursors.first)
        #expect(c.name == "Jana" && c.color == "#ff3b30" && c.client == 7)
        #expect(NoteCursors.resolve(doc, e.flow(), c.head) == 3)
        e.replace(0, 0, with: ">> ") // the caret moves with the text typed before it
        #expect(NoteCursors.resolve(doc, e.flow(), c.anchor) == 6)
        session.receive(awareness(7, #"{"user":{"name":"Jana"},"cursor":null}"#))
        #expect(session.state.cursors.isEmpty && session.state.peers.count == 1)
    }

    @Test func remoteUpdatesAreNotEchoedBack() throws {
        final class Box: @unchecked Sendable { var sent = 0 }
        let box = Box()
        let session = HocuspocusSession(name: note, doc: YrsDoc()) { _ in box.sent += 1 }
        session.onOpen()
        let before = box.sent
        let w = YrsDoc()
        try w.applyUpdate(update: vectorUpdate())
        session.receive(Lib0Writer().string(note).uint(0).uint(2).bytes(w.encodeState()).data)
        #expect(box.sent == before)
        #expect(text(session.doc).contains("Title"))
        #expect(!session.state.dirty)
    }

    @Test func pingIsAnsweredAndForeignOrBrokenMessagesIgnored() {
        final class Box: @unchecked Sendable { var sent: [Data] = [] }
        let box = Box()
        let session = HocuspocusSession(name: note, doc: YrsDoc()) { box.sent.append($0) }
        session.receive(Data([9]))
        #expect(box.sent == [Data([10])])
        session.receive(Lib0Writer().string("other").uint(0).uint(2).bytes(Data([0, 0])).data)
        session.receive(Data([200])) // truncated varint
        session.receive(Lib0Writer().string(note).uint(0).uint(2).data.prefix(40) + Data([0xff]))
        #expect(box.sent.count == 1)
    }

    @Test func permissionDeniedIsRemembered() {
        let session = HocuspocusSession(name: note, doc: YrsDoc()) { _ in }
        session.receive(Lib0Writer().string(note).uint(2).uint(1).string("forbidden").data)
        #expect(session.state.denied == "forbidden")
    }

    @Test func socketRequestUsesBearerTokenAndSecureSchemeUnlessLocalHTTP() async {
        let tokens = MemoryTokenStore()
        tokens.save(Tokens(access: "tok", refresh: "r", deviceId: nil))
        let secure = await APIClient(server: URL(string: "https://remio.example/base")!, tokens: tokens).notesSocketRequest()
        #expect(secure?.url?.absoluteString == "wss://remio.example/base/api/v1/notes/ws")
        #expect(secure?.value(forHTTPHeaderField: "Authorization") == "Bearer tok")
        let local = await APIClient(server: URL(string: "http://localhost:3000")!, tokens: tokens).notesSocketRequest()
        #expect(local?.url?.absoluteString == "ws://localhost:3000/api/v1/notes/ws")
        let none = await APIClient(server: URL(string: "https://remio.example")!, tokens: MemoryTokenStore()).notesSocketRequest()
        #expect(none == nil)
    }
}

@MainActor
struct NoteDocumentTests {
    private func settle() async { for _ in 0..<5 { await Task.yield() } }

    @Test func editsMadeOfflineAreKeptAndReachTheServerOnReconnect() async throws {
        let server = FakeHocuspocus()
        try server.doc.applyUpdate(update: vectorUpdate())
        let cache = MemoryDocs()

        // First visit online: the document comes from the server and is saved on the device.
        let first = FakeChannel(server)
        let a = NoteDocument(id: note, channel: first, cache: cache)
        await a.open()
        await settle()
        #expect(a.loaded && a.sync.synced)
        await a.close()
        #expect(await cache.doc(note)?.dirty == false)

        // Second visit offline: the saved state shows, an edit marks it dirty and is saved.
        let offline = FakeChannel(server, online: false)
        let b = NoteDocument(id: note, channel: offline, cache: cache)
        await b.open()
        #expect(b.loaded)
        #expect(b.fragmentJSON.contains("Title"))
        try b.session.edit { try $0.textInsert(fragment: "default", path: [0, 0], offset: 0, text: "Off ", marks: []) }
        await settle()
        #expect(b.sync.dirty)
        await b.close()
        #expect(await cache.doc(note)?.dirty == true)
        #expect(!text(server.doc).contains("Off Title"))

        // Third visit with a connection: the handshake carries the offline edit, the note is clean again.
        let back = FakeChannel(server, online: false)
        let c = NoteDocument(id: note, channel: back, cache: cache)
        await c.open()
        #expect(c.sync.dirty)
        back.goOnline()
        await settle()
        #expect(text(server.doc).contains("Off Title"))
        #expect(!c.sync.dirty && !c.sync.saving)
        await c.close()
        #expect(await cache.doc(note)?.dirty == false)
    }

    @Test func windowsShowingTheSameNoteShareOneDocumentUntilTheLastLetsGo() async throws {
        let server = FakeHocuspocus()
        try server.doc.applyUpdate(update: vectorUpdate())
        let other = "01890000-0000-7000-8000-0000000000bb"
        let store = NotesStore(service: FakeNotes(NotesTreeData(collections: [], nodes: [], shared: []))) { id in
            NoteDocument(id: id, channel: FakeChannel(server), cache: MemoryDocs())
        }
        store.show(note, viewer: "a")
        let doc = try #require(store.document(note))
        store.show(note, viewer: "b") // a second window on the same note
        #expect(store.document(note) === doc)
        store.show(other, viewer: "a") // the first window moves on: the second still shows the note
        #expect(store.document(note) === doc)
        #expect(store.document(other) != nil)
        #expect(store.openNote === store.document(other))
        store.show(nil, viewer: "b") // nobody shows it any more
        #expect(store.document(note) == nil)
        await store.closeNote()
        #expect(store.openDocuments.isEmpty)
        #expect(store.openNote == nil)
    }

    @Test func theOpenNoteFollowsTheSelectionAndClosesBeforeTheNext() async throws {
        let server = FakeHocuspocus()
        try server.doc.applyUpdate(update: vectorUpdate())
        let cache = MemoryDocs()
        let store = NotesStore(service: FakeNotes(NotesTreeData(collections: [], nodes: [], shared: []))) { id in
            NoteDocument(id: id, channel: FakeChannel(server), cache: cache)
        }
        store.show(note)
        let first = try #require(store.openNote)
        store.show(note) // the same note again keeps the document
        #expect(store.openNote === first)
        store.show("01890000-0000-7000-8000-0000000000bb")
        await store.closeNote()
        #expect(store.openNote == nil)
        #expect(await cache.doc(note)?.dirty == false) // the first one was saved on its way out
    }

    @Test func anEmptyShellIsNeverSaved() async {
        let cache = MemoryDocs()
        let d = NoteDocument(id: note, channel: FakeChannel(FakeHocuspocus(), online: false), cache: cache)
        await d.open()
        await d.close()
        #expect(await cache.doc(note) == nil)
    }

    @Test func evictionKeepsRecentAndDirtyNotes() {
        let t = { (s: Double) in Date(timeIntervalSince1970: s) }
        let metas = [
            NoteDocMeta(id: "old-clean", dirty: false, openedAt: t(1)),
            NoteDocMeta(id: "old-dirty", dirty: true, openedAt: t(2)),
            NoteDocMeta(id: "new", dirty: false, openedAt: t(3)),
        ]
        #expect(NoteDocLimits.evictions(metas, max: 1) == ["old-clean"])
        #expect(NoteDocLimits.evictions(metas, max: 3).isEmpty)
    }

    @Test func databaseKeepsNoteDocsUntilSignOut() throws {
        let db = try AppDatabase.inMemory()
        let d = CachedNoteDoc(id: note, state: Data([1, 2, 3]), dirty: true, openedAt: Date(timeIntervalSince1970: 5))
        try db.putNoteDoc(d)
        #expect(try db.noteDoc(note) == d)
        #expect(try db.noteDocMetas() == [NoteDocMeta(id: note, dirty: true, openedAt: d.openedAt)])
        try db.eraseAll()
        #expect(try db.noteDoc(note) == nil)
    }
}
