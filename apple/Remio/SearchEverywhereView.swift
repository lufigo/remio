import RemioCore
import SwiftUI

/// What the place showing Search Everywhere does for it: the Mac's panel or the iPad's sheet.
struct SearchHost {
    var close: () -> Void
    /// Closes the search and brings back the window under it, before a result is shown there.
    var returnToWindow: () -> Void
    /// A result in a window of its own (Mac only).
    var newWindow: ((SearchWindowTarget) -> Void)?
    /// New Task with nothing typed: the Mac's Quick Entry.
    var quickEntry: (() -> Void)?
}

enum SearchWindowTarget { case note(String), list(String) }

/// Bumped on every show: the view clears its query and plays its entrance.
@MainActor @Observable
final class SearchSession {
    var count = 0
    /// The panel's keys (Mac): the panel hands them here before its text field and the menu bar see them.
    @ObservationIgnored var key: ((SearchKey) -> Bool)?
}

enum SearchKey { case up, down, openNew, scope(Int) }

/// Where a search looks: everything, or one module (⌘1 to ⌘3).
private enum SearchScope: String, CaseIterable {
    case all, tasks, notes
}

/// A row of the results.
private struct Hit: Identifiable, Equatable {
    enum Kind: Equatable { case note, task, list, folder, event, newTask, newNote, today }
    enum Group: Int { case recent, best, tasks, notes, events, places, create, actions }
    let id: String
    let kind: Kind
    let group: Group
    let title: String
    var meta = ""
    /// The text shown in the preview: the note's start, the task's notes.
    var snippet = ""
    var when = ""
    var color: Color = .accentColor
    var symbol = "doc.text"
    /// The task, list, note or folder id.
    var target = ""
    var listId = ""
    var done = false
    var shared = false
}

/// Search Everywhere, ⌘K (MacHledaniVse, MacHledaniPrazdne): tasks, notes, lists and folders at once. Tasks, lists
/// and the notes the tree knows are matched on this device with every letter; the server's full text of notes joins a
/// moment later. Return opens, ⌘Return opens in a new window (Mac). It keeps the scope, not the query.
struct SearchEverywhereView: View {
    let session: SearchSession
    let host: SearchHost
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("search.scope") private var scopeRaw = SearchScope.all.rawValue
    /// The list Quick Entry adds to (Mac settings); elsewhere the first list.
    @AppStorage("mac.quickEntryList") private var quickList = ""
    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var sizeClass
    private var compact: Bool { sizeClass == .compact }
    #else
    private let compact = false
    #endif
    @State private var query = ""
    @State private var selected: String?
    @State private var serverHits: [NoteSearchHit] = []
    @State private var offline = false
    /// Task ids in the order of the query they were found for: a task completed here keeps its row until the panel
    /// closes or the query changes (MacHledaniVse, "Akce na místě").
    @State private var taskOrder: [String] = []
    @State private var shown = false
    @FocusState private var focused: Bool

