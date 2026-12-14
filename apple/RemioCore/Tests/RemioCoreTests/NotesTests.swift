import Foundation
import Testing
@testable import RemioCore

private func node(_ id: String, _ c: String, _ parent: String? = nil, _ kind: NoteNode.Kind = .note, _ title: String = "", pos: String = "a0", edited: String? = nil) -> NoteNode {
    NoteNode(id: id, collectionId: c, parentId: parent, kind: kind, title: title, position: pos, updatedAt: "2026-12-01T10:00:00.000Z", preview: "p-" + id, editedAt: edited)
}

/// Two collections: "c1" (owner) with folder f1 ⊃ f2, notes n1 (top), n2 (in f1), n3 (in f2); "c2" (editor) with n4; "c3" read only.
private let sample = NotesTreeData(
    collections: [
        NoteCollection(id: "c2", name: "Team", position: "a1", role: .editor),
        NoteCollection(id: "c1", name: "Mine", position: "a0", role: .owner),
        NoteCollection(id: "c3", name: "Read", position: "a2", role: .viewer),
    ],
    nodes: [
        node("f1", "c1", nil, .folder, "Projects", pos: "a1"),
        node("f2", "c1", "f1", .folder, "Remio"),
        node("n1", "c1", nil, .note, "Top", pos: "a0", edited: "2026-12-12T09:00:00.000Z"),
        node("n2", "c1", "f1", .note, "Plan", pos: "a2", edited: "2026-12-12T09:41:00.000Z"),
        node("n3", "c1", "f2", .note, "Ideas", edited: "2026-11-24T08:00:00.000Z"),
        node("n4", "c2", nil, .note, "Team note"),
    ],
    shared: [SharedNote(id: "s1", title: "From Jana", role: .viewer, sharedBy: "Jana", preview: "hi", editedAt: "2026-12-10T12:00:00.000Z")])

struct NoteTreeTests {
    let t = NoteTree(sample)

    @Test func changesLocallyBeforeTheServerAnswers() {
        let renamed = t.updating("n2") { $0.title = "Renamed" }
        #expect(renamed.node("n2")?.title == "Renamed")
        #expect(renamed.notes(in: .folder("f1")).first { $0.id == "n2" }?.title == "Renamed")
        #expect(t.updating("nope") { $0.title = "X" } == t)
        let gone = t.removing("f1") // the folder and everything below it
        #expect(gone.node("f1") == nil && gone.node("f2") == nil && gone.node("n2") == nil && gone.node("n3") == nil)
        #expect(gone.node("n1") != nil && gone.node("n4") != nil)
    }

    @Test func searchesNotesFoldersAndSharedLocally() {
        // title before preview, then the newest; accents and case ignored; shared notes are in, folders apart
        #expect(t.searchNotes("PLAN").map(\.id) == ["n2"])
        #expect(t.searchNotes("p-n").map(\.id) == ["n2", "n1", "n4", "n3"])
        #expect(t.searchNotes("jána").map(\.id) == ["s1"])
        #expect(t.searchNotes("team p-n4").map(\.id) == ["n4"])
        #expect(t.searchNotes(" ").isEmpty)
        #expect(t.searchFolders("rem").map(\.id) == ["f2"])
        #expect(t.searchFolders("plan").isEmpty)
        let template = t.updating("n2") { $0.template = true }
        #expect(template.searchNotes("plan").isEmpty)
    }

    @Test func ordersCollectionsAndSiblingsByPosition() {
        #expect(t.collections.map(\.id) == ["c1", "c2", "c3"])
        #expect(t.kids("c1", nil).map(\.id) == ["n1", "f1"])
        #expect(t.folders("c1", nil).map(\.id) == ["f1"])
    }

    @Test func folderListsEverythingBelowNewestFirstWithLocation() {
        let items = t.notes(in: .folder("f1"))
        #expect(items.map(\.id) == ["n2", "n3"])
        #expect(items[0].location == nil) // directly in the folder
        #expect(items[1].location == "Remio")
        #expect(items[0].preview == "p-n2")
        #expect(t.notes(in: .collection("c1")).map(\.id) == ["n2", "n1", "n3"])
        #expect(t.notes(in: .collection("c1"))[0].location == "Projects")
        #expect(t.notes(in: .shared).map(\.sharedBy) == ["Jana"])
        #expect(t.noteCount(.folder("f2")) == 1)
        #expect(items.map(\.place) == ["Projects", "Remio"])
        #expect(t.notes(in: .collection("c1")).first { $0.id == "n1" }?.place == "Mine")
    }

