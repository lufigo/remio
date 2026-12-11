import RemioCore
import SwiftUI

/// Signed in: sidebar, tasks and detail (artifact IpadDnes). On iPhone the split view collapses into a stack
/// (IphoneSeznamy → IphoneDnes → IphoneDetail).
struct MainView: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @State private var destination: Destination? = .smart(.today)
    @State private var selectedTask: String?
    @State private var columns = NavigationSplitViewVisibility.all
    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        NavigationSplitView(columnVisibility: $columns) {
            SidebarView(me: me, destination: $destination)
                .navigationSplitViewColumnWidth(min: 260, ideal: 300, max: 360)
        } content: {
            if let destination {
                TaskListView(destination: destination, selection: $selectedTask)
                    .navigationSplitViewColumnWidth(min: 320, ideal: 420)
            } else {
                ContentUnavailableView("Choose a list", systemImage: "list.bullet")
            }
        } detail: {
            if let id = selectedTask, let task = model.library.tasks.first(where: { $0.id == id }) {
                TaskDetailView(task: task)
            } else {
                ContentUnavailableView("No task selected", systemImage: "checklist",
                                       description: Text("Pick a task to see its details."))
            }
        }
        .onChange(of: destination) { selectedTask = nil }
        // iPhone starts on the home screen with tiles and lists (IphoneSeznamy), iPad opens Today next to the sidebar.
        .onAppear { if sizeClass == .compact { destination = nil } }
        .overlay(alignment: .bottom) { UndoBar() }
    }
}

/// "Task deleted · Undo", for a few seconds after a deletion (D-042).
struct UndoBar: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if let offer = model.undo {
                HStack(spacing: 16) {
                    Text(verbatim: offer.message)
                    Button("Undo") { model.undoLast() }.fontWeight(.semibold)
                }
                .padding(.horizontal, 18).padding(.vertical, 12)
                .background(.regularMaterial, in: .capsule)
                .shadow(color: .black.opacity(0.15), radius: 12, y: 4)
                .padding(.bottom, 24)
                .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                .onAppear { AccessibilityNotification.Announcement(offer.message).post() }
            }
        }
        .animation(.easeOut(duration: 0.2), value: model.undo)
    }
}

struct SidebarView: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @Binding var destination: Destination?
    @State private var account = false
    @State private var newList = false
    @State private var editing: TaskList?

    var body: some View {
        List(selection: $destination) {
            Section {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    ForEach(Smart.allCases) { smart in
                        SmartTile(smart: smart, count: smart == .done ? nil : model.library.count(smart),
                                  selected: destination == .smart(smart)) { destination = .smart(smart) }
                    }
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            Section("My Lists") {
                ForEach(model.library.lists) { list in
                    NavigationLink(value: Destination.list(list.id)) {
                        ListRow(list: list, count: model.library.count(list: list.id))
                    }
                    .contextMenu {
                        Button("Edit", systemImage: "pencil") { editing = list }
                        Button("Mark All as Completed", systemImage: "checkmark.circle") { model.completeAll(in: list.id) }
                            .disabled(model.library.count(list: list.id) == 0)
                        Divider()
                        Button("Delete List", systemImage: "trash", role: .destructive) {
                            if destination == .list(list.id) { destination = .smart(.today) }
                            model.delete(list)
                        }
                    }
                }
                if model.library.lists.isEmpty {
                    Text("No lists yet").foregroundStyle(.secondary)
                }
            }
        }
        .navigationTitle("remio")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { account = true } label: {
                    Label("Account", systemImage: "person.crop.circle")
                }
            }
            ToolbarItem(placement: .bottomBar) {
                Button { newList = true } label: { Label("Add List", systemImage: "plus.circle.fill").labelStyle(.titleAndIcon) }
            }
            ToolbarItem(placement: .status) {
                SyncStatusLabel(state: model.syncState, pending: model.summary.pending).font(.caption)
            }
        }
        .refreshable { model.syncNow() }
        .sheet(isPresented: $account) { AccountView(me: me) }
        .sheet(isPresented: $newList) {
            ListEditor(list: nil) { name, color in
                if let id = model.createList(name: name, color: color) { destination = .list(id) }
            }
        }
        .sheet(item: $editing) { list in
            ListEditor(list: list) { name, color in model.updateList(list, name: name, color: color) }
        }
    }
}

struct SmartTile: View {
    let smart: Smart
    let count: Int?
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: smart.symbol)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(selected ? smart.color : .white)
                        .frame(width: 30, height: 30)
                        .background(selected ? Color.white : smart.color, in: .circle)
                    Spacer()
                    if let count {
                        Text(count, format: .number).font(.title2.weight(.bold)).monospacedDigit()
                    }
                }
                Text(smart.title).font(.subheadline.weight(.semibold))
                    .foregroundStyle(selected ? Color.white : .secondary)
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .foregroundStyle(selected ? Color.white : .primary)
            .background(selected ? smart.color : Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(smart.title))
        .accessibilityValue(count.map { Text("\($0) tasks") } ?? Text(""))
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    }
}

struct ListRow: View {
    let list: TaskList
    let count: Int

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "list.bullet")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 28, height: 28)
                .background(Color(hex: list.color), in: .circle)
                .accessibilityHidden(true)
            Text(verbatim: list.name).lineLimit(1)
            Spacer()
            Text(count, format: .number).foregroundStyle(.secondary).monospacedDigit()
        }
    }
}

/// New list or edit: name and colour (artifact NovySeznam). Tabler icons come with step 6.
struct ListEditor: View {
    @Environment(\.dismiss) private var dismiss
    let list: TaskList?
    let save: (String, String) -> Void
    @State private var name = ""
    @State private var color = listColors[0]
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(spacing: 16) {
                        Image(systemName: "list.bullet")
                            .font(.system(size: 34, weight: .bold)).foregroundStyle(.white)
                            .frame(width: 80, height: 80).background(Color(hex: color), in: .circle)
                            .accessibilityHidden(true)
                        TextField("List name", text: $name)
                            .font(.title3.weight(.semibold)).multilineTextAlignment(.center)
                            .padding(10).background(Color(.tertiarySystemFill), in: .rect(cornerRadius: 10))
                            .focused($focused).submitLabel(.done).onSubmit(done)
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 8)
                }
                Section("Colour") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 14) {
                        ForEach(listColors, id: \.self) { c in
                            Button { color = c } label: {
                                Circle().fill(Color(hex: c)).frame(width: 40, height: 40)
                                    .overlay { if c == color { Circle().strokeBorder(.background, lineWidth: 3).padding(3) } }
                                    .overlay { if c == color { Circle().strokeBorder(Color(hex: c), lineWidth: 2) } }
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(Text(verbatim: c))
                            .accessibilityAddTraits(c == color ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, 6)
                }
            }
            .navigationTitle(list == nil ? "New List" : "Edit List")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", action: done).disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .onAppear {
                if let list { name = list.name; color = list.color ?? listColors[0] }
                focused = true
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func done() {
        guard !name.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        save(name, color)
        dismiss()
    }
}
