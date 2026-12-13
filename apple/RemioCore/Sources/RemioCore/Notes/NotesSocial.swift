import Foundation

// Comments, history, templates, sharing, public links, search and Markdown import and export of notes
// (Apple stage 2, step 6; server routes in server/src/modules/notes, like NotesApi on Android).

public struct NoteComment: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var parentId: String?
    public var authorId: String?
    public var author: String?
    public var body: String
    /// The text a thread made on the web is anchored to; comments made here have none (as on Android).
    public var quote: String?
    public var createdAt: String
    public var resolvedAt: String?

    public var isResolved: Bool { resolvedAt != nil }

    enum CodingKeys: String, CodingKey {
        case id, parentId = "parent_id", authorId = "author_id", author, body, quote, createdAt = "created_at", resolvedAt = "resolved_at"
    }

    public init(id: String, parentId: String? = nil, authorId: String? = nil, author: String? = nil, body: String, quote: String? = nil,
                createdAt: String, resolvedAt: String? = nil) {
        self.id = id; self.parentId = parentId; self.authorId = authorId; self.author = author; self.body = body; self.quote = quote
        self.createdAt = createdAt; self.resolvedAt = resolvedAt
    }
}

/// A thread: a comment and its replies (one level deep, D-062), oldest first.
public struct NoteThread: Hashable, Sendable, Identifiable {
    public var root: NoteComment
    public var replies: [NoteComment]
    public var id: String { root.id }

    /// Open threads first, each group oldest first; replies whose comment is gone are dropped.
    public static func build(_ comments: [NoteComment]) -> [NoteThread] {
        let roots = comments.filter { $0.parentId == nil }
        let byParent = Dictionary(grouping: comments.filter { $0.parentId != nil }, by: { $0.parentId! })
        let threads = roots.map { NoteThread(root: $0, replies: (byParent[$0.id] ?? []).sorted { $0.createdAt < $1.createdAt }) }
        return threads.sorted { ($0.root.isResolved ? 1 : 0, $0.root.createdAt) < ($1.root.isResolved ? 1 : 0, $1.root.createdAt) }
    }
}

public struct NoteVersion: Codable, Hashable, Sendable, Identifiable {
    public enum Reason: String, Codable, Sendable { case auto, manual, restore }
    public var id: String
    public var reason: Reason
    public var createdAt: String
    public var createdBy: String?
    enum CodingKeys: String, CodingKey { case id, reason, createdAt = "created_at", createdBy = "created_by" }
    public init(id: String, reason: Reason, createdAt: String, createdBy: String? = nil) {
        self.id = id; self.reason = reason; self.createdAt = createdAt; self.createdBy = createdBy
    }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        reason = (try? c.decode(Reason.self, forKey: .reason)) ?? .auto
        createdAt = try c.decode(String.self, forKey: .createdAt)
        createdBy = try c.decodeIfPresent(String.self, forKey: .createdBy)
    }
}

/// A saved version: its content as ProseMirror JSON, shown as plain text (`NoteVersionText`).
public struct NoteVersionDoc: Codable, Hashable, Sendable {
    public var id: String
    public var createdAt: String
    public var doc: JSONValue
    enum CodingKeys: String, CodingKey { case id, createdAt = "created_at", doc }
    public init(id: String, createdAt: String, doc: JSONValue) { self.id = id; self.createdAt = createdAt; self.doc = doc }
}

/// A public link of a note (D-063). The token, and so the address, comes only in the answer that made it.
public struct NoteLink: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var createdAt: String
    public var expiresAt: String?
    public var hasPassword: Bool
    public var path: String?
    enum CodingKeys: String, CodingKey { case id, createdAt = "created_at", expiresAt = "expires_at", hasPassword = "has_password", path }
}

/// A note that mentions the user (`GET /notes/mentions`, the sidebar's Mentions).
public struct NoteMention: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public var updatedAt: String
    enum CodingKeys: String, CodingKey { case id, title, updatedAt = "updated_at" }
    public init(id: String, title: String, updatedAt: String) { self.id = id; self.title = title; self.updatedAt = updatedAt }
}

public struct NoteSearchHit: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public var collectionId: String
    public var snippet: String
    enum CodingKeys: String, CodingKey { case id, title, collectionId = "collection_id", snippet }
    public init(id: String, title: String, collectionId: String, snippet: String) {
        self.id = id; self.title = title; self.collectionId = collectionId; self.snippet = snippet
    }
}

