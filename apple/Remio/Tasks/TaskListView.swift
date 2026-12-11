import RemioCore
import SwiftUI

/// The middle column: a smart list or a list, with a line to add a task at the end (artifact IpadDnes, IphoneDnes).
struct TaskListView: View {
    @Environment(AppModel.self) private var model
    let destination: Destination
    @Binding var selection: String?
    @State private var showDone = false
    @State private var newTitle = ""
    @FocusState private var adding: Bool

    private var lib: Library { model.library }

    private var list: TaskList? {
        if case .list(let id) = destination { lib.list(id) } else { nil }
    }

    private var smart: Smart? {
        if case .smart(let s) = destination { s } else { nil }
    }

    private var tint: Color { list.map { Color(hex: $0.color) } ?? smart?.color ?? .accentColor }

    private var title: String {
        if let list { return list.name }
        return smart.map { String(localized: $0.title) } ?? ""
    }

    /// Where a typed task goes: the open list, or for a smart list the first list, with what makes it show up there.
    private var target: (listId: String, fields: [String: JSONValue])? {
        if let list { return (list.id, [:]) }
        guard let first = lib.lists.first, let smart, smart != .done else { return nil }
        switch smart {
        case .today, .scheduled: return (first.id, ["remind_date": .string(lib.today)])
        case .urgent: return (first.id, ["urgent": .bool(true)])
        default: return (first.id, [:])
        }
    }

    private struct Group: Identifiable {
        let id: String
        let header: LocalizedStringResource?
        let tasks: [TaskItem]
    }

    private var groups: [Group] {
        if let list { return [Group(id: "open", header: nil, tasks: lib.open(in: list.id))] }
        guard let smart else { return [] }
        let tasks = lib.tasks(in: smart)
        if smart == .today { // Today groups Overdue and Today (DESIGN.md)
            let late = tasks.filter { $0.isOverdue(today: lib.today) }
            return [Group(id: "late", header: "Overdue", tasks: late),
                    Group(id: "today", header: late.isEmpty ? nil : "Today", tasks: tasks.filter { !$0.isOverdue(today: lib.today) })]
                .filter { !$0.tasks.isEmpty }
        }
        return [Group(id: smart.rawValue, header: nil, tasks: tasks)]
    }

