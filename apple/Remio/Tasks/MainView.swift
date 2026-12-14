import RemioCore
import SwiftUI

/// Signed in: sidebar, tasks and detail (artifact IpadDnes). On iPhone the split view collapses into a stack
/// (IphoneSeznamy → IphoneDnes → IphoneDetail).
struct MainView: View {
    @Environment(AppModel.self) private var model
    let me: Me
    /// Where a new window starts (a list opened in a new window on the Mac); nil is Today.
    var initial: Destination?
    @State private var destination: Destination? = .smart(.today)
    @State private var selectedTask: String?
    /// A task to select once a new destination is shown (a change of destination clears the selection).
    @State private var pendingTask: String?
    @State private var columns = NavigationSplitViewVisibility.all
    @State private var query = ""
    @State private var searchHit: String?
    @State private var newList = false
    @State private var addRequest = 0
    /// Task › Share List… (the sidebar and the list have their own sheets).
    @State private var sharingList: TaskList?
    @FocusState private var searchFocused: Bool
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// The Mac's task inspector, kept per window.
    @SceneStorage("inspector") private var inspector = true
    /// The Mac window's place, so a reopened window shows the list it showed.
    @SceneStorage("place") private var savedPlace = ""

    private var searching: Bool { !query.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        split
        #if os(macOS)
        .modifier(MacSidebarButton(columns: $columns, hidden: .detailOnly))
        #endif
        .hidesOverlaySidebar(on: destination, columns: $columns)
        .onChange(of: destination) {
            savedPlace = destination?.key ?? ""
            selectedTask = pendingTask
            pendingTask = nil
        }
        // a task found from the notes module: its list, then the task
        .onChange(of: model.taskToOpen) { openRequested() }
        .onChange(of: model.placeToOpen) { openRequested() }
        .onChange(of: selectedTask) { if let id = selectedTask { model.opened(.task(id)) } }
        .onChange(of: destination) { if case .list(let id) = destination { model.opened(.list(id)) } }
        // A deleted task (here or by sync) clears the selection, so the collapsed iPhone stack pops back to the list.
        .onChange(of: model.library.tasks.map(\.id)) { _, ids in
            if let id = selectedTask, !ids.contains(id) { selectedTask = nil }
        }
        // iPhone starts on the home screen with tiles and lists (IphoneSeznamy), iPad opens Today next to the sidebar.
        .onAppear {
            if let initial { destination = initial } else if let d = Destination(key: savedPlace) { destination = d } else if sizeClass == .compact { destination = nil }
            openRequested()
        }
        .overlay(alignment: .bottom) { UndoBar() }
        .focusedSceneValue(\.remioActions, actions)
        .sheet(item: $sharingList) { ShareListView(list: $0) }
    }

    /// iPad and iPhone: sidebar, list and detail. The Mac: sidebar and list, the task in an inspector on the right
    /// (artifact MacUkoly), which ⌥⌘I hides and shows.
    @ViewBuilder private var split: some View {
        #if os(macOS)
        NavigationSplitView(columnVisibility: $columns) {
            sidebarColumn.macSidebarButton(columns: $columns, hidden: .detailOnly)
                // the width outermost, so the split view still sees it through the button's modifiers; the user's
                // last width is kept (also in Notes)
                .rememberedColumnWidth("tasks.sidebar", min: 240, ideal: 280, max: 360)
                .background(MacSplitWidths(widths: [ColumnWidth.saved("tasks.sidebar", 280, 240...360)]))
        } detail: {
            contentColumn
                // MacUkoly: no title in the toolbar (the list has its large one), New Task, the inspector and the
                // search field at its end, before the inspector
                .toolbar(removing: .title)
                // no toolbar strip: the list's bar and the inspector's title sit at the top of the window (MacUkoly)
                .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
                .modifier(MacNoTopEdge())
                .overlay(alignment: .topTrailing) {
                    MacTaskBar(canAdd: destination != nil && destination != .trash && !searching, inspector: $inspector,
                               query: $query, focused: $searchFocused) { addRequest += 1 }
                        .padding(.trailing, MacBar.side).padding(.top, MacBar.top)
                        .ignoresSafeArea(.container, edges: .top)
                }
                .inspector(isPresented: $inspector) {
                    detailColumn.rememberedInspectorWidth("tasks.inspector", min: 300, ideal: 340, max: 440)
                        .toolbar { macInspectorToolbar }
                }
        }
        #else
        NavigationSplitView(columnVisibility: $columns) {
            sidebarColumn
        } content: {
            contentColumn
        } detail: {
            detailColumn
        }
        #endif
    }

