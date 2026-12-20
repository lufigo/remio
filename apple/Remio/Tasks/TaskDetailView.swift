import RemioCore
import SwiftUI

/// Task detail (artifact IpadDnes right column, IphoneDetail). Every change is written at once; text fields when they
/// lose focus or on Return, so typing does not produce one change per key.
struct TaskDetailView: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    @State private var title = ""
    @State private var notes = ""
    @FocusState private var focus: Field?
    private enum Field { case title, notes }

    private var today: String { model.library.today }

    var body: some View {
        #if os(macOS)
        macForm
            .onAppear(perform: load)
            .onChange(of: task.id) { load() }
            .onChange(of: task.title) { if focus != .title { title = task.title } }
            .onChange(of: task.notes) { if focus != .notes { notes = task.notes } }
            .onChange(of: focus) { old, _ in if old != nil { saveText() } }
            .onDisappear(perform: saveText)
        #else
        iosForm
        #endif
    }

    #if os(macOS)
    /// The Mac inspector (MacUkoly): the title and notes above the groups, then Date and Time, Repeat and Alerts,
    /// Organisation, Subtasks and Attachments with a drop zone; completing and deleting live in the Task menu.
    private var macForm: some View {
        Form {
            Section {
                LabeledContent {
                    HStack {
                        if task.remindDate != nil {
                            DatePicker("Date", selection: dateValue, displayedComponents: .date).labelsHidden().datePickerStyle(.field)
                        }
                        Toggle("Date", isOn: dateOn).labelsHidden().toggleStyle(.switch).controlSize(.small)
                    }
                } label: { Label("Date", systemImage: "calendar") }
                LabeledContent {
                    HStack {
                        if task.remindTime != nil {
                            DatePicker("Time", selection: timeValue, displayedComponents: .hourAndMinute).labelsHidden().datePickerStyle(.field)
                        }
                        Toggle("Time", isOn: timeOn).labelsHidden().toggleStyle(.switch).controlSize(.small)
                            .disabled(task.remindDate == nil)
                    }
                } label: { Label("Time", systemImage: "clock") }
                Toggle(isOn: binding(\.urgent, "urgent")) { Label("Urgent", systemImage: "alarm") }
                    .toggleStyle(.switch).controlSize(.small)
            } header: {
                Text("Date and Time")
            } footer: {
                if task.urgent {
                    Text("On the Mac a notification sounds 5 times, 2 minutes apart. While remio is running, a window with sound appears as well.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Section("Repeat and Alerts") {
                RepeatRows(task: task)
                Picker(selection: early) {
                    Text("None").tag(0)
                    ForEach([5, 10, 15, 30, 60, 120, 1440], id: \.self) { Text(Self.earlyName($0)).tag($0) }
                } label: { Label("Early reminder", systemImage: "bell") }
                .disabled(task.remindDate == nil)
            }
            Section("Organisation") {
                LabeledContent {
                    HStack(spacing: 6) {
                        Circle().fill(Color(hex: model.library.list(task.listId)?.color)).frame(width: 10, height: 10)
                        Text(verbatim: model.library.list(task.listId)?.name ?? "")
                    }
                } label: { Label("List", systemImage: "list.bullet") }
                AssigneeRow(task: task)
                MacTagsRow(task: task)
                Toggle(isOn: binding(\.flagged, "flagged")) { Label("Flag", systemImage: "flag") }
                    .toggleStyle(.switch).controlSize(.small)
                Picker(selection: priority) {
                    Text("None").tag(0)
                    Text("Low").tag(1)
                    Text("Medium").tag(2)
                    Text("High").tag(3)
                } label: { Label("Priority", systemImage: "exclamationmark.circle") }
            }
            if task.parentId == nil { SubtasksSection(task: task) }
            AttachmentsSection(task: task)
            if task.parentId == nil { TaskEventsSection(task: task) }
        }
        .formStyle(.grouped)
        .labelStyle(MacFormLabelStyle())
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                TextField("Title", text: $title, axis: .vertical)
                    .font(.title3.weight(.bold))
                    .textFieldStyle(.plain)
                    .focused($focus, equals: .title)
                    .onSubmit(saveText)
                TextField("Notes", text: $notes, axis: .vertical)
                    .font(.callout)
                    .textFieldStyle(.plain)
                    .lineLimit(1...6)
                    .focused($focus, equals: .notes)
            }
            .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 2)
        }
        // the title at the top of the window, level with the list's buttons (MacUkoly): the toolbar has no strip
        .ignoresSafeArea(.container, edges: .top)
        .modifier(MacNoTopEdge())
        .onDrop(of: AttachmentDrop.types, isTargeted: nil) { AttachmentDrop.accept($0, model: model, task: task) }
    }

    private var early: Binding<Int> {
        Binding { task.earlyOffsetMin ?? 0 } set: { model.update(task, ["early_offset_min": $0 > 0 ? .number(Double($0)) : .null]) }
    }

    static func earlyName(_ minutes: Int) -> LocalizedStringResource {
        switch minutes {
        case 1440: "1 day before"
        case 120: "2 hours before"
        case 60: "1 hour before"
        default: "\(minutes) minutes before"
        }
    }
    #endif

    private var iosForm: some View {
        Form {
            Section {
                TextField("Title", text: $title, axis: .vertical)
                    .font(.title3.weight(.semibold))
                    .focused($focus, equals: .title)
                    .submitLabel(.done)
                    .onSubmit(saveText)
                TextField("Notes", text: $notes, axis: .vertical)
                    .lineLimit(2...8)
                    .focused($focus, equals: .notes)
            }
            Section {
                #if os(macOS)
                // The Mac inspector: the date and the time as fields beside their switches (MacUkoly), no calendar.
                LabeledContent {
                    HStack {
                        if task.remindDate != nil {
                            DatePicker("Date", selection: dateValue, displayedComponents: .date).labelsHidden().datePickerStyle(.field)
                        }
                        Toggle("Date", isOn: dateOn).labelsHidden().toggleStyle(.switch)
                    }
                } label: {
                    Label { Text("Date") } icon: { Image(systemName: "calendar").foregroundStyle(.red) }
                }
                if task.remindDate != nil {
                    LabeledContent {
                        HStack {
                            if task.remindTime != nil {
                                DatePicker("Time", selection: timeValue, displayedComponents: .hourAndMinute).labelsHidden().datePickerStyle(.field)
                            }
                            Toggle("Time", isOn: timeOn).labelsHidden().toggleStyle(.switch)
                        }
                    } label: {
                        Label { Text("Time") } icon: { Image(systemName: "clock").foregroundStyle(.blue) }
                    }
                }
                #else
                Toggle(isOn: dateOn) {
                    Label { VStack(alignment: .leading) {
                        Text("Date")
                        if let d = task.remindDate {
                            Text(verbatim: DateText.day(d, today: today)).font(.footnote).foregroundStyle(task.isOverdue(today: today) ? .red : .accentColor)
                        }
                    } } icon: { Image(systemName: "calendar").foregroundStyle(.red) }
                }
                if task.remindDate != nil {
                    DatePicker("Date", selection: dateValue, displayedComponents: .date)
                        .datePickerStyle(.graphical)
                        .labelsHidden()
                    Toggle(isOn: timeOn) {
                        Label { VStack(alignment: .leading) {
                            Text("Time")
                            if let t = task.remindTime { Text(verbatim: DateText.time(t)).font(.footnote).foregroundStyle(.tint) }
                        } } icon: { Image(systemName: "clock").foregroundStyle(.blue) }
                    }
                    if task.remindTime != nil {
                        DatePicker("Time", selection: timeValue, displayedComponents: .hourAndMinute)
                    }
                }
                #endif
                Toggle(isOn: binding(\.urgent, "urgent")) {
                    Label("Urgent", systemImage: "bell.badge.fill").foregroundStyle(.primary).tint(Smart.urgent.color)
                }
                RepeatRows(task: task)
            } header: {
                Text("Date and Time")
            } footer: {
                if task.urgent {
                    Text("An urgent reminder rings like an alarm until you confirm it.")
                }
            }
            if task.parentId == nil { SubtasksSection(task: task) }
            Section("Organisation") {
                LabeledContent {
                    Text(verbatim: model.library.list(task.listId)?.name ?? "")
                } label: {
                    Label("List", systemImage: "list.bullet")
                }
                AssigneeRow(task: task)
                Toggle(isOn: binding(\.flagged, "flagged")) {
                    Label("Flag", systemImage: "flag.fill").foregroundStyle(.primary)
                }
                Picker(selection: priority) {
                    Text("None").tag(0)
                    Text("Low").tag(1)
                    Text("Medium").tag(2)
                    Text("High").tag(3)
                } label: {
                    Label("Priority", systemImage: "exclamationmark")
                }
            }
            TagsSection(task: task)
            AttachmentsSection(task: task)
            if task.parentId == nil { TaskEventsSection(task: task) }
            Section {
                Button(task.isDone ? "Mark as Not Completed" : "Mark as Completed") { model.toggleDone(task) }
                Button("Delete Task", role: .destructive) { model.delete(task) }
            }
        }
        .navigationTitle("Details")
        .titleMode(.inline)
        .onDrop(of: AttachmentDrop.types, isTargeted: nil) { AttachmentDrop.accept($0, model: model, task: task) }
        .onAppear(perform: load)
        .onChange(of: task.id) { load() }
        .onChange(of: task.title) { if focus != .title { title = task.title } }
        .onChange(of: task.notes) { if focus != .notes { notes = task.notes } }
        .onChange(of: focus) { old, _ in if old != nil { saveText() } }
        .onDisappear(perform: saveText)
    }

    private func load() {
        title = task.title
        notes = task.notes
    }

    /// A blank title is not saved: the server requires one.
    private func saveText() {
        var f: [String: JSONValue] = [:]
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty && t != task.title { f["title"] = .string(t) }
        if notes != task.notes { f["notes"] = .string(notes) }
        if !f.isEmpty { model.update(task, f) }
    }

    private func binding(_ key: KeyPath<TaskItem, Bool>, _ field: String) -> Binding<Bool> {
        Binding { task[keyPath: key] } set: { model.update(task, [field: .bool($0)]) }
    }

    private var priority: Binding<Int> {
        Binding { min(task.priority, 3) } set: { model.update(task, ["priority": .number(Double($0))]) }
    }

    private var dateOn: Binding<Bool> {
        Binding { task.remindDate != nil } set: { model.commit([Edits.setDate(task, $0 ? today : nil)]) }
    }

    private var dateValue: Binding<Date> {
        Binding { Day(task.remindDate ?? today)?.date() ?? Date() } set: {
            model.commit([Edits.setDate(task, Day.today($0).description)])
        }
    }

    private var timeOn: Binding<Bool> {
        Binding { task.remindTime != nil } set: { model.update(task, ["remind_time": $0 ? .string("09:00") : .null]) }
    }

    private var timeValue: Binding<Date> {
        Binding { DateText.timeDate(task.remindTime ?? "09:00") ?? Date() } set: {
            model.update(task, ["remind_time": .string(DateText.hhmm($0))])
        }
    }
}