    private var scope: SearchScope { SearchScope(rawValue: scopeRaw) ?? .all }
    private var notes: NotesStore? { AppModel.notesEnabled ? model.notes : nil }
    private var trimmed: String { query.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        let rows = rows()
        let current = rows.first { $0.id == selected } ?? rows.first
        VStack(spacing: 0) {
            field
            if notes != nil && !trimmed.isEmpty { scopes(rows) }
            Divider()
            HStack(spacing: 0) {
                results(rows, current: current)
                if !trimmed.isEmpty, !compact, let current {
                    Divider()
                    SearchPreview(hit: current, query: trimmed, open: { open(current, newWindow: false) },
                                  openNew: canOpenNew(current) ? { open(current, newWindow: true) } : nil)
                        .frame(width: 300)
                }
            }
            .frame(maxHeight: .infinity)
            Divider()
            footer
        }
        #if os(macOS)
        .frame(width: 780, height: 560)
        .background(.regularMaterial)
        .clipShape(.rect(cornerRadius: 22))
        .overlay { RoundedRectangle(cornerRadius: 22).strokeBorder(.primary.opacity(0.12), lineWidth: 0.5) }
        #else
        .frame(idealWidth: 780, maxWidth: compact ? .infinity : 780, idealHeight: 560, maxHeight: compact ? .infinity : 560)
        #endif
        .scaleEffect(shown || reduceMotion ? 1 : 0.98)
        .background { keys(rows, current: current) }
        .onAppear { session.key = { key in handle(key) } }
        .onChange(of: session.count, initial: true) {
            query = ""
            selected = nil
            // the field takes the keyboard once the panel or sheet is on screen; set at once it can go to a row
            focused = false
            Task { @MainActor in focused = true }
            model.loadRecents()
            shown = false
            withAnimation(.snappy(duration: 0.15)) { shown = true }
            if let notes, notes.tree == nil { Task { await notes.refresh() } }
        }
        .onChange(of: trimmed) {
            selected = nil
            taskOrder = model.library.search(trimmed).prefix(8).map(\.id)
        }
        .task(id: trimmed) {
            serverHits = []
            guard notes != nil, trimmed.count >= 2 else { return }
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled, let notes else { return }
            do throws(APIError) {
                serverHits = try await notes.service.searchNotes(trimmed)
                offline = false
            } catch {
                if case .network = error { offline = true }
            }
        }
    }

    // MARK: parts