    @Test func previewLeavesOutTheTitle() {
        #expect(NoteTree.body("Plan Second line", "Plan") == "Second line")
        #expect(NoteTree.body("Plan", "Plan") == "")
        #expect(NoteTree.body("Planet earth", "Plan") == "Planet earth") // only a whole first line goes
        #expect(NoteTree.body("Other text", "Plan") == "Other text")
        #expect(NoteTree.body(nil, "Plan") == "")
    }

    @Test func rolesComeFromTheCollectionOrTheShare() {
        #expect(t.role(of: "n3") == .owner)
        #expect(t.role(of: "s1") == .viewer)
        #expect(!t.canEdit("s1"))
        #expect(t.descends("n3", from: "f1"))
        #expect(!t.descends("n1", from: "f1"))
    }

    @Test func newItemsGoLastAndCopiesRightAfter() throws {
        #expect(t.positionLast("c1", nil) > "a1")
        let after = t.positionAfter(sample.nodes[2]) // n1 at a0, next sibling f1 at a1
        #expect(after > "a0" && after < "a1")
        #expect(t.collectionPositionLast() > "a2")
    }

    @Test func moveTargetsFollowTheServerRules() {
        let f1 = t.node("f1")!
        let ids = t.moveTargets(for: f1).map(\.id)
        #expect(!ids.contains("f1") && !ids.contains("f2")) // not into itself or below
        #expect(ids.contains("c:c2")) // owner of c1 may move to another collection
        #expect(!ids.contains("c:c3")) // read only
        #expect(t.moveTargets(for: f1).first { $0.id == "c:c1" }?.current == true)

        let n4 = t.node("n4")!
        #expect(t.moveTargets(for: n4).map(\.collectionId) == ["c2"]) // an editor stays in the collection
    }
}

struct NoteDateGroupTests {
    var cal: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Prague")!; return c }
    let now = NoteDates.parse("2026-12-12T15:00:00.000Z")!

    private func g(_ s: String) -> NoteDateGroup { NoteDateGroup.of(NoteDates.parse(s), now: now, calendar: cal) }

    @Test func groupsLikeAppleNotes() {
        #expect(g("2026-12-12T00:30:00.000Z") == .today) // 01:30 in Prague
        #expect(g("2026-12-11T20:00:00.000Z") == .previous7Days) // yesterday
        #expect(g("2026-12-06T10:00:00.000Z") == .previous7Days)
        #expect(g("2026-12-02T10:00:00.000Z") == .month(year: 2026, month: 12)) // older days of this month
        #expect(g("2026-11-20T10:00:00.000Z") == .month(year: 2026, month: 11))
        #expect(g("2026-03-01T10:00:00.000Z") == .month(year: 2026, month: 3))
        #expect(g("2025-12-31T10:00:00.000Z") == .year(2025))
        #expect(NoteDateGroup.of(nil, now: now, calendar: cal) == .undated)
        #expect(NoteDates.parse("2026-12-12T15:00:00Z") != nil)
    }

    @Test func sectionsAreRunsOfTheSameGroup() {
        let items = NoteTree(sample).notes(in: .collection("c1"))
        let s = NoteDateGroup.sections(items, now: now, calendar: cal)
        #expect(s.map(\.0) == [.today, .month(year: 2026, month: 11)])
        #expect(s[0].1.map(\.id) == ["n2", "n1"])
    }
}

/// An in-memory server with just enough of the rules to drive the store.
final class FakeNotes: NotesService, @unchecked Sendable {
    private let lock = NSLock()
    private var data: NotesTreeData
    private var deleted: [String: String] = [:] // node or collection id -> deleted_at
    var offline = false
    var refuse: String?
    private(set) var calls: [String] = []

    init(_ data: NotesTreeData) { self.data = data }

    private func step(_ name: String) throws(APIError) {
        let (off, code) = lock.withLock { calls.append(name); return (offline, refuse) }
        if off { throw .network("offline") }
        if let code { throw .server(status: 409, code: code) }
    }

    func notesTree() async throws(APIError) -> NotesTreeData {
        try step("tree")
        return lock.withLock {
            var d = data
            d.collections.removeAll { deleted[$0.id] != nil }
            d.nodes.removeAll { n in deleted[n.collectionId] != nil || ancestors(n).contains { deleted[$0] != nil } }
            return d
        }
    }

    private func ancestors(_ n: NoteNode) -> [String] {
        var out = [n.id]; var p = n.parentId
        while let id = p { out.append(id); p = data.nodes.first { $0.id == id }?.parentId }
        return out
    }

