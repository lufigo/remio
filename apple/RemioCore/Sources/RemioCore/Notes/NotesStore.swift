import Foundation
import Observation

/// Device storage of the notes tree: the last tree and trash as the server sent them (JSON), shown at once and offline.
public protocol NotesTreeCache: Sendable {
    func load() async -> (tree: Data, trash: Data?)?
    func save(tree: Data, trash: Data) async
}

/// Keeps them in the `meta` table under `notes.tree` and `notes.trash` (the keys Android uses), so signing out
/// (`eraseAll`) forgets them with everything else.
public struct DatabaseNotesCache: NotesTreeCache {
    let db: AppDatabase
    public init(_ db: AppDatabase) { self.db = db }

    public func load() async -> (tree: Data, trash: Data?)? {
        guard let t = try? db.meta("notes.tree") else { return nil }
        return (Data(t.utf8), (try? db.meta("notes.trash")).map { Data($0.utf8) })
    }

    public func save(tree: Data, trash: Data) async {
        try? db.setMeta("notes.tree", String(decoding: tree, as: UTF8.self))
        try? db.setMeta("notes.trash", String(decoding: trash, as: UTF8.self))
    }
}

/// The tree, trash and every tree edit of the notes module (Apple stage 2, step 2; like `NotesStore` on Android).
/// Edits go to the server first and the tree is then reloaded: the server owns the rules (roles, cycles, trash), a
/// refused write only shows its code in `error`. Creating, moving and deleting need a connection.
@MainActor @Observable
public final class NotesStore {
    public private(set) var tree: NoteTree?
    public private(set) var trash = NotesTrash()
    /// Code of the last refused write (`forbidden`, `cycle`, `parent_trashed`, `network`…), until `clearError`.
    public private(set) var error: String?
    /// The shown tree is the copy on the device, because the last reload could not reach the server.
    public private(set) var offline = false
    /// Notes that mention the user, the latest changed first (reloaded with the tree; empty when it could not load).
    public private(set) var mentions: [NoteMention] = []
    /// Rows of the Mentions list.
    public var mentionItems: [NoteListItem] { tree.map { t in mentions.map { t.item(for: $0) } } ?? [] }
    /// A reload of the tree is on its way.
    public private(set) var refreshing = false

    /// The server, for what the open note loads on its own (info, people, files).
    public let service: any NotesService
    /// The signed-in user: the value of `@author` property defaults.
    public var meId = ""
    private let cache: (any NotesTreeCache)?
    /// Notes made on this device in this session: they get their property defaults once opened.
    @ObservationIgnored private var fresh: Set<String> = []

    private let documents: (@MainActor (String) -> NoteDocument)?

    public init(service: any NotesService, cache: (any NotesTreeCache)? = nil, documents: (@MainActor (String) -> NoteDocument)? = nil) {
        self.service = service
        self.cache = cache
        self.documents = documents
    }

    /// The live document of the selected note (step 3), nil without one or where none can be made (tests, previews).
    /// It follows the selection rather than the note screen's lifetime: SwiftUI may cancel a screen's task while the
    /// screen stays, which would leave a closed document on show. With several viewers (Mac windows, D-082) it is the
    /// one shown last.
    public private(set) var openNote: NoteDocument?
    /// Open documents by note id: one per note, however many windows show it.
    public private(set) var openDocuments: [String: NoteDocument] = [:]
    /// The note each viewer shows (`main` on iOS, a window on the Mac).
    @ObservationIgnored private var viewers: [String: String] = [:]
    @ObservationIgnored private var switching: Task<Void, Never>?

    /// The open document of a note, nil when no viewer shows it.
    public func document(_ id: String) -> NoteDocument? { openDocuments[id] }

    /// Shows `id` in a viewer: its document opens unless another viewer has it open already, and the document the
    /// viewer showed before closes once no viewer shows it. Opens and closes run one after another.
    public func show(_ id: String?, viewer: String = "main") {
        let before = viewers[viewer]
        guard before != id else { return }
        viewers[viewer] = id
        var opened: NoteDocument?
        if let id, openDocuments[id] == nil, let d = documents?(id) {
            openDocuments[id] = d
            opened = d
        }
        var closed: NoteDocument?
        if let before, before != id, !viewers.values.contains(before) { closed = openDocuments.removeValue(forKey: before) }
        if let id { openNote = openDocuments[id] } else if openNote.map({ openDocuments[$0.id] == nil }) ?? false {
            openNote = viewers.values.lazy.compactMap { self.openDocuments[$0] }.first
        }
        let previous = switching
        switching = Task {
            await previous?.value
            await closed?.close()
            await opened?.open()
        }
    }

