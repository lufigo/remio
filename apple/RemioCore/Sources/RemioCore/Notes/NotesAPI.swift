import Foundation

/// What the notes store needs from the server (REST, /notes/..., D-054). `APIClient` implements it, tests use a fake.
public protocol NotesService: Sendable {
    func notesTree() async throws(APIError) -> NotesTreeData
    func notesTrash() async throws(APIError) -> NotesTrash
    func createCollection(id: String, name: String, color: String?, position: String) async throws(APIError)
    func patchCollection(_ id: String, _ fields: [String: JSONValue]) async throws(APIError)
    func deleteCollection(_ id: String) async throws(APIError)
    func restoreCollection(_ id: String) async throws(APIError)
    func createNode(id: String, collectionId: String, parentId: String?, kind: NoteNode.Kind, title: String, position: String) async throws(APIError)
    func patchNode(_ id: String, _ fields: [String: JSONValue]) async throws(APIError)
    func deleteNode(_ id: String) async throws(APIError)
    func restoreNode(_ id: String) async throws(APIError)
    func duplicateNode(_ id: String, newId: String, position: String, title: String) async throws(APIError)
    /// One SSE connection that yields on every `notes` event (the tree of this user changed).
    func notesEvents() async -> AsyncThrowingStream<Void, any Error>

    func noteInfo(_ id: String) async throws(APIError) -> NoteInfo
    func collectionProperties(_ collectionId: String) async throws(APIError) -> [PropDef]
    /// A new property made from a note: it belongs to the collection's owner and applies to that collection.
    func createCollectionProperty(_ collectionId: String, id: String, name: String, type: String, position: String) async throws(APIError)
    /// Who can be mentioned: the members of the collection, or for a note shared on its own, the people it is shared with.
    func notePeople(collectionId: String?, noteId: String) async throws(APIError) -> [NotePerson]
    func uploadNoteFile(noteId: String, name: String, data: Data) async throws(APIError) -> NoteFile
    func noteFileBytes(_ id: String) async throws(APIError) -> Data
    func noteTaskStates(_ noteId: String) async throws(APIError) -> [NoteTaskState]

    // stage 2, step 6 (NotesSocial.swift)
    func noteComments(_ noteId: String) async throws(APIError) -> [NoteComment]
    func addNoteComment(_ noteId: String, id: String, parentId: String?, body: String) async throws(APIError)
    func resolveNoteComment(_ id: String, _ resolved: Bool) async throws(APIError)
    func deleteNoteComment(_ id: String) async throws(APIError)
    func noteVersions(_ noteId: String) async throws(APIError) -> [NoteVersion]
    func saveNoteVersion(_ noteId: String) async throws(APIError)
    func noteVersion(_ id: String) async throws(APIError) -> NoteVersionDoc
    func restoreNoteVersion(_ id: String) async throws(APIError)
    func instantiate(_ templateId: String, id: String, parentId: String?, position: String) async throws(APIError)
    /// Members of a collection (`collection` true) or the people a note is shared with.
    func sharePeople(collection: Bool, _ id: String) async throws(APIError) -> [NotePerson]
    func setShareRole(collection: Bool, _ id: String, userId: String, role: NoteRole) async throws(APIError)
    func removeShare(collection: Bool, _ id: String, userId: String) async throws(APIError)
    func searchUsers(_ q: String) async throws(APIError) -> [Person]
    func noteLinks(_ noteId: String) async throws(APIError) -> [NoteLink]
    func createNoteLink(_ noteId: String, password: String?, expiresAt: Date?) async throws(APIError) -> NoteLink
    func revokeNoteLink(_ id: String) async throws(APIError)
    func searchNotes(_ q: String) async throws(APIError) -> [NoteSearchHit]
    /// Notes that mention the user and that the user may read, the latest changed first.
    func noteMentions() async throws(APIError) -> [NoteMention]
    /// Markdown of a note (a ZIP when it has files) or of a whole collection (always a ZIP).
    func exportMarkdown(collection: Bool, _ id: String) async throws(APIError) -> Data
    func importMarkdown(collectionId: String, parentId: String?, name: String, data: Data) async throws(APIError) -> NoteImportResult
}

/// Files of notes (25 MB, like attachments of tasks).
public enum NoteFiles {
    public static let maxBytes = 25 * 1024 * 1024

    /// The file id in an image's `src`: only `/api/v1/notes/files/<uuid>` is fetched, since every request carries
    /// the user's token and the document is written by others.
    public static func id(fromSrc src: String) -> String? {
        let prefix = "/api/v1/notes/files/"
        guard src.hasPrefix(prefix) else { return nil }
        let id = String(src.dropFirst(prefix.count))
        return UUID(uuidString: id) != nil && id.count == 36 ? id : nil
    }