public struct NoteImportResult: Codable, Hashable, Sendable {
    public var notes: Int
    public var folders: Int
    public var files: Int
    public init(notes: Int, folders: Int, files: Int) { self.notes = notes; self.folders = folders; self.files = files }
}

extension APIClient {
    private func ids(_ ids: String?...) throws(APIError) {
        for case let id? in ids where UUID(uuidString: id) == nil { throw .server(status: 400, code: "bad_id") }
    }

    // MARK: comments

    public func noteComments(_ noteId: String) async throws(APIError) -> [NoteComment] {
        try ids(noteId)
        return try await send("GET", "notes/nodes/\(noteId)/comments")
    }

    public func addNoteComment(_ noteId: String, id: String, parentId: String?, body: String) async throws(APIError) {
        try ids(noteId, id, parentId)
        var b: [String: JSONValue] = ["id": .string(id), "body": .string(body)]
        if let parentId { b["parent_id"] = .string(parentId) }
        let _: Empty = try await send("POST", "notes/nodes/\(noteId)/comments", body: b)
    }

    public func resolveNoteComment(_ id: String, _ resolved: Bool) async throws(APIError) {
        try ids(id)
        let _: Empty = try await send("PATCH", "notes/comments/\(id)", body: ["resolved": JSONValue.bool(resolved)])
    }

    public func deleteNoteComment(_ id: String) async throws(APIError) {
        try ids(id)
        let _: Empty = try await send("DELETE", "notes/comments/\(id)")
    }

    // MARK: history

    public func noteVersions(_ noteId: String) async throws(APIError) -> [NoteVersion] {
        try ids(noteId)
        return try await send("GET", "notes/nodes/\(noteId)/versions")
    }

    public func saveNoteVersion(_ noteId: String) async throws(APIError) {
        try ids(noteId)
        let _: Empty = try await send("POST", "notes/nodes/\(noteId)/versions")
    }

    public func noteVersion(_ id: String) async throws(APIError) -> NoteVersionDoc {
        try ids(id)
        return try await send("GET", "notes/versions/\(id)")
    }

    public func restoreNoteVersion(_ id: String) async throws(APIError) {
        try ids(id)
        let _: Empty = try await send("POST", "notes/versions/\(id)/restore")
    }

    // MARK: templates

    public func instantiate(_ templateId: String, id: String, parentId: String?, position: String) async throws(APIError) {
        try ids(templateId, id, parentId)
        let b: [String: JSONValue] = ["id": .string(id), "parent_id": parentId.map(JSONValue.string) ?? .null, "position": .string(position)]
        let _: Empty = try await send("POST", "notes/nodes/\(templateId)/instantiate", body: b)
    }

    // MARK: sharing

    private func sharePath(_ collection: Bool, _ id: String) -> String { collection ? "notes/collections/\(id)/members" : "notes/nodes/\(id)/shares" }

    public func sharePeople(collection: Bool, _ id: String) async throws(APIError) -> [NotePerson] {
        try ids(id)
        return try await send("GET", sharePath(collection, id))
    }

    public func setShareRole(collection: Bool, _ id: String, userId: String, role: NoteRole) async throws(APIError) {
        try ids(id, userId)
        guard role != .owner else { throw .server(status: 422, code: "owner") }
        let _: Empty = try await send("PUT", sharePath(collection, id) + "/\(userId)", body: ["role": JSONValue.string(role.rawValue)])
    }

    public func removeShare(collection: Bool, _ id: String, userId: String) async throws(APIError) {
        try ids(id, userId)
        let _: Empty = try await send("DELETE", sharePath(collection, id) + "/\(userId)")
    }

    // MARK: public links

    public func noteLinks(_ noteId: String) async throws(APIError) -> [NoteLink] {
        try ids(noteId)
        return try await send("GET", "notes/nodes/\(noteId)/links")
    }

    public func createNoteLink(_ noteId: String, password: String?, expiresAt: Date?) async throws(APIError) -> NoteLink {
        try ids(noteId)
        var b: [String: JSONValue] = [:]
        if let password, !password.isEmpty { b["password"] = .string(password) }
        if let expiresAt { b["expires_at"] = .string(expiresAt.formatted(.iso8601)) }
        return try await send("POST", "notes/nodes/\(noteId)/links", body: b)
    }

    public func revokeNoteLink(_ id: String) async throws(APIError) {
        try ids(id)
        let _: Empty = try await send("DELETE", "notes/links/\(id)")
    }