    /// Closes every open note and waits until each is saved and disconnected (sign-out).
    public func closeNote() async {
        for v in Array(viewers.keys) { show(nil, viewer: v) }
        await switching?.value
    }

    public func clearError() { error = nil }

    public func refresh() async {
        if tree == nil, let saved = await cache?.load(), let t = try? JSONDecoder().decode(NotesTreeData.self, from: saved.tree) {
            tree = NoteTree(t) // the saved copy first: at once, and without a connection
            trash = saved.trash.flatMap { try? JSONDecoder().decode(NotesTrash.self, from: $0) } ?? NotesTrash()
        }
        refreshing = true
        defer { refreshing = false }
        do {
            async let t = service.notesTree()
            async let tr = service.notesTrash()
            async let m = { [service] in try? await service.noteMentions() }()
            let (newTree, newTrash) = try await (t, tr)
            if let newMentions = await m, newMentions != mentions { mentions = newMentions }
            if tree?.data != newTree { tree = NoteTree(newTree) }
            if trash != newTrash { trash = newTrash }
            offline = false
            if let a = try? JSONEncoder().encode(newTree), let b = try? JSONEncoder().encode(newTrash) { await cache?.save(tree: a, trash: b) }
        } catch let e as APIError {
            if case .network = e {
                offline = true
                if tree == nil { error = "network" } // with a saved copy on screen the offline label says it
            } else {
                error = e.code ?? "error"
            }
        } catch {
            self.error = "error"
        }
    }

    /// Reloads on every `notes` event while it runs (the screen of the notes module is open).
    public func runLive(retry: Duration = .seconds(5)) async {
        while !Task.isCancelled {
            do {
                for try await _ in await service.notesEvents() { await refresh() }
            } catch APIError.signedOut {
                return
            } catch {}
            try? await Task.sleep(for: retry)
        }
    }

    /// Runs a write, reloads, and says whether it went through.
    @discardableResult
    private func write(_ block: () async throws(APIError) -> Void) async -> Bool {
        var ok = true
        do { try await block() } catch {
            ok = false
            self.error = Self.code(error)
        }
        await refresh()
        return ok
    }

    /// A write the user sees at once (Doherty threshold): the tree changes here first, the server's answer and the
    /// refresh after it confirm the change, and a refused one is undone.
    private func write(showing change: (NoteTree) -> NoteTree, _ block: () async throws(APIError) -> Void) async -> Bool {
        let before = tree
        let shown = tree.map(change)
        tree = shown
        let ok = await write(block)
        // after a refused write the refresh brings the server's tree; when it could not, the change is undone here
        if !ok, tree == shown { tree = before }
        return ok
    }

    private static func code(_ e: APIError) -> String {
        if case .network = e { return "network" }
        return e.code ?? "error"
    }

    private static func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    // MARK: collections

    /// Returns the new collection's id, nil when refused.
    public func createCollection(name: String, color: String? = nil) async -> String? {
        let n = Self.trimmed(name)
        guard !n.isEmpty, let tree else { return nil }
        let id = Uuid7.generate()
        return await write { () async throws(APIError) in try await service.createCollection(id: id, name: n, color: color, position: tree.collectionPositionLast()) } ? id : nil
    }

    @discardableResult
    public func renameCollection(_ c: NoteCollection, to name: String) async -> Bool {
        let n = Self.trimmed(name)
        guard !n.isEmpty, n != c.name else { return false }
        return await write { () async throws(APIError) in try await service.patchCollection(c.id, ["name": .string(n)]) }
    }

    @discardableResult
    public func recolorCollection(_ c: NoteCollection, _ color: String?) async -> Bool {
        await write { () async throws(APIError) in try await service.patchCollection(c.id, ["color": color.map(JSONValue.string) ?? .null]) }
    }

    @discardableResult
    public func deleteCollection(_ c: NoteCollection) async -> Bool {
        await write { () async throws(APIError) in try await service.deleteCollection(c.id) }
    }

    @discardableResult
    public func restoreCollection(_ id: String) async -> Bool {
        await write { () async throws(APIError) in try await service.restoreCollection(id) }
    }

    // MARK: nodes