    private var sidebarColumn: some View {
        Group {
            // The collapsed iPhone stack shows only this column, so results replace the home screen there.
            if searching && sizeClass == .compact {
                // A selection in the first column does not push the detail, so the hit is pushed here.
                SearchResultsView(query: query, selection: $searchHit)
                    .navigationDestination(item: $searchHit) { id in
                        if let task = model.library.tasks.first(where: { $0.id == id }) { TaskDetailView(task: task) }
                    }
            } else {
                SidebarView(me: me, destination: $destination, newList: $newList)
            }
        }
        #if os(iOS)
        // the Mac has the field at the top of the list instead, so the sidebar starts with the switcher (MacUkoly)
        .searchable(text: $query, placement: .sidebar, prompt: Text("Search tasks"))
        .searchFocused($searchFocused)
        #endif
        .navigationSplitViewColumnWidth(min: 240, ideal: 280, max: 360)
    }

    @ViewBuilder private var contentColumn: some View {
        if searching {
            SearchResultsView(query: query, selection: $selectedTask)
                .navigationSplitViewColumnWidth(min: 320, ideal: 420)
        } else if destination == .trash {
            TrashView().navigationSplitViewColumnWidth(min: 320, ideal: 420)
        } else if let destination {
            TaskListView(destination: destination, selection: $selectedTask, addRequest: addRequest)
                .navigationSplitViewColumnWidth(min: 320, ideal: 420)
        } else {
            ContentUnavailableView("Choose a list", systemImage: "list.bullet")
        }
    }

    @ViewBuilder private var detailColumn: some View {
        if let id = selectedTask, let task = model.library.tasks.first(where: { $0.id == id }) {
            TaskDetailView(task: task)
        } else {
            ContentUnavailableView("No task selected", systemImage: "checklist",
                                   description: Text("Pick a task to see its details."))
        }
    }

    /// Shows the task the notes search asked for: its list, then the task (a subtask in its parent's detail).
    private func openRequested() {
        if let place = model.placeToOpen {
            model.placeToOpen = nil
            query = ""
            destination = place
            return
        }
        guard let id = model.taskToOpen else { return }
        model.taskToOpen = nil
        guard let hit = model.library.task(id) else { return }
        let task = hit.parentId.flatMap { model.library.task($0) } ?? hit
        query = ""
        let place = Destination.list(task.listId)
        if destination == place { selectedTask = task.id } else { pendingTask = task.id; destination = place }
    }

    /// The menu bar and keyboard shortcuts (RemioCommands).
    private var actions: RemioActions {
        let task = selectedTask.flatMap { model.library.task($0) }
        var a = RemioActions(
            newList: { newList = true },
            search: { searchFocused = true },
            sync: { model.syncNow() },
            show: { destination = .smart($0) })
        if destination != nil && destination != .trash && !searching { a.newTask = { addRequest += 1 } }
        a.place = destination
        if case .list(let id) = destination, let list = model.library.list(id) { a.shareList = { sharingList = list } }
        #if os(macOS)
        a.inspectorShown = inspector
        a.toggleInspector = { inspector.toggle() }
        #endif
        if let task {
            a.selectedIsDone = task.isDone
            a.toggleDone = { model.toggleDone(task) }
            a.delete = { selectedTask = nil; model.delete(task) }
            a.priority = min(task.priority, 3)
            a.setPriority = { model.update(task, ["priority": .number(Double($0))]) }
            a.flagged = task.flagged
            a.toggleFlag = { model.update(task, ["flagged": .bool(!task.flagged)]) }
            if case .list = destination {
                if model.canNudge(task, by: -1) { a.moveUp = { model.nudge(task, by: -1) } }
                if model.canNudge(task, by: 1) { a.moveDown = { model.nudge(task, by: 1) } }
            }
        }
        return a
    }
}

