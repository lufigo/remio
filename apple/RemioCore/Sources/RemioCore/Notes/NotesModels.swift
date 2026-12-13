import Foundation

// Wire types of the notes API (api/openapi.yaml, /notes/...), D-054 to D-063. Unknown fields are ignored.

public enum NoteRole: String, Codable, Sendable { case owner, editor, viewer }

public struct NoteCollection: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var color: String?
    public var icon: String?
    public var position: String
    public var role: NoteRole

    public var canEdit: Bool { role != .viewer }
    public var isOwner: Bool { role == .owner }

    public init(id: String, name: String, color: String? = nil, icon: String? = nil, position: String = "a0", role: NoteRole = .owner) {
        self.id = id; self.name = name; self.color = color; self.icon = icon; self.position = position; self.role = role
    }
}

public struct NoteNode: Codable, Hashable, Sendable, Identifiable {
    public enum Kind: String, Codable, Sendable { case folder, note }

    public var id: String
    public var collectionId: String
    public var parentId: String?
    public var kind: Kind
    public var title: String
    public var icon: String?
    public var color: String?
    public var position: String
    public var template: Bool
    public var updatedAt: String?
    /// Notes only (D-076): the start of the text on one line, and when the content last changed (nil: no document yet).
    public var preview: String?
    public var editedAt: String?

    public var isNote: Bool { kind == .note }
    /// What a list sorts and groups notes by: the content change, else the last change of the node itself.
    public var changedAt: String? { editedAt ?? updatedAt }

    enum CodingKeys: String, CodingKey {
        case id, collectionId = "collection_id", parentId = "parent_id", kind, title, icon, color, position, template
        case updatedAt = "updated_at", preview, editedAt = "edited_at"
    }

    public init(id: String, collectionId: String, parentId: String? = nil, kind: Kind, title: String, icon: String? = nil, color: String? = nil,
                position: String = "a0", template: Bool = false, updatedAt: String? = nil, preview: String? = nil, editedAt: String? = nil) {
        self.id = id; self.collectionId = collectionId; self.parentId = parentId; self.kind = kind; self.title = title; self.icon = icon
        self.color = color; self.position = position; self.template = template; self.updatedAt = updatedAt; self.preview = preview; self.editedAt = editedAt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        collectionId = try c.decode(String.self, forKey: .collectionId)
        parentId = try c.decodeIfPresent(String.self, forKey: .parentId)
        kind = try c.decode(Kind.self, forKey: .kind)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        icon = try c.decodeIfPresent(String.self, forKey: .icon)
        color = try c.decodeIfPresent(String.self, forKey: .color)
        position = try c.decodeIfPresent(String.self, forKey: .position) ?? "a0"
        template = try c.decodeIfPresent(Bool.self, forKey: .template) ?? false
        updatedAt = try c.decodeIfPresent(String.self, forKey: .updatedAt)
        preview = try c.decodeIfPresent(String.self, forKey: .preview)
        editedAt = try c.decodeIfPresent(String.self, forKey: .editedAt)
    }
}

/// A note shared with the user on its own, outside their collections (D-061).
public struct SharedNote: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public var icon: String?
    public var role: NoteRole
    public var sharedBy: String
    public var updatedAt: String?
    public var preview: String?
    public var editedAt: String?

    public var changedAt: String? { editedAt ?? updatedAt }

    enum CodingKeys: String, CodingKey {
        case id, title, icon, role, sharedBy = "shared_by", updatedAt = "updated_at", preview, editedAt = "edited_at"
    }

    public init(id: String, title: String, icon: String? = nil, role: NoteRole = .viewer, sharedBy: String = "", updatedAt: String? = nil, preview: String? = nil, editedAt: String? = nil) {
        self.id = id; self.title = title; self.icon = icon; self.role = role; self.sharedBy = sharedBy; self.updatedAt = updatedAt; self.preview = preview; self.editedAt = editedAt
    }
}

public struct NotesTreeData: Codable, Hashable, Sendable {
    public var collections: [NoteCollection]
    public var nodes: [NoteNode]
    public var shared: [SharedNote]
    public var embeds: Bool

    public init(collections: [NoteCollection] = [], nodes: [NoteNode] = [], shared: [SharedNote] = [], embeds: Bool = true) {
        self.collections = collections; self.nodes = nodes; self.shared = shared; self.embeds = embeds
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        collections = try c.decodeIfPresent([NoteCollection].self, forKey: .collections) ?? []
        nodes = try c.decodeIfPresent([NoteNode].self, forKey: .nodes) ?? []
        shared = try c.decodeIfPresent([SharedNote].self, forKey: .shared) ?? []
        embeds = try c.decodeIfPresent(Bool.self, forKey: .embeds) ?? true
    }
}

public struct TrashedCollection: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var color: String?
    public var deletedAt: String
    enum CodingKeys: String, CodingKey { case id, name, color, deletedAt = "deleted_at" }
    public init(id: String, name: String, color: String? = nil, deletedAt: String) { self.id = id; self.name = name; self.color = color; self.deletedAt = deletedAt }
}

