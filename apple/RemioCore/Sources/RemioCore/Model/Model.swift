import Foundation

/// A list as the screens use it (entity `list`).
public struct TaskList: Identifiable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var color: String?
    public var icon: String?
    public var position: String
}

/// A task as the screens use it (entity `task`). Named `TaskItem` so it does not shadow Swift's `Task`.
public struct TaskItem: Identifiable, Hashable, Sendable {
    public var id: String
    public var listId: String
    public var title: String
    public var notes: String
    public var remindDate: String?
    public var remindTime: String?
    public var urgent: Bool
    public var flagged: Bool
    public var priority: Int
    public var completedAt: String?
    public var position: String
    public var parentId: String?
    public var recurring: Bool
    public var rule: RepeatRule?
    public var assigneeId: String?
    public var createdBy: String?
    public var earlyOffsetMin: Int?

    public var isDone: Bool { completedAt != nil }
}

/// Smart lists are computed on the client from local data (DATA-MODEL.md), the same five as web and Android.
public enum Smart: String, CaseIterable, Identifiable, Sendable {
    case today, scheduled, all, urgent, done
    public var id: String { rawValue }
}

/// List colours offered when creating a list, the same as on the web (`web/src/lib/model.ts`).
public let listColors = ["#0a84ff", "#34c759", "#ff9f0a", "#ff375f", "#af52de", "#5e5ce6", "#64d2ff", "#8e8e93"]

extension Rec {
    func value(_ name: String) -> JSONValue? {
        guard let v = fields[name]?.v, v != .null else { return nil }
        return v
    }

    public var asList: TaskList {
        TaskList(id: id, name: value("name")?.string ?? "", color: value("color")?.string, icon: value("icon")?.string,
                 position: value("position")?.string ?? "")
    }

    public var asTask: TaskItem {
        TaskItem(id: id, listId: listId, title: value("title")?.string ?? "", notes: value("notes")?.string ?? "",
                 remindDate: value("remind_date")?.string, remindTime: value("remind_time")?.string,
                 urgent: value("urgent")?.bool == true, flagged: value("flagged")?.bool == true,
                 priority: value("priority")?.int ?? 0, completedAt: value("completed_at")?.string,
                 position: value("position")?.string ?? "", parentId: value("parent_id")?.string,
                 recurring: value("repeat_rule") != nil, rule: RepeatRule.parse(value("repeat_rule")),
                 assigneeId: value("assignee_id")?.string, createdBy: value("created_by")?.string,
                 earlyOffsetMin: value("early_offset_min")?.int)
    }
}

extension TaskItem {
    /// Subtasks are shown under their parent, not in smart lists.
    public func isIn(_ smart: Smart, today: String) -> Bool {
        if smart == .done { return isDone }
        if isDone { return false }
        switch smart {
        case .today: return remindDate.map { $0 <= today } ?? false
        case .scheduled: return remindDate != nil
        case .urgent: return urgent
        default: return true
        }
    }

    public func isOverdue(today: String) -> Bool { !isDone && (remindDate.map { $0 < today } ?? false) }
}

/// Everything the task screens show, built from the local records in one pass.
public struct Library: Sendable, Equatable {
    public var lists: [TaskList] = []
    /// Live top-level tasks of live lists (subtasks are counted on their parent).
    public var tasks: [TaskItem] = []
    public var subtaskCount: [String: (open: Int, total: Int)] = [:]
    /// Live subtasks by parent id, deleted and restored together with the parent.
    public var subtasks: [String: [TaskItem]] = [:]
    public var today: String

    public init(today: String) { self.today = today }

    public static func == (a: Library, b: Library) -> Bool {
        a.lists == b.lists && a.tasks == b.tasks && a.today == b.today
            && a.subtasks == b.subtasks && a.subtaskCount.mapValues { [$0.open, $0.total] } == b.subtaskCount.mapValues { [$0.open, $0.total] }
    }

    public init(records: [Rec], today: String) {
        self.today = today
        lists = records.filter { $0.entity == Entities.list && !$0.isDeleted }.map(\.asList)
            .sorted { ($0.position, $0.id) < ($1.position, $1.id) }
        let live = Set(lists.map(\.id))
        let all = records.filter { $0.entity == Entities.task && !$0.isDeleted && live.contains($0.listId) }.map(\.asTask)
        for t in all where t.parentId != nil {
            var c = subtaskCount[t.parentId!] ?? (0, 0)
            c.total += 1
            if !t.isDone { c.open += 1 }
            subtaskCount[t.parentId!] = c
            subtasks[t.parentId!, default: []].append(t)
        }
        tasks = all.filter { $0.parentId == nil }.sorted { ($0.position, $0.id) < ($1.position, $1.id) }
    }

    public func list(_ id: String) -> TaskList? { lists.first { $0.id == id } }

    /// Every live task including subtasks, for reminders.
    public var allTasks: [TaskItem] { tasks + subtasks.values.flatMap { $0 } }

    public func task(_ id: String) -> TaskItem? { allTasks.first { $0.id == id } }

