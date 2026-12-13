import RemioCore
import SwiftUI

/// The middle column: a smart list or a list, with a line to add a task at the end (artifact IpadDnes, IphoneDnes).
struct TaskListView: View {
    @Environment(AppModel.self) private var model
    let destination: Destination
    @Binding var selection: String?
    /// Bumped by New Task (⌘N) to put the cursor in the new task line.
    var addRequest = 0
    @State private var showDone = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var newTitle = ""
    @FocusState private var adding: Bool
    @State private var sharing: TaskList?

    private var lib: Library { model.library }

    private var list: TaskList? {
        if case .list(let id) = destination { lib.list(id) } else { nil }
    }

    private var smart: Smart? {
        if case .smart(let s) = destination { s } else { nil }
    }

    private var tagName: String? {
        if case .tag(let n) = destination { n } else { nil }
    }

    private var tint: Color {
        if let tagName { return Color(hex: model.extras.anyTag(named: tagName)?.color) }
        return list.map { Color(hex: $0.color) } ?? smart?.color ?? .accentColor
    }

    private var title: String {
        if let tagName { return "#\(model.extras.anyTag(named: tagName)?.name ?? tagName)" }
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
        if let tagName {
            let tasks = lib.tasks(in: .all).filter { t in
                model.extras.tags(of: t.id, in: t.listId).contains { $0.name.lowercased() == tagName }
            }
            return [Group(id: "tag", header: nil, tasks: tasks)]
        }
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
            #if os(macOS)
            // The Mac has no large navigation title: the list's own coloured heading and count (MacUkoly).
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(verbatim: title).font(.system(size: 26, weight: .heavy))
                    Spacer()
                    Text(groups.reduce(0) { $0 + $1.tasks.count }, format: .number)
                        .font(.system(size: 26, weight: .heavy)).monospacedDigit()
                }
                .foregroundStyle(tint)
                if let subtitle = macSubtitle(done: done.count) {
                    Text(verbatim: subtitle).font(.caption).foregroundStyle(.secondary)
                }
            }
            .padding(.top, 6).padding(.bottom, 4)
            .listRowSeparator(.hidden)
            .selectionDisabled()
            .accessibilityAddTraits(.isHeader)
            #endif
            ForEach(groups) { g in
                Section {
                    // Only a list has its own order; smart lists sort by date (drag to reorder, D-071).
                    ForEach(g.tasks) { row($0) }
                        .onMove(perform: list == nil ? nil : { from, to in
                            if let i = from.first { model.move(g.tasks, from: i, to: to) }
                        })
                } header: {
                    if let h = g.header {
                        Text(h).foregroundStyle(g.id == "late" ? Color.red : .secondary)
                    }
                }
            }
            if let target {
                Section {
                    HStack(spacing: platformMac ? 10 : 12) {
                        #if os(macOS)
                        // a dashed circle, a hint of the smart syntax and ⌘N (MacUkoly)
                        Circle().strokeBorder(Color.secondary.opacity(0.6), style: StrokeStyle(lineWidth: 1.5, dash: [3, 2]))
                            .frame(width: 18, height: 18).accessibilityHidden(true)
                        #else
                        Image(systemName: "plus.circle.fill").font(.title3).foregroundStyle(tint).accessibilityHidden(true)
                        #endif
                        VStack(alignment: .leading, spacing: 4) {
                            TextField(platformMac ? LocalizedStringKey("New task, try “Top up phone tomorrow at 12 every year #home”") : "New task", text: $newTitle)
                                .focused($adding)
                                .submitLabel(.done)
                                .onSubmit {
                                    model.addSmartTask(newTitle, to: target.listId, defaults: target.fields)
                                    newTitle = ""
                                    adding = true // keep typing the next one
                                }
                            SmartPreview(line: newTitle, today: lib.today)
                        }
                        #if os(macOS)
                        Text(verbatim: "⌘N").font(.caption).foregroundStyle(.tertiary)
                        #endif
                    }
                }
            }
            if list != nil && !done.isEmpty {
                Section {
                    if showDone { ForEach(done) { row($0) } }
                } header: {
                    Button { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { showDone.toggle() } } label: {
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
        .groupedList()
        .navigationTitle(title)
        .titleMode(.large)
        .tint(tint)
        .overlay {
            if groups.isEmpty && done.isEmpty && !adding && newTitle.isEmpty { emptyState }
        }
        .refreshable { model.syncNow() }
        .toolbar {
            // The condition stays inside the item: a conditional item hid the large title on iPhone.
            ToolbarItem(placement: .trailingBar) {
                if let list {
                    Button { sharing = list } label: {
                        Label("Share", systemImage: model.extras.isShared(list.id) ? "person.2.fill" : "person.badge.plus")
                    }
                }
            }
        }
        .sheet(item: $sharing) { ShareListView(list: $0) }
        .task(id: list?.id) { if let list, model.extras.isShared(list.id) { await model.loadMembers(list.id) } }
        .onChange(of: addRequest) { if target != nil { adding = true } }
    }

    #if os(macOS)
    /// Under the Mac heading (MacUkoly): today's completed tasks and the date in Today, the completed ones in a list.
    private func macSubtitle(done: Int) -> String? {
        if smart == .today {
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let plain = ISO8601DateFormatter()
            let n = lib.tasks(in: .done).filter { t in
                guard let c = t.completedAt, let d = iso.date(from: c) ?? plain.date(from: c) else { return false }
                return Calendar.current.isDateInToday(d)
            }.count
            let date = Date.now.formatted(.dateTime.weekday(.wide).day().month(.wide))
            return n > 0 ? String(localized: "\(n) completed") + " · " + date : date
        }
        if list != nil && done > 0 { return String(localized: "\(done) completed") }
        return nil
    }
    #endif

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
        TaskRow(task: task, list: smart == nil ? nil : lib.list(task.listId), subtasks: lib.subtaskCount[task.id], today: lib.today,
                tags: model.extras.tags(of: task.id, in: task.listId), attachments: model.extras.attachments[task.id]?.count ?? 0)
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
                if list != nil && (model.canNudge(task, by: -1) || model.canNudge(task, by: 1)) {
                    Divider()
                    Button("Move Up", systemImage: "arrow.up") { model.nudge(task, by: -1) }
                        .disabled(!model.canNudge(task, by: -1))
                    Button("Move Down", systemImage: "arrow.down") { model.nudge(task, by: 1) }
                        .disabled(!model.canNudge(task, by: 1))
                }
                Divider()
                Button("Delete", systemImage: "trash", role: .destructive) { delete(task) }
            }
            // VoiceOver: the same as the swipes, plus moving without dragging.
            .accessibilityActions {
                Button(task.isDone ? "Mark as Not Completed" : "Mark as Completed") { model.toggleDone(task) }
                if list != nil && model.canNudge(task, by: -1) { Button("Move Up") { model.nudge(task, by: -1) } }
                if list != nil && model.canNudge(task, by: 1) { Button("Move Down") { model.nudge(task, by: 1) } }
                Button("Delete") { delete(task) }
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
    var tags: [Tag] = []
    var attachments = 0

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Button { model.toggleDone(task) } label: {
                Image(systemName: task.isDone ? "checkmark.circle.fill" : "circle")
                    .font(platformMac ? .title3 : .title2)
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
        if task.remindDate != nil || task.recurring || task.urgent || (subtasks?.total ?? 0) > 0 || list != nil
            || !tags.isEmpty || attachments > 0 || task.assigneeId != nil {
            HStack(spacing: 6) {
                if let d = task.remindDate {
                    Text(verbatim: [DateText.day(d, today: today), task.remindTime.map(DateText.time)].compactMap { $0 }.joined(separator: " "))
                        .foregroundStyle(task.isOverdue(today: today) ? Color.red : .secondary)
                }
                if task.recurring { Image(systemName: "repeat").accessibilityLabel(Text("Repeats")) }
                if task.urgent { Image(systemName: "bell.badge.fill").foregroundStyle(Smart.urgent.color).accessibilityLabel(Text("Urgent")) }
                if let s = subtasks, s.total > 0 {
                    HStack(spacing: 2) { Image(systemName: "checklist"); Text(verbatim: "\(s.total - s.open)/\(s.total)") }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(Text("\(s.total - s.open) of \(s.total) subtasks completed"))
                }
                if attachments > 0 { Image(systemName: "paperclip").accessibilityLabel(Text("\(attachments) attachments")) }
                ForEach(tags) { Text(verbatim: "#\($0.name)").foregroundStyle(.tint) }
                if let a = task.assigneeId, let n = model.name(of: a) {
                    HStack(spacing: 2) { Image(systemName: "person.fill"); Text(verbatim: n) }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(Text("Assigned to \(n)"))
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


/// What smart entry will take out of the line being typed (D-043), shown under the field before Return.
struct SmartPreview: View {
    let line: String
    let today: String

    var body: some View {
        let p = SmartEntry.parse(line, today: Day(today) ?? Day.today())
        if !line.isEmpty && !p.isEmpty {
            HStack(spacing: 8) {
                if let d = p.remindDate {
                    Label { Text(verbatim: [DateText.day(d.description, today: today), p.remindTime.map(DateText.time)].compactMap { $0 }.joined(separator: " ")) }
                        icon: { Image(systemName: "calendar") }
                }
                if let r = p.repeatRule { Label { Text(verbatim: DateText.rule(r)) } icon: { Image(systemName: "repeat") } }
                if let pr = p.priority { Text(verbatim: String(repeating: "!", count: pr)).fontWeight(.bold) }
                ForEach(p.tags, id: \.self) { Text(verbatim: "#\($0)") }
            }
            .font(.caption)
            .foregroundStyle(.tint)
            .lineLimit(1)
            .accessibilityElement(children: .combine)
        }
    }
}