    func notesTrash() async throws(APIError) -> NotesTrash {
        try step("trash")
        return lock.withLock {
            NotesTrash(collections: data.collections.filter { deleted[$0.id] != nil }.map { TrashedCollection(id: $0.id, name: $0.name, deletedAt: deleted[$0.id]!) },
                       nodes: data.nodes.filter { deleted[$0.id] != nil }.map { TrashedNode(id: $0.id, collectionId: $0.collectionId, kind: $0.kind, title: $0.title, deletedAt: deleted[$0.id]!) })
        }
    }

    func createCollection(id: String, name: String, color: String?, position: String) async throws(APIError) {
        try step("createCollection \(name) \(position)")
        lock.withLock { data.collections.append(NoteCollection(id: id, name: name, color: color, position: position, role: .owner)) }
    }

    func patchCollection(_ id: String, _ fields: [String: JSONValue]) async throws(APIError) {
        try step("patchCollection \(id)")
        lock.withLock {
            guard let i = data.collections.firstIndex(where: { $0.id == id }) else { return }
            if case .string(let n)? = fields["name"] { data.collections[i].name = n }
        }
    }

    func deleteCollection(_ id: String) async throws(APIError) { try step("deleteCollection"); lock.withLock { deleted[id] = "2026-12-12T10:00:00.000Z" } }
    func restoreCollection(_ id: String) async throws(APIError) { try step("restoreCollection"); lock.withLock { _ = deleted.removeValue(forKey: id) } }

    func createNode(id: String, collectionId: String, parentId: String?, kind: NoteNode.Kind, title: String, position: String) async throws(APIError) {
        try step("createNode \(kind.rawValue) \(title) \(position)")
        lock.withLock { data.nodes.append(NoteNode(id: id, collectionId: collectionId, parentId: parentId, kind: kind, title: title, position: position)) }
    }

    func patchNode(_ id: String, _ fields: [String: JSONValue]) async throws(APIError) {
        try step("patchNode \(id) \(fields.keys.sorted().joined(separator: ","))")
        lock.withLock {
            guard let i = data.nodes.firstIndex(where: { $0.id == id }) else { return }
            if case .string(let t)? = fields["title"] { data.nodes[i].title = t }
            if let p = fields["parent_id"] { if case .string(let s) = p { data.nodes[i].parentId = s } else { data.nodes[i].parentId = nil } }
            if case .string(let c)? = fields["collection_id"] { data.nodes[i].collectionId = c }
            if case .string(let pos)? = fields["position"] { data.nodes[i].position = pos }
            if case .bool(let t)? = fields["template"] { data.nodes[i].template = t }
        }
    }

    func deleteNode(_ id: String) async throws(APIError) { try step("deleteNode"); lock.withLock { deleted[id] = "2026-12-12T10:00:00.000Z" } }
    func restoreNode(_ id: String) async throws(APIError) { try step("restoreNode"); lock.withLock { _ = deleted.removeValue(forKey: id) } }

    func duplicateNode(_ id: String, newId: String, position: String, title: String) async throws(APIError) {
        try step("duplicate \(title)")
        lock.withLock {
            guard var n = data.nodes.first(where: { $0.id == id }) else { return }
            n.id = newId; n.position = position; n.title = title
            data.nodes.append(n)
        }
    }

    func notesEvents() async -> AsyncThrowingStream<Void, any Error> { AsyncThrowingStream { $0.finish() } }