/// "Task deleted · Undo", for a few seconds after a deletion (D-042).
struct UndoBar: View {
    @Environment(AppModel.self) private var model
    @Environment(\.undoManager) private var undoManager
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if let offer = model.undo {
                #if os(macOS)
                // MacPoznamkySmazano: a dark panel, the bin, the message and "Undo ⌘Z"; ⌘Z is the window's Edit › Undo
                HStack(spacing: 14) {
                    Image(systemName: "trash")
                    Text(verbatim: offer.message)
                    Button { model.undoLast() } label: {
                        Text("Undo") + Text(verbatim: " ⌘Z")
                    }
                    .buttonStyle(.plain)
                    .fontWeight(.semibold).foregroundStyle(Color(hex: "#7cc0ff"))
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(Color.white.opacity(0.1), in: .rect(cornerRadius: 6))
                }
                .font(.body).foregroundStyle(.white)
                .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 8)
                .background(Color(red: 40 / 255, green: 40 / 255, blue: 44 / 255).opacity(0.92), in: .rect(cornerRadius: 12))
                .shadow(color: .black.opacity(0.25), radius: 15, y: 10)
                .padding(.bottom, 22)
                .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                .onAppear {
                    AccessibilityNotification.Announcement(offer.message).post()
                    undoManager?.registerUndo(withTarget: model) { m in if m.undo == offer { m.undoLast() } }
                    undoManager?.setActionName(offer.message)
                }
                #else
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
                #endif
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: model.undo)
    }
}