    /// Creates a note or folder after the last sibling; returns its id, nil when refused.
    public func create(_ kind: NoteNode.Kind, in collectionId: String, parent: String?, title: String) async -> String? {
        guard let tree else { return nil }
        let t = Self.trimmed(title)
        if kind == .folder && t.isEmpty { return nil }
        let id = Uuid7.generate()
        let pos = tree.positionLast(collectionId, parent)
        let ok = await write { () async throws(APIError) in
            try await service.createNode(id: id, collectionId: collectionId, parentId: parent, kind: kind, title: t, position: pos)
        }
        if ok && kind == .note { fresh.insert(id) }
        return ok ? id : nil
    }

    /// True once for a note made here: the caller gives it the defaults of its properties.
    public func takeFresh(_ id: String) -> Bool { fresh.remove(id) != nil }

    @discardableResult
    public func rename(_ n: NoteNode, to title: String) async -> Bool {
        let t = Self.trimmed(title)
        guard t != n.title, !(t.isEmpty && !n.isNote) else { return false }
        return await write(showing: { $0.updating(n.id) { $0.title = t } }) { () async throws(APIError) in
            try await service.patchNode(n.id, ["title": .string(t)])
        }
    }

    @discardableResult
    public func recolor(_ n: NoteNode, _ color: String?) async -> Bool {
        await write(showing: { $0.updating(n.id) { $0.color = color } }) { () async throws(APIError) in
            try await service.patchNode(n.id, ["color": color.map(JSONValue.string) ?? .null])
        }
    }

    /// Moves to the end of another folder or of a collection's top level; a move to another collection says so.
    @discardableResult
    public func move(_ n: NoteNode, to target: NoteTree.MoveTarget) async -> Bool {
        guard let tree, !target.current else { return false }
        var body: [String: JSONValue] = [
            "parent_id": target.folderId.map(JSONValue.string) ?? .null,
            "position": .string(tree.positionLast(target.collectionId, target.folderId)),
        ]
        if target.collectionId != n.collectionId { body["collection_id"] = .string(target.collectionId) }
        let position = tree.positionLast(target.collectionId, target.folderId)
        // a move to another collection takes the folder's contents along on the server: it shows after the answer
        let local = target.collectionId == n.collectionId
        return await write(showing: { local ? $0.updating(n.id) { $0.parentId = target.folderId; $0.position = position } : $0 }) {
            () async throws(APIError) in try await service.patchNode(n.id, body)
        }
    }

    /// A copy right after the original, with everything inside (server side, up to 500 items). Returns the copy's id.
    public func duplicate(_ n: NoteNode, title: String) async -> String? {
        guard let tree else { return nil }
        let id = Uuid7.generate()
        let pos = tree.positionAfter(n)
        return await write { () async throws(APIError) in try await service.duplicateNode(n.id, newId: id, position: pos, title: title) } ? id : nil
    }

    /// Marks a note as a template or back (D-062).
    @discardableResult
    public func setTemplate(_ n: NoteNode, _ on: Bool) async -> Bool {
        guard n.isNote, n.template != on else { return false }
        return await write(showing: { $0.updating(n.id) { $0.template = on } }) { () async throws(APIError) in
            try await service.patchNode(n.id, ["template": .bool(on)])
        }
    }

    /// A new note from a template at the end of `parent` (its collection's top level for nil); the server fills in
    /// `{{datum}}` and `{{název}}`. Returns the new note's id.
    public func fromTemplate(_ template: NoteNode, parent: String?) async -> String? {
        guard let tree, template.template else { return nil }
        let id = Uuid7.generate()
        let pos = tree.positionLast(template.collectionId, parent)
        return await write { () async throws(APIError) in
            try await service.instantiate(template.id, id: id, parentId: parent, position: pos)
        } ? id : nil
    }

    /// Imports Markdown (one `.md` or a ZIP of them, e.g. from Obsidian) into a collection or folder.
    public func importMarkdown(into collectionId: String, parent: String?, name: String, data: Data) async -> NoteImportResult? {
        var result: NoteImportResult?
        await write { () async throws(APIError) in
            result = try await service.importMarkdown(collectionId: collectionId, parentId: parent, name: name, data: data)
        }
        return result
    }

    /// Templates the user may make notes from: notes marked as templates in collections they can write to.
    public var templates: [NoteNode] {
        guard let tree else { return [] }
        return tree.data.nodes.filter { $0.template && $0.isNote && tree.canEdit($0.id) }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    @discardableResult
    public func delete(_ n: NoteNode) async -> Bool {
        await write(showing: { $0.removing(n.id) }) { () async throws(APIError) in try await service.deleteNode(n.id) }
    }

    @discardableResult
    public func restore(_ id: String) async -> Bool {
        await write { () async throws(APIError) in try await service.restoreNode(id) }
    }
}