    func noteInfo(_ id: String) async throws(APIError) -> NoteInfo { try step("info"); return NoteInfo() }
    func collectionProperties(_ collectionId: String) async throws(APIError) -> [PropDef] { try step("properties"); return [] }
    func createCollectionProperty(_ collectionId: String, id: String, name: String, type: String, position: String) async throws(APIError) { try step("createProperty \(name)") }
    func notePeople(collectionId: String?, noteId: String) async throws(APIError) -> [NotePerson] { try step("people"); return [] }
    func uploadNoteFile(noteId: String, name: String, data: Data) async throws(APIError) -> NoteFile { try step("upload \(name)"); return NoteFile(id: UUID().uuidString.lowercased(), name: name, kind: "file", size: data.count) }
    func noteFileBytes(_ id: String) async throws(APIError) -> Data { try step("file"); return Data() }
    func noteTaskStates(_ noteId: String) async throws(APIError) -> [NoteTaskState] { try step("tasks"); return [] }
    func noteComments(_ noteId: String) async throws(APIError) -> [NoteComment] { try step("comments"); return [] }
    func addNoteComment(_ noteId: String, id: String, parentId: String?, body: String) async throws(APIError) { try step("comment \(body)") }
    func resolveNoteComment(_ id: String, _ resolved: Bool) async throws(APIError) { try step("resolve \(resolved)") }
    func deleteNoteComment(_ id: String) async throws(APIError) { try step("uncomment") }
    func noteVersions(_ noteId: String) async throws(APIError) -> [NoteVersion] { try step("versions"); return [] }
    func saveNoteVersion(_ noteId: String) async throws(APIError) { try step("save version") }
    func noteVersion(_ id: String) async throws(APIError) -> NoteVersionDoc { try step("version"); return NoteVersionDoc(id: id, createdAt: "", doc: .null) }
    func restoreNoteVersion(_ id: String) async throws(APIError) { try step("restore version") }
    func instantiate(_ templateId: String, id: String, parentId: String?, position: String) async throws(APIError) {
        try step("instantiate \(templateId) \(parentId ?? "-")")
        let ok = lock.withLock { () -> Bool in
            guard let t = data.nodes.first(where: { $0.id == templateId && $0.template }) else { return false }
            data.nodes.append(NoteNode(id: id, collectionId: t.collectionId, parentId: parentId, kind: .note, title: t.title, position: position))
            return true
        }
        if !ok { throw .server(status: 409, code: "not_a_template") }
    }
    func sharePeople(collection: Bool, _ id: String) async throws(APIError) -> [NotePerson] { try step("share people"); return [] }
    func setShareRole(collection: Bool, _ id: String, userId: String, role: NoteRole) async throws(APIError) { try step("role \(role.rawValue)") }
    func removeShare(collection: Bool, _ id: String, userId: String) async throws(APIError) { try step("unshare") }
    func searchUsers(_ q: String) async throws(APIError) -> [Person] { try step("users"); return [] }
    func noteLinks(_ noteId: String) async throws(APIError) -> [NoteLink] { try step("links"); return [] }
    func createNoteLink(_ noteId: String, password: String?, expiresAt: Date?) async throws(APIError) -> NoteLink { try step("link"); throw .server(status: 409, code: "links_disabled") }
    func revokeNoteLink(_ id: String) async throws(APIError) { try step("revoke") }
    func searchNotes(_ q: String) async throws(APIError) -> [NoteSearchHit] { try step("search \(q)"); return [] }
    var mentioned: [NoteMention] = []
    func noteMentions() async throws(APIError) -> [NoteMention] { lock.withLock { mentioned } }
    func exportMarkdown(collection: Bool, _ id: String) async throws(APIError) -> Data { try step("export"); return Data() }
    func importMarkdown(collectionId: String, parentId: String?, name: String, data: Data) async throws(APIError) -> NoteImportResult {
        try step("import \(name)"); return NoteImportResult(notes: 1, folders: 0, files: 0)
    }
}

private actor MemoryCache: NotesTreeCache {
    var stored: (tree: Data, trash: Data?)?
    func load() async -> (tree: Data, trash: Data?)? { stored }
    func save(tree: Data, trash: Data) async { stored = (tree, trash) }
}

@MainActor
struct NotesStoreTests {
    @Test func mentionsComeWithTheTreeAndShowWhatTheTreeKnows() async {
        let server = FakeNotes(sample)
        server.mentioned = [NoteMention(id: "n2", title: "Plan", updatedAt: "2026-12-12T09:41:00.000Z"),
                            NoteMention(id: "s1", title: "From Jana", updatedAt: "2026-12-10T12:00:00.000Z"),
                            NoteMention(id: "x9", title: "Elsewhere", updatedAt: "2026-12-01T10:00:00.000Z")]
        let store = NotesStore(service: server)
        await store.refresh()
        let items = store.mentionItems
        #expect(items.map(\.id) == ["n2", "s1", "x9"]) // the server's order, the latest changed first
        #expect(items[0].preview == "p-n2" && items[0].location == "Projects")
        #expect(items[1].sharedBy == "Jana")
        #expect(items[2].title == "Elsewhere" && items[2].preview.isEmpty)
        #expect(store.tree?.notes(in: .mentions).isEmpty == true)
    }

