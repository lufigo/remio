import Foundation

/// A tag belongs to one list (DATA-MODEL.md); a task carries it through a `task_tag` record.
public struct Tag: Identifiable, Hashable, Sendable {
    public var id: String
    public var listId: String
    public var name: String
    public var color: String?
}

/// A tag on a task: `id` is the `task_tag` record, removing the tag deletes it.
public struct TaskTagLink: Hashable, Sendable {
    public var id: String
    public var tagId: String
}

/// Membership of a list from sync (`list_member`); names come from `GET /lists/{id}/members`.
public struct ListMember: Hashable, Sendable {
    public var userId: String
    public var role: String
    public var isOwner: Bool { role == "owner" }
}

public struct Attachment: Identifiable, Hashable, Sendable {
    public var id: String
    public var taskId: String
    public var listId: String
    public var filename: String
    public var mime: String
    public var size: Int
    public var sha256: String
    /// The file reached the server (the server sets `status`); before that only the uploading device has it.
    public var uploaded: Bool
    public var uploadedBy: String?
}

/// Something in the trash (D-042): kept 30 days from deletion, restored by a newer restore HLC.
public struct TrashItem: Identifiable, Hashable, Sendable {
    public enum Kind: String, Sendable { case list, task }
    public var kind: Kind
    public var id: String
    public var listId: String
    public var title: String
    public var deletedAt: Date
    public var daysLeft: Int
}

/// Everything besides lists and tasks that the screens need, built from the same records.
public struct Extras: Sendable, Equatable {
    public var tags: [String: [Tag]] = [:] // by list
    public var taskTags: [String: [TaskTagLink]] = [:] // by task
    public var members: [String: [ListMember]] = [:] // by list
    public var attachments: [String: [Attachment]] = [:] // by task
    public var trash: [TrashItem] = []

    public init() {}

    public static let retentionDays = 30 // D-015

    public init(records: [Rec], now: Date = Date()) {
        let liveLists = Set(records.filter { $0.entity == Entities.list && !$0.isDeleted }.map(\.id))
        let liveTags = Set(records.filter { $0.entity == Entities.tag && !$0.isDeleted }.map(\.id))
        let deletedTasks = Set(records.filter { $0.entity == Entities.task && $0.isDeleted }.map(\.id))
        for r in records {
            switch r.entity {
            case Entities.tag where !r.isDeleted:
                tags[r.listId, default: []].append(Tag(id: r.id, listId: r.listId, name: r.value("name")?.string ?? "", color: r.value("color")?.string))
            case Entities.taskTag where !r.isDeleted:
                if let task = r.value("task_id")?.string, let tag = r.value("tag_id")?.string, liveTags.contains(tag) {
                    taskTags[task, default: []].append(TaskTagLink(id: r.id, tagId: tag))
                }
            case Entities.listMember where !r.isDeleted:
                if let u = r.value("user_id")?.string { members[r.listId, default: []].append(ListMember(userId: u, role: r.value("role")?.string ?? "member")) }
            case Entities.attachment where !r.isDeleted:
                if let task = r.value("task_id")?.string {
                    attachments[task, default: []].append(Attachment(
                        id: r.id, taskId: task, listId: r.listId, filename: r.value("filename")?.string ?? "",
                        mime: r.value("mime")?.string ?? "application/octet-stream", size: r.value("size_bytes")?.int ?? 0,
                        sha256: r.value("sha256")?.string ?? "", uploaded: r.value("status")?.string == "uploaded",
                        uploadedBy: r.value("uploaded_by")?.string))
                }
            case Entities.list where r.isDeleted:
                if let item = Self.trashed(r, kind: .list, title: r.value("name")?.string, now: now) { trash.append(item) }
            case Entities.task where r.isDeleted && liveLists.contains(r.listId):
                // a deleted subtask whose parent is in the trash too comes back with the parent
                if let p = r.value("parent_id")?.string, deletedTasks.contains(p) { continue }
                if let item = Self.trashed(r, kind: .task, title: r.value("title")?.string, now: now) { trash.append(item) }
            default:
                break
            }
        }
        for k in tags.keys { tags[k]!.sort { ($0.name.lowercased(), $0.id) < ($1.name.lowercased(), $1.id) } }
        for k in attachments.keys { attachments[k]!.sort { ($0.filename, $0.id) < ($1.filename, $1.id) } }
        trash.sort { ($0.deletedAt, $0.id) > ($1.deletedAt, $1.id) }
    }

    private static func trashed(_ r: Rec, kind: TrashItem.Kind, title: String?, now: Date) -> TrashItem? {
        guard let d = r.deleted, let hlc = Hlc.parse(d) else { return nil }
        let at = Date(timeIntervalSince1970: Double(hlc.wall) / 1000)
        let left = retentionDays - Int(now.timeIntervalSince(at) / 86_400)
        guard left > 0 else { return nil } // the server purges it any moment
        return TrashItem(kind: kind, id: r.id, listId: r.listId, title: title ?? "", deletedAt: at, daysLeft: left)
    }

    public func tags(of taskId: String, in listId: String) -> [Tag] {
        let ids = Set((taskTags[taskId] ?? []).map(\.tagId))
        return (tags[listId] ?? []).filter { ids.contains($0.id) }
    }