struct SidebarView: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @Binding var destination: Destination?
    @Binding var newList: Bool
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var account = false
    @State private var editing: TaskList?
    @State private var sharing: TaskList?
    #if os(macOS)
    @Environment(\.openWindow) private var openWindow
    #endif

    private var syncStatus: some View {
        SyncStatusLabel(state: model.syncState, pending: model.summary.pending).font(.caption)
    }

    var body: some View {
        List(selection: $destination) {
            #if os(macOS)
            Section {
                MacSmartTiles(destination: $destination)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                    .listRowBackground(Color.clear)
            }
            #else
            Section {
                // Large accessibility text gets one tile per row, two would cut the names.
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: typeSize.isAccessibilitySize ? 1 : 2), spacing: 10) {
                    ForEach(Smart.allCases) { smart in
                        SmartTile(smart: smart, count: smart == .done ? nil : model.library.count(smart),
                                  selected: destination == .smart(smart)) { destination = .smart(smart) }
                    }
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            #endif
            Section("My Lists") {
                ForEach(model.library.lists) { list in
                    NavigationLink(value: Destination.list(list.id)) {
                        ListRow(list: list, count: model.library.count(list: list.id), shared: model.extras.isShared(list.id))
                    }
                    .contextMenu {
                        Button("Edit", systemImage: "pencil") { editing = list }
                        Button("Share", systemImage: "person.2") { sharing = list }
                        #if os(macOS)
                        Button("Open in New Window", systemImage: "macwindow.badge.plus") {
                            openWindow(value: WindowPlace(destination: .list(list.id)))
                        }
                        #endif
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
            #if os(macOS)
            if !model.extras.tagNames.isEmpty {
                Section("Tags") {
                    MacTagChips(destination: $destination)
                        .listRowInsets(EdgeInsets(top: 2, leading: 4, bottom: 2, trailing: 4))
                        .listRowBackground(Color.clear)
                }
            }
            #endif
            Section {
                NavigationLink(value: Destination.trash) {
                    Label { Text("Recently Deleted") } icon: { Image(systemName: "trash").foregroundStyle(.secondary) }
                }
            }
        }
        .appSwitcher()
        #if os(macOS)
        // Account lives in Settings (⌘,) on the Mac; the sidebar ends with the sync state and the avatar (MacUkoly).
        .safeAreaInset(edge: .bottom) {
            HStack {
                syncStatus
                Spacer()
                // New List is in File (⇧⌘N), the footer only has the sync state and the account (MacUkoly)
                MacAccountAvatar()
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
        }
        #else
        .toolbar {
            ToolbarItem(placement: .trailingBar) {
                Button { account = true } label: {
                    Label("Account", systemImage: "person.crop.circle")
                }
            }
            ToolbarItem(placement: .bottom) {
                Button { newList = true } label: { Label("Add List", systemImage: "plus.circle.fill").labelStyle(.titleAndIcon) }
            }
            // Plain text in the bottom bar, not a Liquid Glass button (it is a status, not a control).
            if #available(iOS 26, macOS 26, *) {
                ToolbarItem(placement: .status) { syncStatus }.sharedBackgroundVisibility(.hidden)
            } else {
                ToolbarItem(placement: .status) { syncStatus }
            }
        }
        #endif
        .refreshable { model.syncNow() }
        .sheet(isPresented: $account) { AccountView(me: me) }
        .sheet(isPresented: $newList) {
            ListEditor(list: nil) { name, color in
                if let id = model.createList(name: name, color: color) { destination = .list(id) }
            }
        }
        .sheet(item: $sharing) { ShareListView(list: $0) }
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
    @ScaledMetric(relativeTo: .subheadline) private var icon: CGFloat = 30

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Image(systemName: smart.symbol)
                        .font(.system(size: icon / 2, weight: .semibold))
                        .foregroundStyle(selected ? smart.color : .white)
                        .frame(width: icon, height: icon)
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
            .background(selected ? smart.color : Color.tile, in: .rect(cornerRadius: 12))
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
    var shared = false
    #if os(macOS)
    @ScaledMetric(relativeTo: .body) private var icon: CGFloat = 20
    #else
    @ScaledMetric(relativeTo: .body) private var icon: CGFloat = 28
    #endif

    var body: some View {
        HStack(spacing: platformMac ? 8 : 12) {
            Image(systemName: "list.bullet")
                .font(.system(size: icon * 0.46, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: icon, height: icon)
                .background(Color(hex: list.color), in: .circle)
                .accessibilityHidden(true)
            Text(verbatim: list.name).lineLimit(1)
            if shared { Image(systemName: "person.2.fill").font(.caption).foregroundStyle(.secondary).accessibilityLabel(Text("Shared")) }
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
                            .padding(10).background(Color.tertiaryFill, in: .rect(cornerRadius: 10))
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
                            .accessibilityLabel(Text(colorName(c)))
                            .accessibilityAddTraits(c == color ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, 6)
                }
            }
            .navigationTitle(list == nil ? "New List" : "Edit List")
            .titleMode(.inline)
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

/// Spoken names of the list colours (`listColors`), VoiceOver should not read hex codes.
func colorName(_ hex: String) -> LocalizedStringResource {
    switch hex.lowercased() {
    case "#0a84ff": "Blue"
    case "#34c759": "Green"
    case "#ff9f0a": "Orange"
    case "#ff375f": "Pink"
    case "#af52de": "Purple"
    case "#5e5ce6": "Indigo"
    case "#64d2ff": "Light Blue"
    case "#8e8e93": "Grey"
    default: "Colour"
    }
}