    private var field: some View {
        HStack(spacing: 12) {
            Image(systemName: "magnifyingglass").font(.system(size: 20)).foregroundStyle(.secondary)
            TextField(notes == nil ? "Search tasks and lists" : "Search tasks, notes, lists…", text: $query)
                .textFieldStyle(.plain)
                .font(.system(size: 22))
                .focused($focused)
                .onSubmit { if let hit = rows().first(where: { $0.id == selected }) ?? rows().first { open(hit, newWindow: false) } }
            if query.isEmpty {
                Text(verbatim: "⌘K").font(.caption).foregroundStyle(.secondary)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(.primary.opacity(0.06), in: .rect(cornerRadius: 5))
            } else {
                Button { query = "" } label: {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .semibold)).foregroundStyle(.secondary)
                        .frame(width: 28, height: 28).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .focusable(false) // the keyboard stays in the search field; arrows and Return pick
                .help(Text("Clear"))
                .accessibilityLabel(Text("Clear"))
            }
        }
        .padding(.horizontal, 20)
        .frame(height: 62)
    }

    private func scopes(_ rows: [Hit]) -> some View {
        let counted = rowsIgnoringScope().filter { $0.group != .create }
        return HStack(spacing: 6) {
            ForEach(Array(SearchScope.allCases.enumerated()), id: \.element) { i, s in
                let n = counted.filter { matches($0, s) }.count
                Button { scopeRaw = s.rawValue; selected = nil } label: {
                    HStack(spacing: 6) {
                        Text(s.title).fontWeight(.semibold)
                        Text(verbatim: "\(n)").opacity(0.75).monospacedDigit()
                        Text(verbatim: "⌘\(i + 1)").font(.caption).opacity(0.7)
                    }
                    .font(.system(size: 12.5))
                    .padding(.horizontal, 12).frame(height: 28)
                    .foregroundStyle(scope == s ? Color.white : Color.primary)
                    .background(scope == s ? Color.accentColor : Color.primary.opacity(0.06), in: .capsule)
                    .contentShape(.capsule)
                }
                .buttonStyle(.plain)
                .focusable(false) // the keyboard stays in the search field; arrows and Return pick
                .accessibilityAddTraits(scope == s ? .isSelected : [])
            }
            Spacer()
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
    }

    private func results(_ rows: [Hit], current: Hit?) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { i, hit in
                        if i == 0 || rows[i - 1].group != hit.group {
                            header(hit.group, count: rows.filter { $0.group == hit.group }.count)
                        }
                        SearchRow(hit: hit, query: trimmed, selected: hit.id == current?.id,
                                  toggle: hit.kind == .task ? { toggle(hit) } : nil,
                                  pick: { open(hit, newWindow: false) })
                            .id(hit.id)
                            .onHover { if $0 { selected = hit.id } }
                    }
                    if offline && notes != nil && !trimmed.isEmpty {
                        Label("The full text of notes needs a connection.", systemImage: "wifi.slash")
                            .font(.caption).foregroundStyle(.secondary).padding(12)
                    }
                }
                .padding(.horizontal, 8).padding(.vertical, 6)
            }
            .overlay {
                if rows.isEmpty { emptyState }
            }
            .onChange(of: selected) { if let selected { proxy.scrollTo(selected) } }
        }
    }

    private func header(_ g: Hit.Group, count: Int) -> some View {
        HStack {
            Text(g.title)
            Spacer()
            if g == .tasks || g == .notes || g == .places { Text(verbatim: "\(count)").fontWeight(.regular) }
        }
        .font(.system(size: 11.5, weight: .bold))
        .foregroundStyle(.secondary)
        .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 2)
        .accessibilityAddTraits(.isHeader)
    }

    private var emptyState: some View {
        VStack(spacing: 4) {
            Text("Nothing found").font(.headline)
            Text(notes == nil ? "Searched in tasks and lists" : "Searched in tasks, notes and lists").font(.callout).foregroundStyle(.secondary)
        }
    }

    private var footer: some View {
        HStack(spacing: 16) {
            hint("↑ ↓", "Select")
            hint("↩", "Open")
            if !trimmed.isEmpty && host.newWindow != nil { hint("⌘↩", "In New Window") }
            if notes != nil && !trimmed.isEmpty { hint("⌘1–3", "Scope") }
            Spacer()
            hint("esc", "Close")
        }
        .font(.system(size: 12))
        .foregroundStyle(.secondary)
        .padding(.horizontal, 18).frame(height: 38)
        .background(.primary.opacity(0.025))
    }

    private func hint(_ key: String, _ what: LocalizedStringKey) -> some View {
        HStack(spacing: 5) {
            Text(verbatim: key).padding(.horizontal, 6).padding(.vertical, 1)
                .background(.primary.opacity(0.06), in: .rect(cornerRadius: 5))
            Text(what)
        }
    }

    /// The keyboard: arrows move the selection, ⌘Return opens in a new window, ⌘1 to ⌘3 pick the scope. Buttons, not
    /// key presses, so they win over the text field and the menu bar's own ⌘1 and ⌘Return.
    private func keys(_ rows: [Hit], current: Hit?) -> some View {
        ZStack {
            Button("") { move(rows, current, by: 1) }.keyboardShortcut(.downArrow, modifiers: [])
            Button("") { move(rows, current, by: -1) }.keyboardShortcut(.upArrow, modifiers: [])
            Button("") { if let current, canOpenNew(current) { open(current, newWindow: true) } }.keyboardShortcut(.return, modifiers: .command)
            if notes != nil {
                ForEach(Array(SearchScope.allCases.enumerated()), id: \.element) { i, s in
                    Button("") { scopeRaw = s.rawValue; selected = nil }.keyboardShortcut(KeyEquivalent(Character("\(i + 1)")), modifiers: .command)
                }
            }
        }
        .opacity(0)
        .accessibilityHidden(true)
    }

    /// A key the Mac panel caught first; false lets it go on to the field.
    private func handle(_ key: SearchKey) -> Bool {
        let rows = rows()
        let current = rows.first { $0.id == selected } ?? rows.first
        switch key {
        case .down: move(rows, current, by: 1)
        case .up: move(rows, current, by: -1)
        case .openNew:
            guard let current, canOpenNew(current) else { return true }
            open(current, newWindow: true)
        case .scope(let i):
            guard notes != nil, SearchScope.allCases.indices.contains(i) else { return false }
            scopeRaw = SearchScope.allCases[i].rawValue; selected = nil
        }
        return true
    }

    private func move(_ rows: [Hit], _ current: Hit?, by step: Int) {
        guard !rows.isEmpty else { return }
        let i = rows.firstIndex { $0.id == current?.id } ?? 0
        selected = rows[max(0, min(rows.count - 1, i + step))].id
    }

    // MARK: results

    private func matches(_ hit: Hit, _ s: SearchScope) -> Bool {
        switch s {
        case .all: true
        case .tasks: hit.kind == .task || hit.kind == .list
        case .notes: hit.kind == .note || hit.kind == .folder
        }
    }

    private func rows() -> [Hit] {
        let all = rowsIgnoringScope()
        guard !trimmed.isEmpty else { return all }
        return all.filter { $0.group == .create || matches($0, scope) }
    }

    private func rowsIgnoringScope() -> [Hit] {
        let lib = model.library
        guard !trimmed.isEmpty else { return recentRows() + actionRows() }
        var tasks = taskOrder.compactMap { lib.task($0) }.map { taskHit($0, group: .tasks) }
        var noteHits: [Hit] = []
        var places: [Hit] = lib.searchLists(trimmed).prefix(4).map { listHit($0, group: .places) }
        if let tree = notes?.tree {
            var seen = Set<String>()
            for n in tree.searchNotes(trimmed).prefix(8) {
                seen.insert(n.id)
                noteHits.append(noteHit(n, tree: tree))
            }
            for h in serverHits where !seen.contains(h.id) && noteHits.count < 10 {
                noteHits.append(Hit(id: "n:" + h.id, kind: .note, group: .notes, title: displayTitle(h.title),
                                    meta: [String(localized: "Note"), tree.collection(h.collectionId)?.name].compactMap { $0 }.joined(separator: " · "),
                                    snippet: h.snippet, color: .orange, symbol: "doc.text", target: h.id))
            }
            places += tree.searchFolders(trimmed).prefix(4).map { f in
                Hit(id: "f:" + f.id, kind: .folder, group: .places, title: f.title,
                    meta: [String(localized: "Folder"), tree.collection(f.collectionId)?.name].compactMap { $0 }.joined(separator: " · "),
                    snippet: String(localized: "\(tree.noteCount(.folder(f.id))) notes"), color: .gray, symbol: "folder", target: f.id)
            }
        }
        // the best match: the first whose title holds the query, a note, an open task or a list, in that order
        var best: Hit?
        let words = SearchText.words(trimmed)
        for pool in [0, 1, 2] where best == nil {
            switch pool {
            case 0: if let i = noteHits.firstIndex(where: { SearchText.matches(words, $0.title) }) { best = noteHits.remove(at: i) }
            case 1: if let i = tasks.firstIndex(where: { !$0.done && SearchText.matches(words, $0.title) }) { best = tasks.remove(at: i) }
            default: if let i = places.firstIndex(where: { $0.kind == .list }) { best = places.remove(at: i) }
            }
        }
        let bestRow = best.map { b in
            var b = b
            b = Hit(id: b.id, kind: b.kind, group: .best, title: b.title, meta: b.meta, snippet: b.snippet, when: b.when, color: b.color,
                    symbol: b.symbol, target: b.target, listId: b.listId, done: b.done, shared: b.shared)
            return b
        }
        // events of the calendar, upcoming first (D-095)
        let events: [Hit] = AppModel.notesEnabled ? searchEvents(model.cal, query: trimmed, today: CalDay.today(), limit: 6).map { h in
            Hit(id: "e:" + h.id, kind: .event, group: .events, title: h.title.isEmpty ? String(localized: "New Event") : h.title,
                meta: [String(localized: "Event"), CalSearchResults.when(h), h.calendarName].joined(separator: " · "),
                snippet: h.location, when: CalSearchResults.when(h), color: model.cal.calMap[h.calendarId]?.tint ?? .gray,
                symbol: "calendar", target: h.id)
        } : []
        return (bestRow.map { [$0] } ?? []) + tasks + noteHits + events + places + createRows()
    }

    private func taskHit(_ t: TaskItem, group: Hit.Group) -> Hit {
        let lib = model.library
        let list = lib.list(t.listId)
        let when = t.remindDate.map { [DateText.day($0, today: lib.today), t.remindTime.map(DateText.time)].compactMap { $0 }.joined(separator: " ") }
        let tags = model.extras.tags(of: t.id, in: t.listId).map { "#" + $0.name }
        return Hit(id: "t:" + t.id, kind: .task, group: group, title: t.title,
                   meta: ([list?.name, when] .compactMap { $0 } + tags).joined(separator: " · "),
                   snippet: t.notes, when: when ?? "", color: Color(hex: list?.color), symbol: "circle",
                   target: t.id, listId: t.listId, done: t.isDone)
    }

    private func listHit(_ l: TaskList, group: Hit.Group) -> Hit {
        let open = model.library.tasks.filter { $0.listId == l.id && !$0.isDone && $0.parentId == nil }.count
        return Hit(id: "l:" + l.id, kind: .list, group: group, title: l.name,
                   meta: String(localized: "List · \(open) open"), snippet: String(localized: "\(open) open tasks"),
                   color: Color(hex: l.color), symbol: "list.bullet", target: l.id, shared: model.extras.isShared(l.id))
    }

    private func noteHit(_ n: NoteListItem, tree: NoteTree) -> Hit {
        let place = tree.node(n.id).flatMap { node in
            ([tree.collection(node.collectionId)?.name] + tree.ancestry(node.id).dropFirst().reversed().map(\.title)).compactMap { $0 }.joined(separator: " › ")
        } ?? n.sharedBy.map { String(localized: "Shared by \($0)") }
        return Hit(id: "n:" + n.id, kind: .note, group: .notes, title: displayTitle(n.title),
                   meta: [String(localized: "Note"), place].compactMap { $0 }.joined(separator: " · "),
                   snippet: n.preview, when: n.changedAt.map { String(localized: "Changed \($0.formatted(date: .abbreviated, time: .shortened))") } ?? "",
                   color: .orange, symbol: "doc.text", target: n.id, shared: n.sharedBy != nil)
    }

    private func createRows() -> [Hit] {
        let list = model.library.list(quickList) ?? model.library.lists.first
        var out: [Hit] = []
        if let list {
            out.append(Hit(id: "+t", kind: .newTask, group: .create, title: String(localized: "New Task “\(trimmed)”"),
                           meta: String(localized: "in the list \(list.name)"), snippet: String(localized: "The text goes through smart entry, as in Quick Entry."),
                           color: .accentColor, symbol: "plus", listId: list.id))
        }
        if let collection = noteCollection() {
            out.append(Hit(id: "+n", kind: .newNote, group: .create, title: String(localized: "New Note “\(trimmed)”"),
                           meta: String(localized: "in the collection \(collection.name)"), snippet: String(localized: "The text becomes the title of the new note."),
                           color: .orange, symbol: "plus", target: collection.id))
        }
        return out
    }

    private func noteCollection() -> NoteCollection? {
        notes?.tree?.collections.first { $0.role != .viewer }
    }

    private func recentRows() -> [Hit] {
        let lib = model.library
        let tree = notes?.tree
        return model.recents.compactMap { r -> Hit? in
            switch r {
            case .task(let id): return lib.task(id).map { taskHit($0, group: .recent) }
            case .list(let id): return lib.list(id).map { listHit($0, group: .recent) }
            case .note(let id):
                guard let tree else { return nil }
                if let n = tree.node(id), n.isNote, let item = tree.notes(in: .collection(n.collectionId)).first(where: { $0.id == id }) {
                    var h = noteHit(item, tree: tree); h = regroup(h, .recent); return h
                }
                return nil
            }
        }
        .map { regroup($0, .recent) }
        .prefix(5).map { $0 }
    }

    private func actionRows() -> [Hit] {
        var out: [Hit] = []
        if host.quickEntry != nil {
            out.append(Hit(id: "+t", kind: .newTask, group: .actions, title: String(localized: "New Task"), meta: "", color: .accentColor, symbol: "plus"))
        }
        if noteCollection() != nil {
            out.append(Hit(id: "+n", kind: .newNote, group: .actions, title: String(localized: "New Note"), meta: "", color: .orange, symbol: "plus"))
        }
        out.append(Hit(id: "today", kind: .today, group: .actions, title: String(localized: "Go to Today"), meta: "", color: .accentColor, symbol: "calendar"))
        return out
    }

    private func regroup(_ h: Hit, _ g: Hit.Group) -> Hit {
        Hit(id: h.id, kind: h.kind, group: g, title: h.title, meta: h.meta, snippet: h.snippet, when: h.when, color: h.color,
            symbol: h.symbol, target: h.target, listId: h.listId, done: h.done, shared: h.shared)
    }

    // MARK: actions

    private func canOpenNew(_ hit: Hit) -> Bool {
        host.newWindow != nil && (hit.kind == .note || hit.kind == .list || hit.kind == .task)
    }

    private func toggle(_ hit: Hit) {
        if let t = model.library.task(hit.target) { model.toggleDone(t) }
    }

    private func open(_ hit: Hit, newWindow: Bool) {
        if newWindow, let window = host.newWindow {
            switch hit.kind {
            case .note: window(.note(hit.target)); model.opened(.note(hit.target))
            case .list: window(.list(hit.target)); model.opened(.list(hit.target))
            case .task: window(.list(hit.listId)); model.opened(.task(hit.target))
            default: break
            }
            return
        }
        switch hit.kind {
        case .task:
            host.returnToWindow(); model.module = .tasks; model.taskToOpen = hit.target
        case .list:
            host.returnToWindow(); model.module = .tasks; model.placeToOpen = .list(hit.target)
        case .today:
            host.returnToWindow(); model.module = .tasks; model.placeToOpen = .smart(.today)
        case .event:
            host.returnToWindow(); model.module = .calendar; model.eventToOpen = EventTarget(id: hit.target, rid: nil)
        case .note, .folder:
            host.returnToWindow(); model.module = .notes; model.noteToOpen = hit.target
        case .newTask:
            if trimmed.isEmpty { host.quickEntry?(); return }
            guard let id = model.addSmartTask(trimmed, to: hit.listId) else { return }
            host.returnToWindow(); model.module = .tasks; model.taskToOpen = id
        case .newNote:
            guard let notes, let collection = noteCollection() else { return }
            let title = trimmed
            host.returnToWindow()
            Task {
                if let id = await notes.create(.note, in: collection.id, parent: nil, title: title) {
                    model.module = .notes; model.noteToOpen = id
                }
            }
        }
    }
}