    /// The address a public link opens at: the server and the path it answered with (`/p/<token>`).
    public nonisolated func publicURL(_ path: String) -> URL? {
        guard path.hasPrefix("/p/"), path.dropFirst(3).allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }) else { return nil }
        var c = URLComponents(url: server, resolvingAgainstBaseURL: false)
        let prefix = c?.path.hasSuffix("/") == true ? String(c!.path.dropLast()) : (c?.path ?? "")
        c?.path = prefix + path
        c?.query = nil
        return c?.url
    }

    // MARK: search, import and export

    public func searchNotes(_ q: String) async throws(APIError) -> [NoteSearchHit] {
        try await send("GET", "notes/search", query: [URLQueryItem(name: "q", value: q)])
    }

    public func noteMentions() async throws(APIError) -> [NoteMention] {
        try await send("GET", "notes/mentions")
    }

    public func exportMarkdown(collection: Bool, _ id: String) async throws(APIError) -> Data {
        try ids(id)
        return try await raw("GET", collection ? "notes/collections/\(id)/markdown" : "notes/nodes/\(id)/markdown", body: nil)
    }

    public func importMarkdown(collectionId: String, parentId: String?, name: String, data: Data) async throws(APIError) -> NoteImportResult {
        try ids(collectionId, parentId)
        guard !data.isEmpty else { throw .server(status: 422, code: "empty") }
        var q = [URLQueryItem(name: "name", value: name)]
        if let parentId { q.append(URLQueryItem(name: "parent_id", value: parentId)) }
        let bytes = try await raw("POST", "notes/collections/\(collectionId)/import", query: q, body: data)
        do { return try JSONDecoder().decode(NoteImportResult.self, from: bytes) } catch { throw .decoding(String(describing: error)) }
    }
}

/// What an export is called on the device: the title made safe for a file name, `.zip` for an archive, else `.md`.
public enum NoteExport {
    public static func isZip(_ data: Data) -> Bool { data.starts(with: [0x50, 0x4B, 0x03, 0x04]) }

    public static func fileName(_ title: String, data: Data) -> String {
        var t = title.components(separatedBy: CharacterSet(charactersIn: "/\\:?%*|\"<>\n\r\t")).joined(separator: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
        if t.isEmpty { t = "note" }
        if t.count > 100 { t = String(t.prefix(100)) }
        return t + (isZip(data) ? ".zip" : ".md")
    }
}

/// The text of a saved version for reading (like `PmText` on Android): blocks on their own lines, list items with
/// a bullet, tasks with a box, atoms by their label.
public enum NoteVersionText {
    public static func text(_ doc: JSONValue) -> String {
        var out = ""
        walk(doc, &out)
        while out.hasSuffix("\n\n") { out.removeLast() }
        return out.trimmingCharacters(in: .newlines)
    }

    private static func walk(_ node: JSONValue, _ out: inout String) {
        guard case .object(let o) = node else { return }
        let type = o["type"]?.string ?? ""
        let attrs: [String: JSONValue] = { if case .object(let a)? = o["attrs"] { a } else { [:] } }()
        let content: [JSONValue] = { if case .array(let a)? = o["content"] { a } else { [] } }()
        switch type {
        case "text": out += o["text"]?.string ?? ""
        case "hardBreak": out += "\n"
        case "mention": out += "@" + (attrs["name"]?.string ?? "")
        case "noteLink", "taskRef": out += attrs["title"]?.string ?? ""
        case "emoji": out += ":" + (attrs["name"]?.string ?? "") + ":"
        case "image": out += "[" + (attrs["alt"]?.string ?? "") + "]\n"
        case "attachment": out += "[" + (attrs["name"]?.string ?? "") + "]\n"
        case "embed": out += (attrs["url"]?.string ?? attrs["src"]?.string ?? "") + "\n"
        case "horizontalRule": out += "---\n"
        case "listItem":
            out += "• "
            content.forEach { walk($0, &out) }
        case "taskItem":
            out += attrs["checked"]?.bool == true ? "[x] " : "[ ] "
            content.forEach { walk($0, &out) }
        case "tableRow":
            for (i, cell) in content.enumerated() {
                if i > 0 { out += "\t" }
                var c = ""
                walk(cell, &c)
                out += c.trimmingCharacters(in: .newlines).replacingOccurrences(of: "\n", with: " ")
            }
            out += "\n"
        default:
            content.forEach { walk($0, &out) }
            if isBlock(type), !out.hasSuffix("\n") { out += "\n" }
        }
    }

    private static func isBlock(_ t: String) -> Bool {
        ["paragraph", "heading", "codeBlock", "blockquote", "callout", "details", "detailsSummary", "detailsContent", "table"].contains(t)
    }
}