    /// Every tag name once, across the lists, sorted by name (the first list's tag stands for the others).
    public var tagNames: [Tag] {
        var seen = Set<String>()
        return tags.values.flatMap { $0 }.sorted { ($0.name.lowercased(), $0.id) < ($1.name.lowercased(), $1.id) }
            .filter { !$0.name.isEmpty && seen.insert($0.name.lowercased()).inserted }
    }

    /// A tag of this name in any list, its letter case ignored.
    public func anyTag(named name: String) -> Tag? {
        tags.values.lazy.flatMap { $0 }.first { $0.name.lowercased() == name.lowercased() }
    }

    /// Shared lists have more than one member; only those offer assignment.
    public func isShared(_ listId: String) -> Bool { (members[listId]?.count ?? 0) > 1 }

    public func owner(of listId: String) -> String? { members[listId]?.first { $0.isOwner }?.userId }
}

/// Matching for the searches: every word of the query somewhere in the text, ignoring case and accents.
public enum SearchText {
    public static func fold(_ s: String) -> String { s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil) }
    /// The query's words, folded.
    public static func words(_ query: String) -> [String] { query.split(whereSeparator: \.isWhitespace).map { fold(String($0)) } }
    public static func matches(_ words: [String], _ text: String) -> Bool {
        let hay = fold(text)
        return words.allSatisfy { hay.contains($0) }
    }
}

extension Library {
    /// Lists whose name contains every word of `query` (Search Everywhere).
    public func searchLists(_ query: String) -> [TaskList] {
        let needles = SearchText.words(query)
        guard !needles.isEmpty else { return [] }
        return lists.filter { SearchText.matches(needles, $0.name) }
    }

    /// Live tasks (subtasks too) whose title or notes contain every word of `query`, ignoring case and diacritics.
    public func search(_ query: String) -> [TaskItem] {
        let needles = SearchText.words(query)
        guard !needles.isEmpty else { return [] }
        return allTasks.filter { SearchText.matches(needles, $0.title + "\n" + $0.notes) }.sorted { ($0.isDone ? 1 : 0, $0.title.lowercased(), $0.id) < ($1.isDone ? 1 : 0, $1.title.lowercased(), $1.id) }
    }
}

extension Edits {
    public static func newTag(id: String, listId: String, name: String) -> Edit {
        Edit(entity: Entities.tag, id: id, listId: listId, fields: ["name": .string(name)])
    }

    public static func addTag(_ tagId: String, to task: TaskItem, id: String = Uuid7.generate()) -> Edit {
        Edit(entity: Entities.taskTag, id: id, listId: task.listId, fields: ["task_id": .string(task.id), "tag_id": .string(tagId)])
    }

    public static func removeTag(_ link: TaskTagLink, listId: String) -> Edit {
        Edit(entity: Entities.taskTag, id: link.id, listId: listId, delete: true)
    }

    /// Assignee must be a member of the list (D-023); nil unassigns.
    public static func assign(_ task: TaskItem, to userId: String?) -> Edit {
        set(task, ["assignee_id": userId.map(JSONValue.string) ?? .null])
    }

    /// The record of a file; the bytes follow with `PUT /attachments/{id}` once the record reached the server.
    public static func newAttachment(id: String, task: TaskItem, filename: String, mime: String, size: Int, sha256: String) -> Edit {
        Edit(entity: Entities.attachment, id: id, listId: task.listId, fields: [
            "task_id": .string(task.id), "filename": .string(filename), "mime": .string(mime),
            "size_bytes": .number(Double(size)), "sha256": .string(sha256),
        ])
    }

    public static func deleteAttachment(_ a: Attachment) -> Edit {
        Edit(entity: Entities.attachment, id: a.id, listId: a.listId, delete: true)
    }

    public static func restore(_ item: TrashItem) -> [Edit] {
        [Edit(entity: item.kind == .list ? Entities.list : Entities.task, id: item.id, listId: item.listId, restore: true)]
    }

    /// A line typed with smart entry: the task with what was recognised, plus its tags (existing ones of the list
    /// reused by name, missing ones created). `newId` is injectable for tests.
    public static func smartTask(_ p: SmartParsed, listId: String, position: String, existingTags: [Tag],
                                 newId: () -> String = { Uuid7.generate() }) -> (taskId: String, edits: [Edit]) {
        var fields: [String: JSONValue] = [:]
        if let d = p.remindDate { fields["remind_date"] = .string(d.description) }
        if let t = p.remindTime { fields["remind_time"] = .string(t) }
        if let pr = p.priority { fields["priority"] = .number(Double(pr)) }
        if let r = p.repeatRule { fields["repeat_rule"] = r.json }
        let taskId = newId()
        var edits = [newTask(id: taskId, listId: listId, title: p.title, position: position, fields: fields)]
        let task = TaskItem(id: taskId, listId: listId, title: p.title, notes: "", urgent: false, flagged: false, priority: 0,
                            position: position, recurring: false)
        for name in p.tags {
            let tagId: String
            if let t = existingTags.first(where: { $0.listId == listId && $0.name.lowercased() == name.lowercased() }) { tagId = t.id } else {
                tagId = newId()
                edits.append(newTag(id: tagId, listId: listId, name: name))
            }
            edits.append(addTag(tagId, to: task, id: newId()))
        }
        return (taskId, edits)
    }
}