    public static func src(_ id: String) -> String { "/api/v1/notes/files/\(id)" }
}

extension APIClient: NotesService {
    /// Never put an id that is not a UUID into a request path.
    private func uuid(_ ids: String?...) throws(APIError) {
        for case let id? in ids where UUID(uuidString: id) == nil { throw .server(status: 400, code: "bad_id") }
    }

    public func notesTree() async throws(APIError) -> NotesTreeData { try await send("GET", "notes/tree") }
    public func notesTrash() async throws(APIError) -> NotesTrash { try await send("GET", "notes/trash") }

    public func createCollection(id: String, name: String, color: String?, position: String) async throws(APIError) {
        try uuid(id)
        var body: [String: JSONValue] = ["id": .string(id), "name": .string(name), "position": .string(position)]
        if let color { body["color"] = .string(color) }
        let _: Empty = try await send("POST", "notes/collections", body: body)
    }

    public func patchCollection(_ id: String, _ fields: [String: JSONValue]) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("PATCH", "notes/collections/\(id)", body: fields)
    }

    public func deleteCollection(_ id: String) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("DELETE", "notes/collections/\(id)")
    }

    public func restoreCollection(_ id: String) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("POST", "notes/collections/\(id)/restore")
    }

    public func createNode(id: String, collectionId: String, parentId: String?, kind: NoteNode.Kind, title: String, position: String) async throws(APIError) {
        try uuid(id, collectionId, parentId)
        let body: [String: JSONValue] = [
            "id": .string(id), "collection_id": .string(collectionId), "parent_id": parentId.map(JSONValue.string) ?? .null,
            "kind": .string(kind.rawValue), "title": .string(title), "position": .string(position),
        ]
        let _: Empty = try await send("POST", "notes/nodes", body: body)
    }

    public func patchNode(_ id: String, _ fields: [String: JSONValue]) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("PATCH", "notes/nodes/\(id)", body: fields)
    }

    public func deleteNode(_ id: String) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("DELETE", "notes/nodes/\(id)")
    }

    public func restoreNode(_ id: String) async throws(APIError) {
        try uuid(id)
        let _: Empty = try await send("POST", "notes/nodes/\(id)/restore")
    }

    public func duplicateNode(_ id: String, newId: String, position: String, title: String) async throws(APIError) {
        try uuid(id, newId)
        let _: Empty = try await send("POST", "notes/nodes/\(id)/duplicate", body: ["id": newId, "position": position, "title": title])
    }

    public func notesEvents() async -> AsyncThrowingStream<Void, any Error> { await liveEvents(type: "notes") }

    public func noteInfo(_ id: String) async throws(APIError) -> NoteInfo {
        try uuid(id)
        return try await send("GET", "notes/nodes/\(id)/info")
    }

    public func collectionProperties(_ collectionId: String) async throws(APIError) -> [PropDef] {
        try uuid(collectionId)
        return try await send("GET", "notes/collections/\(collectionId)/properties")
    }

    public func createCollectionProperty(_ collectionId: String, id: String, name: String, type: String, position: String) async throws(APIError) {
        try uuid(collectionId, id)
        let body: [String: JSONValue] = ["id": .string(id), "name": .string(name), "type": .string(type), "position": .string(position)]
        let _: Empty = try await send("POST", "notes/collections/\(collectionId)/properties", body: body)
    }

    public func notePeople(collectionId: String?, noteId: String) async throws(APIError) -> [NotePerson] {
        try uuid(collectionId, noteId)
        if let collectionId { return try await send("GET", "notes/collections/\(collectionId)/members") }
        return try await send("GET", "notes/nodes/\(noteId)/shares")
    }

    public func uploadNoteFile(noteId: String, name: String, data: Data) async throws(APIError) -> NoteFile {
        try uuid(noteId)
        guard data.count <= NoteFiles.maxBytes else { throw .server(status: 413, code: "too_large") }
        let bytes = try await raw("POST", "notes/nodes/\(noteId)/files", query: [URLQueryItem(name: "name", value: name)], body: data)
        do { return try JSONDecoder().decode(NoteFile.self, from: bytes) } catch { throw .decoding(String(describing: error)) }
    }

    public func noteFileBytes(_ id: String) async throws(APIError) -> Data {
        try uuid(id)
        return try await raw("GET", "notes/files/\(id)", body: nil)
    }

    public func noteTaskStates(_ noteId: String) async throws(APIError) -> [NoteTaskState] {
        try uuid(noteId)
        return try await send("GET", "notes/nodes/\(noteId)/tasks")
    }
}