private extension SearchScope {
    var title: LocalizedStringKey {
        switch self {
        case .all: "All"
        case .tasks: "Tasks"
        case .notes: "Notes"
        }
    }
}

private extension Hit.Group {
    var title: LocalizedStringKey {
        switch self {
        case .recent: "Recently Opened"
        case .best: "Top Hit"
        case .tasks: "Tasks"
        case .notes: "Notes"
        case .events: "Events"
        case .places: "Lists and Folders"
        case .create: "Create"
        case .actions: "Quick Actions"
        }
    }
}

/// A result: the whole row is one button 44 points high, a task's circle completes it in place (MacHledaniVse).
private struct SearchRow: View {
    let hit: Hit
    let query: String
    let selected: Bool
    let toggle: (() -> Void)?
    let pick: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            if let toggle {
                CheckCircle(done: hit.done, font: .system(size: 18), toggle: toggle)
                    .tint(selected ? .white : hit.color)
                    .foregroundStyle(selected ? .white : .secondary)
                    .padding(.leading, 9)
            }
            Button(action: pick) {
                HStack(spacing: 11) {
                    if toggle == nil {
                        Image(systemName: hit.symbol)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 28, height: 28)
                            .background(hit.color, in: .rect(cornerRadius: 8))
                    }
                    VStack(alignment: .leading, spacing: 1) {
                        Text(marked(hit.title, query, selected: selected))
                            .font(.system(size: 13.5, weight: .semibold))
                            .strikethrough(hit.done)
                            .opacity(hit.done ? 0.6 : 1)
                            .lineLimit(1)
                        if !hit.meta.isEmpty {
                            Text(verbatim: hit.meta).font(.system(size: 11.5)).lineLimit(1)
                                .foregroundStyle(selected ? Color.white.opacity(0.85) : .secondary)
                        }
                    }
                    Spacer(minLength: 8)
                    if selected {
                        HStack(spacing: 4) {
                            Text("Open")
                            Text(verbatim: "↩").padding(.horizontal, 5).background(.white.opacity(0.22), in: .rect(cornerRadius: 4))
                        }
                        .font(.system(size: 11))
                    }
                }
                .padding(.horizontal, 10)
                .frame(minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .focusable(false) // the keyboard stays in the search field; arrows and Return pick
            .accessibilityLabel(Text(verbatim: [hit.title, hit.meta].filter { !$0.isEmpty }.joined(separator: ", ")))
        }
        .foregroundStyle(selected ? .white : .primary)
        .background(selected ? Color.accentColor : .clear, in: .rect(cornerRadius: 10))
    }
}