    var body: some View {
        let groups = self.groups
        let done = list.map { lib.done(in: $0.id) } ?? []
        List(selection: $selection) {
            ForEach(groups) { g in
                Section {
                    ForEach(g.tasks) { row($0) }
                } header: {
                    if let h = g.header {
                        Text(h).foregroundStyle(g.id == "late" ? Color.red : .secondary)
                    }
                }
            }
            if let target {
                Section {
                    HStack(spacing: 12) {
                        Image(systemName: "plus.circle.fill").font(.title3).foregroundStyle(tint).accessibilityHidden(true)
                        TextField("New task", text: $newTitle)
                            .focused($adding)
                            .submitLabel(.done)
                            .onSubmit {
                                model.addTask(newTitle, to: target.listId, fields: target.fields)
                                newTitle = ""
                                adding = true // keep typing the next one
                            }
                    }
                }
            }
            if list != nil && !done.isEmpty {
                Section {
                    if showDone { ForEach(done) { row($0) } }
                } header: {
                    Button { withAnimation(.easeOut(duration: 0.2)) { showDone.toggle() } } label: {
                        HStack {
                            Text("Completed \(done.count)")
                            Spacer()
                            Image(systemName: "chevron.right").rotationEffect(.degrees(showDone ? 90 : 0))
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint(Text(showDone ? "Hides completed tasks" : "Shows completed tasks"))
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(title)
        .toolbarTitleDisplayMode(.large)
        .tint(tint)
        .overlay {
            if groups.isEmpty && done.isEmpty && !adding && newTitle.isEmpty { emptyState }
        }
        .refreshable { model.syncNow() }
    }

    @ViewBuilder private var emptyState: some View {
        if lib.lists.isEmpty {
            ContentUnavailableView("No lists yet", systemImage: "list.bullet",
                                   description: Text("Create a list in the sidebar, then add tasks to it."))
        } else if smart == .today {
            ContentUnavailableView("Nothing for today", systemImage: "sun.max",
                                   description: Text("Tasks with today's date or overdue appear here."))
        } else if smart == .done {
            ContentUnavailableView("No completed tasks", systemImage: "checkmark.circle")
        } else {
            ContentUnavailableView("No tasks", systemImage: "checklist", description: Text("Type a new task below."))
        }
    }

    private func row(_ task: TaskItem) -> some View {
        TaskRow(task: task, list: smart == nil ? nil : lib.list(task.listId), subtasks: lib.subtaskCount[task.id], today: lib.today)
            .tag(task.id)
            .swipeActions(edge: .trailing) {
                Button("Delete", systemImage: "trash", role: .destructive) { delete(task) }
            }
            .swipeActions(edge: .leading) {
                Button(task.isDone ? "Not Completed" : "Done", systemImage: task.isDone ? "circle" : "checkmark.circle") {
                    model.toggleDone(task)
                }
                .tint(.green)
            }
            .contextMenu {
                Button(task.isDone ? "Mark as Not Completed" : "Mark as Completed", systemImage: task.isDone ? "circle" : "checkmark.circle") {
                    model.toggleDone(task)
                }
                Button("Edit", systemImage: "info.circle") { selection = task.id }
                Divider()
                Button("Delete", systemImage: "trash", role: .destructive) { delete(task) }
            }
    }

    private func delete(_ task: TaskItem) {
        if selection == task.id { selection = nil }
        model.delete(task)
    }
}

struct TaskRow: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    /// Shown in smart lists, where tasks of several lists mix.
    let list: TaskList?
    let subtasks: (open: Int, total: Int)?
    let today: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Button { model.toggleDone(task) } label: {
                Image(systemName: task.isDone ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(task.isDone ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                    .contentTransition(.symbolEffect(.replace))
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(Text(task.isDone ? "Mark as Not Completed" : "Mark as Completed"))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if task.priority > 0 {
                        Text(verbatim: String(repeating: "!", count: min(task.priority, 3))).foregroundStyle(.tint).fontWeight(.bold)
                            .accessibilityLabel(Text("Priority \(task.priority)"))
                    }
                    Text(verbatim: task.title)
                        .strikethrough(task.isDone)
                        .foregroundStyle(task.isDone ? .secondary : .primary)
                }
                if !task.notes.isEmpty {
                    Text(verbatim: task.notes).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                }
                details
            }
            Spacer(minLength: 0)
            if task.flagged {
                Image(systemName: "flag.fill").foregroundStyle(.orange).accessibilityLabel(Text("Flagged"))
            }
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder private var details: some View {
        if task.remindDate != nil || task.recurring || task.urgent || (subtasks?.total ?? 0) > 0 || list != nil {
            HStack(spacing: 6) {
                if let d = task.remindDate {
                    Text(verbatim: [DateText.day(d, today: today), task.remindTime.map(DateText.time)].compactMap { $0 }.joined(separator: " "))
                        .foregroundStyle(task.isOverdue(today: today) ? Color.red : .secondary)
                }
                if task.recurring { Image(systemName: "repeat").accessibilityLabel(Text("Repeats")) }
                if task.urgent { Image(systemName: "bell.badge.fill").foregroundStyle(Smart.urgent.color).accessibilityLabel(Text("Urgent")) }
                if let s = subtasks, s.total > 0 {
                    Label { Text(verbatim: "\(s.total - s.open)/\(s.total)") } icon: { Image(systemName: "checklist") }
                        .accessibilityLabel(Text("\(s.total - s.open) of \(s.total) subtasks completed"))
                }
                if let list {
                    Text(verbatim: list.name).foregroundStyle(Color(hex: list.color))
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
    }
}
