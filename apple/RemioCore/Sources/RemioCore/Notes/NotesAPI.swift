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
}