    /// Tasks of a smart list, in the order the web shows them: by date and time, done ones newest first.
    public func tasks(in smart: Smart) -> [TaskItem] {
        let t = tasks.filter { $0.isIn(smart, today: today) }
        if smart == .done { return t.sorted { ($0.completedAt ?? "") > ($1.completedAt ?? "") } }
        if smart == .all || smart == .urgent { return t }
        return t.sorted { ($0.remindDate ?? "", $0.remindTime ?? "99:99", $0.position) < ($1.remindDate ?? "", $1.remindTime ?? "99:99", $1.position) }
    }

    public func open(in listId: String) -> [TaskItem] { tasks.filter { $0.listId == listId && !$0.isDone } }
    public func done(in listId: String) -> [TaskItem] {
        tasks.filter { $0.listId == listId && $0.isDone }.sorted { ($0.completedAt ?? "") > ($1.completedAt ?? "") }
    }

    public func count(_ smart: Smart) -> Int { tasks.lazy.filter { $0.isIn(smart, today: self.today) }.count }
    public func count(list: String) -> Int { tasks.lazy.filter { $0.listId == list && !$0.isDone }.count }

    /// Position after the last task (or list) so a new one lands at the end without renumbering (D-028 fractional index).
    public func nextTaskPosition(in listId: String) -> String {
        let last = tasks.filter { $0.listId == listId }.map(\.position).max()
        return (try? FractionalIndex.between(last, nil)) ?? "a0"
    }

    public var nextListPosition: String { (try? FractionalIndex.between(lists.map(\.position).max(), nil)) ?? "a0" }
}

// MARK: edits

public enum Edits {
    public static func newTask(id: String, listId: String, title: String, position: String, fields extra: [String: JSONValue] = [:]) -> Edit {
        Edit(entity: Entities.task, id: id, listId: listId,
             fields: ["title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)), "position": .string(position)].merging(extra) { $1 })
    }

    public static func newList(id: String, name: String, color: String, position: String) -> Edit {
        Edit(entity: Entities.list, id: id, listId: id,
             fields: ["name": .string(name.trimmingCharacters(in: .whitespacesAndNewlines)), "color": .string(color), "position": .string(position)])
    }

    public static func set(_ t: TaskItem, _ fields: [String: JSONValue]) -> Edit {
        Edit(entity: Entities.task, id: t.id, listId: t.listId, fields: fields)
    }

    /// Clearing the date clears the time too, a time needs a date.
    public static func setDate(_ t: TaskItem, _ date: String?) -> Edit {
        set(t, date == nil ? ["remind_date": .null, "remind_time": .null] : ["remind_date": .string(date!)])
    }

    /// Completing or reopening. A recurring task gets a completion record for the occurrence plus the move to the next date
    /// in one batch (SYNC.md); the last occurrence completes the task for real. Same as `toggleDoneEdits` on Android.
    public static func toggleDone(_ t: TaskItem, userId: String, today: String, now: Date = Date(), newId: () -> String = { Uuid7.generate() }) -> [Edit] {
        if t.isDone { return [set(t, ["completed_at": .null, "completed_by": .null])] }
        let done: [String: JSONValue] = ["completed_at": .string(ISO8601DateFormatter().string(from: now)), "completed_by": .string(userId)]
        guard t.recurring, let rule = t.rule else { return [set(t, done)] }
        let next = advance(rule, due: t.remindDate, today: today)
        let completion = Edit(entity: Entities.completion, id: newId(), listId: t.listId,
                              fields: ["task_id": .string(t.id), "occurrence_date": .string(t.remindDate ?? today)].merging(done) { $1 })
        let move = next.map { set(t, ["remind_date": .string($0.date), "repeat_rule": $0.rule.json]) } ?? set(t, done)
        return [completion, move]
    }

    /// Deleting goes to the trash (D-042) with the subtasks; restoring the same records is the Undo.
    public static func delete(_ tasks: [TaskItem]) -> [Edit] {
        tasks.map { Edit(entity: Entities.task, id: $0.id, listId: $0.listId, delete: true) }
    }

    public static func restore(_ tasks: [TaskItem]) -> [Edit] {
        tasks.map { Edit(entity: Entities.task, id: $0.id, listId: $0.listId, restore: true) }
    }
}

// MARK: reordering

/// Drag & drop and Move Up/Down (D-071): a new fractional position for one item, its neighbours stay as they are (like `store.move` on the web).
public enum Reorder {
    /// The item at `from` dropped at `to` in SwiftUI `onMove` terms (the index before which it lands, counted before removal).
    /// Nil when nothing moves or the neighbours have no room between them.
    public static func position(from: Int, to: Int, in positions: [String]) -> String? {
        guard positions.indices.contains(from), (0...positions.count).contains(to), to != from, to != from + 1 else { return nil }
        var rest = positions
        rest.remove(at: from)
        let at = to > from ? to - 1 : to
        return try? FractionalIndex.between(at > 0 ? rest[at - 1] : nil, at < rest.count ? rest[at] : nil)
    }

    /// One step up (-1) or down (+1), for the keyboard and VoiceOver.
    public static func nudge(_ index: Int, by step: Int, in positions: [String]) -> String? {
        position(from: index, to: step < 0 ? index - 1 : index + 2, in: positions)
    }
}

extension Edits {
    public static func move(_ t: TaskItem, to position: String) -> Edit { set(t, ["position": .string(position)]) }
}