public struct TrashedNode: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var collectionId: String
    public var kind: NoteNode.Kind
    public var title: String
    public var deletedAt: String
    enum CodingKeys: String, CodingKey { case id, collectionId = "collection_id", kind, title, deletedAt = "deleted_at" }
    public init(id: String, collectionId: String, kind: NoteNode.Kind, title: String, deletedAt: String) {
        self.id = id; self.collectionId = collectionId; self.kind = kind; self.title = title; self.deletedAt = deletedAt
    }
}

public struct NotesTrash: Codable, Hashable, Sendable {
    public var collections: [TrashedCollection]
    public var nodes: [TrashedNode]
    public var isEmpty: Bool { collections.isEmpty && nodes.isEmpty }
    public var count: Int { collections.count + nodes.count }
    public init(collections: [TrashedCollection] = [], nodes: [TrashedNode] = []) { self.collections = collections; self.nodes = nodes }
}

// MARK: - Properties, info, people, files (D-062, D-063)

public struct PropOption: Codable, Hashable, Sendable {
    public var name: String
    public var color: String?
    public init(name: String, color: String? = nil) { self.name = name; self.color = color }
}

/// A property definition. `type`: text, number, date, checkbox, select, multi, url, user, note.
public struct PropDef: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var type: String
    public var options: [PropOption]
    public var colored: Bool
    public var defaultValue: JSONValue?
    public var position: String

    enum CodingKeys: String, CodingKey { case id, name, type, options, colored, defaultValue = "default_value", position }

    public init(id: String, name: String, type: String, options: [PropOption] = [], colored: Bool = false, defaultValue: JSONValue? = nil, position: String = "a0") {
        self.id = id; self.name = name; self.type = type; self.options = options; self.colored = colored; self.defaultValue = defaultValue; self.position = position
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        type = try c.decodeIfPresent(String.self, forKey: .type) ?? "text"
        options = try c.decodeIfPresent([PropOption].self, forKey: .options) ?? []
        colored = try c.decodeIfPresent(Bool.self, forKey: .colored) ?? false
        defaultValue = try c.decodeIfPresent(JSONValue.self, forKey: .defaultValue)
        position = try c.decodeIfPresent(String.self, forKey: .position) ?? "a0"
    }

    public static let types = ["text", "number", "date", "checkbox", "select", "multi", "url", "user", "note"]
}

public struct Backlink: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public init(id: String, title: String = "") { self.id = id; self.title = title }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
    }
}

/// `GET notes/nodes/:id/info`: the info panel of a note.
public struct NoteInfo: Codable, Hashable, Sendable {
    public var createdAt: String
    public var updatedAt: String
    public var createdBy: String
    public var words: Int
    public var properties: [PropDef]
    public var backlinks: [Backlink]

    enum CodingKeys: String, CodingKey { case createdAt = "created_at", updatedAt = "updated_at", createdBy = "created_by", words, properties, backlinks }

    public init(createdAt: String = "", updatedAt: String = "", createdBy: String = "", words: Int = 0, properties: [PropDef] = [], backlinks: [Backlink] = []) {
        self.createdAt = createdAt; self.updatedAt = updatedAt; self.createdBy = createdBy; self.words = words; self.properties = properties; self.backlinks = backlinks
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt) ?? ""
        updatedAt = try c.decodeIfPresent(String.self, forKey: .updatedAt) ?? ""
        createdBy = try c.decodeIfPresent(String.self, forKey: .createdBy) ?? ""
        words = try c.decodeIfPresent(Int.self, forKey: .words) ?? 0
        properties = try c.decodeIfPresent([PropDef].self, forKey: .properties) ?? []
        backlinks = try c.decodeIfPresent([Backlink].self, forKey: .backlinks) ?? []
    }
}

/// A member of a collection or someone a note is shared with: who can be mentioned or picked in a `user` property.
public struct NotePerson: Codable, Hashable, Sendable, Identifiable {
    public var userId: String
    public var displayName: String
    /// In the collection (owner, editor, viewer) or on the shared note (editor, viewer).
    public var role: NoteRole?
    public var id: String { userId }
    enum CodingKeys: String, CodingKey { case userId = "user_id", displayName = "display_name", role }
    public init(userId: String, displayName: String, role: NoteRole? = nil) { self.userId = userId; self.displayName = displayName; self.role = role }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        userId = try c.decode(String.self, forKey: .userId)
        displayName = try c.decodeIfPresent(String.self, forKey: .displayName) ?? ""
        role = try? c.decodeIfPresent(NoteRole.self, forKey: .role)
    }
}

/// An uploaded file of a note; `kind` is "image" when the server recognised an image, else "file".
public struct NoteFile: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var kind: String
    public var size: Int
    public init(id: String, name: String, kind: String, size: Int) { self.id = id; self.name = name; self.kind = kind; self.size = size }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? "file"
        size = try c.decodeIfPresent(Int.self, forKey: .size) ?? 0
    }
    public var isImage: Bool { kind == "image" }
}

/// Done or not of a task the note was made from (D-058).
public struct NoteTaskState: Codable, Hashable, Sendable {
    public var taskId: String
    public var done: Bool
    public var deleted: Bool
    enum CodingKeys: String, CodingKey { case taskId = "task_id", done, deleted }
    public init(taskId: String, done: Bool = false, deleted: Bool = false) { self.taskId = taskId; self.done = done; self.deleted = deleted }
}