/// The preview of the selected result, with the way to open it (MacHledaniVse).
private struct SearchPreview: View {
    let hit: Hit
    let query: String
    let open: () -> Void
    let openNew: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(kind).font(.system(size: 11, weight: .bold)).foregroundStyle(.secondary).textCase(.uppercase)
            Text(verbatim: hit.title).font(.system(size: 19, weight: .heavy)).lineLimit(3)
            if !hit.meta.isEmpty {
                Text(verbatim: hit.meta).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(2)
            }
            if !hit.snippet.isEmpty {
                Text(marked(hit.snippet, query, selected: false)).font(.system(size: 13)).lineSpacing(2).lineLimit(9)
            }
            if !hit.when.isEmpty && hit.kind == .note {
                Text(verbatim: hit.when).font(.system(size: 12)).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Button(action: open) {
                HStack { Text(openTitle); Spacer(); Text(verbatim: "↩").opacity(0.75) }
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .focusable(false) // the keyboard stays in the search field; arrows and Return pick
            .controlSize(.large)
            if let openNew {
                Button(action: openNew) {
                    HStack { Text("Open in New Window"); Spacer(); Text(verbatim: "⌘↩").opacity(0.75) }
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .focusable(false) // the keyboard stays in the search field; arrows and Return pick
                .controlSize(.large)
            }
        }
        .padding(.horizontal, 18).padding(.vertical, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(.background.opacity(0.5))
    }

    private var kind: LocalizedStringKey {
        switch hit.kind {
        case .note: "Note"
        case .task: "Task"
        case .list: "List"
        case .folder: "Folder"
        case .event: "Event"
        case .newTask, .newNote, .today: "Action"
        }
    }

    private var openTitle: LocalizedStringKey {
        switch hit.kind {
        case .note: "Open in Notes"
        case .task: "Open in Tasks"
        case .list: "Open List"
        case .folder: "Open Folder"
        case .event: "Open in Calendar"
        case .newTask: "Create Task"
        case .newNote: "Create Note"
        case .today: "Go to Today"
        }
    }
}

/// The query's words marked in the text, ignoring case and accents: yellow, or lighter on a selected row.
private func marked(_ text: String, _ query: String, selected: Bool) -> AttributedString {
    var a = AttributedString(text)
    let folded = SearchText.fold(text)
    guard !query.isEmpty, folded.count == text.count else { return a }
    for w in SearchText.words(query) {
        var from = folded.startIndex
        while let r = folded.range(of: w, range: from..<folded.endIndex) {
            let lo = folded.distance(from: folded.startIndex, to: r.lowerBound), len = folded.distance(from: r.lowerBound, to: r.upperBound)
            let s = a.index(a.startIndex, offsetByCharacters: lo), e = a.index(s, offsetByCharacters: len)
            a[s..<e].backgroundColor = selected ? Color.white.opacity(0.28) : Color.yellow.opacity(0.45)
            from = r.upperBound
        }
    }
    return a
}
