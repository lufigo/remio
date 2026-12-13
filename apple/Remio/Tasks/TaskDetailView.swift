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