    @Test func loadsAndKeepsACopyThatShowsOffline() async throws {
        let server = FakeNotes(sample)
        let cache = MemoryCache()
        let a = NotesStore(service: server, cache: cache)
        await a.refresh()
        #expect(a.tree?.collections.count == 3)
        #expect(!a.offline)

        server.offline = true
        let b = NotesStore(service: server, cache: cache) // the app started again without a connection
        await b.refresh()
        #expect(b.tree?.notes(in: .folder("f1")).map(\.id) == ["n2", "n3"])
        #expect(b.offline)
        #expect(b.error == nil) // the offline label says it, no alert

        let empty = NotesStore(service: server, cache: MemoryCache())
        await empty.refresh()
        #expect(empty.tree == nil)
        #expect(empty.error == "network")
    }

    @Test func createsAfterTheLastSiblingAndRefusesBlankFolders() async throws {
        let server = FakeNotes(sample)
        let s = NotesStore(service: server)
        await s.refresh()
        let id = try #require(await s.create(.note, in: "c1", parent: "f1", title: "  New  "))
        #expect(s.tree?.node(id)?.title == "New")
        #expect(s.tree!.node(id)!.position > "a2")
        #expect(await s.create(.folder, in: "c1", parent: nil, title: " ") == nil)
        let c = try #require(await s.createCollection(name: "Recipes"))
        #expect(s.tree?.collections.last?.id == c)
    }

    @Test func deleteGoesToTheTrashAndRestores() async throws {
        let server = FakeNotes(sample)
        let s = NotesStore(service: server)
        await s.refresh()
        #expect(await s.delete(s.tree!.node("f1")!))
        #expect(s.tree?.node("n3") == nil) // everything below goes with it
        #expect(s.trash.nodes.map(\.id) == ["f1"])
        #expect(await s.restore("f1"))
        #expect(s.tree?.node("n3") != nil)
        #expect(s.trash.isEmpty)
    }

    @Test func movesToAnotherCollectionAndDuplicates() async throws {
        let server = FakeNotes(sample)
        let s = NotesStore(service: server)
        await s.refresh()
        let n2 = s.tree!.node("n2")!
        let target = try #require(s.tree!.moveTargets(for: n2).first { $0.id == "c:c2" })
        #expect(await s.move(n2, to: target))
        #expect(server.calls.contains("patchNode n2 collection_id,parent_id,position"))
        #expect(s.tree?.node("n2")?.collectionId == "c2")
        let copy = try #require(await s.duplicate(s.tree!.node("n1")!, title: "Top copy"))
        #expect(s.tree?.node(copy)?.title == "Top copy")
    }

    @Test func aRefusedWriteShowsItsCode() async throws {
        let server = FakeNotes(sample)
        let s = NotesStore(service: server)
        await s.refresh()
        server.refuse = "cycle"
        #expect(await s.rename(s.tree!.node("n1")!, to: "X") == false)
        #expect(s.error == "cycle")
        s.clearError()
        #expect(s.error == nil)
        #expect(await s.rename(s.tree!.node("f1")!, to: "") == false) // a folder needs a name, nothing is sent
    }

    @Test func aRefusedOrOfflineChangeIsUndone() async throws {
        let server = FakeNotes(sample)
        let s = NotesStore(service: server)
        await s.refresh()
        server.refuse = "forbidden"
        #expect(await s.rename(s.tree!.node("n1")!, to: "X") == false)
        #expect(s.tree?.node("n1")?.title == "Top") // the refresh after the refusal brings the server's name
        server.refuse = nil
        server.offline = true
        #expect(await s.delete(s.tree!.node("f1")!) == false)
        #expect(s.tree?.node("n3") != nil) // no connection to refresh: the tree is put back
        #expect(await s.setTemplate(s.tree!.node("n1")!, true) == false)
        #expect(s.tree?.node("n1")?.template == false)
    }

    @Test func templatesAreMarkedAndMakeNewNotes() async throws {
        let server = FakeNotes(sample)
        let s = NotesStore(service: server)
        await s.refresh()
        #expect(await s.fromTemplate(s.tree!.node("n1")!, parent: nil) == nil) // not a template yet: nothing is sent
        #expect(await s.setTemplate(s.tree!.node("n1")!, true))
        #expect(s.tree?.node("n1")?.template == true)
        #expect(s.templates.map(\.id) == ["n1"])
        #expect(await s.setTemplate(s.tree!.node("f1")!, true) == false) // folders are never templates
        let id = try #require(await s.fromTemplate(s.tree!.node("n1")!, parent: "f1"))
        #expect(server.calls.contains("instantiate n1 f1"))
        #expect(s.tree?.node(id)?.parentId == "f1")
        #expect(s.tree!.node(id)!.position > "a2")
        #expect(await s.importMarkdown(into: "c1", parent: nil, name: "x.md", data: Data("# x".utf8))?.notes == 1)
    }
}
