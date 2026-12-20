import RemioCore
import SwiftUI

/// In a task's detail (D-095): the events it is linked to, and making one from it. The task stays as it is.
struct TaskEventsSection: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    @State private var noCalendar = false

    var body: some View {
        let events = model.cal.linked("task", task.id).compactMap { l in
            model.cal.events.first { $0.id == l.id && !$0.isDeleted }.map { toEvent($0) }
        }
        Section("Calendar") {
            ForEach(events) { e in
                Button { open(e.id) } label: {
                    HStack {
                        Label(e.title.isEmpty ? String(localized: "New Event") : e.title, systemImage: "calendar")
                        Spacer()
                        Text(verbatim: model.cal.calMap[e.calendarId]?.name ?? "").foregroundStyle(.secondary)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens the event in the calendar")
            }
            Button {
                if let id = model.convertTaskToEvent(task) { open(id) } else { noCalendar = true }
            } label: { Label("Create Event", systemImage: "calendar.badge.plus") }
        }
        .alert("No Calendar to Write To", isPresented: $noCalendar) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Create a calendar first, or ask for edit access to a shared one.")
        }
    }

    private func open(_ id: String) {
        model.module = .calendar
        model.eventToOpen = EventTarget(id: id, rid: nil)
    }
}

/// In an event's detail (D-095): the tasks it is linked to, and making one from the occurrence into a chosen list.
struct EventTasksSection: View {
    @Environment(AppModel.self) private var model
    let occ: Occ

    var body: some View {
        let tasks = model.cal.linked("event", occ.master.id).compactMap { l in model.library.task(l.id) }
        let lists = model.library.lists
        if !tasks.isEmpty || !lists.isEmpty {
            Section("Tasks") {
                ForEach(tasks) { t in
                    Button { open(t.id) } label: {
                        HStack {
                            Label(t.title.isEmpty ? String(localized: "New Task") : t.title,
                                  systemImage: t.isDone ? "checkmark.circle.fill" : "circle")
                            Spacer()
                            Text(verbatim: model.library.list(t.listId)?.name ?? "").foregroundStyle(.secondary)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens the task")
                }
                if !lists.isEmpty {
                    Menu {
                        ForEach(lists) { l in
                            Button(l.name) { model.convertEventToTask(occ, listId: l.id) }
                        }
                    } label: { Label("Create Task", systemImage: "checklist") }
                }
            }
        }
    }

    private func open(_ id: String) {
        model.module = .tasks
        model.taskToOpen = id
    }
}
