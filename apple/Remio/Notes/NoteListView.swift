import RemioCore
import SwiftUI

/// Notes of a collection, a folder (with everything below it) or those shared with me, newest first in date sections
/// like Apple Notes (artifact IphonePoznamky, IpadPoznamky).
struct NoteListView: View {
    let store: NotesStore
    let scope: NoteScope
    @Binding var selection: String?
    let actions: NoteActions
    @Environment(\.horizontalSizeClass) private var sizeClass

    private var title: String {
        guard let tree = store.tree else { return "" }
        switch scope {
        case .collection(let c): return tree.collection(c)?.name ?? ""
        case .folder(let f): return tree.node(f)?.title ?? ""
        case .shared: return String(localized: "Shared with Me")
        }
    }

    /// Where a new note goes, nil where the user may not write.
    private var newNotePlace: (collection: String, parent: String?)? {
        guard let tree = store.tree else { return nil }
        switch scope {
        case .collection(let c): return tree.collection(c)?.canEdit == true ? (c, nil) : nil
        case .folder(let f): return tree.node(f).flatMap { tree.canEdit($0.id) ? ($0.collectionId, $0.id) : nil }
        case .shared: return nil
        }
    }

    var body: some View {
        let items = store.tree?.notes(in: scope) ?? []
        List(selection: $selection) {
            ForEach(NoteDateGroup.sections(items, now: .now, calendar: .current), id: \.0) { group, notes in
                Section {
                    ForEach(notes) { item in
                        NoteRow(item: item, showLocation: sizeClass != .compact)
                            .tag(item.id)
                            .contextMenu { if let n = store.tree?.node(item.id) { NodeMenu(node: n, store: store, actions: actions) } }
                            .swipeActions {
                                if let n = store.tree?.node(item.id), store.tree?.canEdit(n.id) == true {
                                    Button("Delete", systemImage: "trash", role: .destructive) { actions.delete(n) }
                                }
                            }
                    }
                } header: {
                    Text(group.title).font(.title3.weight(.bold)).foregroundStyle(.primary).textCase(nil)
                }
            }
        }
        .listStyle(.insetGrouped)
        .overlay {
            if items.isEmpty && store.tree != nil {
                ContentUnavailableView("No notes", systemImage: "doc.text", description: Text(newNotePlace == nil ? "Nothing here yet." : "Write the first one with the pencil button."))
            }
        }
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.large)
        .modifier(NoteCountSubtitle(count: items.count, show: sizeClass != .compact))
        .toolbar {
            // iPad: the pencil next to the title (IpadPoznamky); iPhone: "…" at the top, the pencil at the bottom (IphonePoznamky).
            if sizeClass == .compact {
                if hasMenu {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu { scopeMenu } label: { Label("More", systemImage: "ellipsis") }
                    }
                }
                if let place = newNotePlace {
                    ToolbarItemGroup(placement: .bottomBar) {
                        Spacer()
                        newNoteButton(place)
                    }
                }
            } else if let place = newNotePlace {
                ToolbarItem(placement: .primaryAction) { newNoteButton(place) }
            }
        }
        .refreshable { await store.refresh() }
    }

    private func newNoteButton(_ place: (collection: String, parent: String?)) -> some View {
        Button { actions.newNote(place.collection, place.parent) } label: { Label("New Note", systemImage: "square.and.pencil") }
            .keyboardShortcut("n", modifiers: .command)
    }

    private var hasMenu: Bool {
        switch scope {
        case .collection(let c): store.tree?.collection(c).map { $0.canEdit || $0.isOwner } ?? false
        case .folder(let f): store.tree?.canEdit(f) ?? false
        case .shared: false
        }
    }

    @ViewBuilder private var scopeMenu: some View {
        switch scope {
        case .collection(let c): if let col = store.tree?.collection(c) { CollectionMenu(collection: col, store: store, actions: actions) }
        case .folder(let f): if let n = store.tree?.node(f) { NodeMenu(node: n, store: store, actions: actions) }
        case .shared: EmptyView()
        }
    }
}

/// "5 notes" under the title on iPad (IpadPoznamky); a navigation subtitle exists from iOS 26.
struct NoteCountSubtitle: ViewModifier {
    let count: Int
    let show: Bool

    func body(content: Content) -> some View {
        if show, #available(iOS 26.0, *) {
            content.navigationSubtitle(Text("\(count) notes"))
        } else {
            content
        }
    }
}

struct NoteRow: View {
    let item: NoteListItem
    var showLocation = true

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: displayTitle(item.title)).font(.headline).lineLimit(1)
            HStack(spacing: 8) {
                if let at = item.changedAt { Text(shortDate(at)).foregroundStyle(.primary) }
                Text(verbatim: item.preview.isEmpty ? String(localized: "No additional text") : item.preview).foregroundStyle(.secondary).lineLimit(1)
            }
            .font(.subheadline)
            if let by = item.sharedBy {
                HStack(spacing: 4) { Image(systemName: "person.2"); Text("Shared by \(by)") }.font(.caption).foregroundStyle(.secondary)
            } else if showLocation, let loc = item.location {
                HStack(spacing: 4) { Image(systemName: "folder"); Text(verbatim: loc) }.font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }

    /// Time today, the weekday this week, else the day and month, with the year only for another year
    /// (IphonePoznamky: 9:41, úterý, 24. 11.).
    private func shortDate(_ d: Date) -> String {
        let cal = Calendar.current
        if cal.isDateInToday(d) { return d.formatted(date: .omitted, time: .shortened) }
        if let days = cal.dateComponents([.day], from: cal.startOfDay(for: d), to: cal.startOfDay(for: .now)).day, days < 7 {
            return d.formatted(.dateTime.weekday(.wide))
        }
        if cal.component(.year, from: d) == cal.component(.year, from: .now) {
            return d.formatted(.dateTime.day().month(.defaultDigits))
        }
        return d.formatted(date: .numeric, time: .omitted)
    }
}

extension NoteDateGroup {
    var title: String {
        switch self {
        case .today: String(localized: "Today")
        case .previous7Days: String(localized: "Previous 7 Days")
        case .month(let y, let m):
            (Calendar.current.date(from: DateComponents(year: y, month: m, day: 1)) ?? .now).formatted(.dateTime.month(.wide)).localizedCapitalized
        case .year(let y): String(y)
        case .undated: String(localized: "Older")
        }
    }
}

/// The note itself (IphoneEditor, IpadPoznamky). The editor comes in step 4 (APPLE.md, stage 2); until then the date,
/// the title and the start of the text.
struct NoteDetailView: View {
    let store: NotesStore
    let noteId: String
    let actions: NoteActions
    @Environment(\.horizontalSizeClass) private var sizeClass

    var body: some View {
        let document = store.openNote?.id == noteId ? store.openNote : nil
        let tree = store.tree
        let node = tree?.node(noteId)
        let shared = tree?.shared(noteId)
        let title = node?.title ?? shared?.title ?? ""
        let changed = NoteDates.parse(node?.changedAt ?? shared?.changedAt)
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let changed {
                    Text(changed.formatted(date: .long, time: .shortened)).font(.caption).foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
                if let document, document.loaded {
                    let lines = NoteBody.lines(document.fragmentJSON)
                    if lines.isEmpty { Text(verbatim: displayTitle(title)).font(.largeTitle.weight(.heavy)) }
                    ForEach(lines) { NoteLineView(line: $0, first: $0.id == 0) }
                } else {
                    Text(verbatim: displayTitle(title)).font(.largeTitle.weight(.heavy))
                    let preview = node?.preview ?? shared?.preview ?? ""
                    if !preview.isEmpty { Text(verbatim: preview).font(.body).foregroundStyle(.secondary) }
                }
                if let document { NoteSyncLabel(sync: document.sync, loaded: document.loaded).padding(.top, 8) }
            }
            .padding(.horizontal, sizeClass == .compact ? 20 : 48).padding(.vertical, 14)
            .frame(maxWidth: 760, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .toolbar {
            if let node, tree?.canEdit(node.id) == true {
                ToolbarItem(placement: .primaryAction) {
                    Menu { NodeMenu(node: node, store: store, actions: actions) } label: { Label("More", systemImage: "ellipsis") }
                }
                if sizeClass == .compact {
                    ToolbarItemGroup(placement: .bottomBar) {
                        Spacer()
                        Button { actions.newNote(node.collectionId, node.parentId) } label: { Label("New Note", systemImage: "square.and.pencil") }
                    }
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// One line of the read-only note body (the editor replaces it in step 4).
private struct NoteLineView: View {
    let line: NoteLine
    let first: Bool

    var body: some View {
        let text = Text(verbatim: line.text)
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            switch line.kind {
            case .bullet: Text(verbatim: "•").foregroundStyle(.secondary)
            case .ordered(let n): Text(verbatim: "\(n).").monospacedDigit().foregroundStyle(.secondary)
            case .task(let checked):
                Image(systemName: checked ? "checkmark.circle.fill" : "circle").foregroundStyle(checked ? Color.accentColor : .secondary)
            case .quote: Rectangle().fill(.tertiary).frame(width: 3)
            default: EmptyView()
            }
            switch line.kind {
            case .heading(let level) where first || level == 1: text.font(first ? .largeTitle.weight(.heavy) : .title.bold())
            case .heading(let level): text.font(level == 2 ? .title2.bold() : .title3.bold())
            case .paragraph where first: text.font(.largeTitle.weight(.heavy))
            case .code: text.font(.body.monospaced()).padding(8).frame(maxWidth: .infinity, alignment: .leading)
                .background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
            case .rule: Divider()
            case .task(true): text.strikethrough().foregroundStyle(.secondary)
            case .quote: text.italic().foregroundStyle(.secondary)
            default: text
            }
        }
        .padding(.leading, CGFloat(max(0, line.depth - 1)) * 20)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Where the open note stands: offline with its copy on the device, saving, or refused.
private struct NoteSyncLabel: View {
    let sync: NoteSyncState
    let loaded: Bool

    var body: some View {
        Group {
            if let denied = sync.denied {
                Label("You no longer have access to this note (\(denied)).", systemImage: "lock")
            } else if !sync.synced {
                if loaded { Label(sync.dirty ? "Offline. Changes stay on this device until the connection is back." : "Offline. Showing the copy on this device.", systemImage: "icloud.slash") }
                else { Label("Connecting…", systemImage: "arrow.triangle.2.circlepath") }
            } else if sync.saving {
                Label("Saving…", systemImage: "arrow.up.circle")
            }
        }
        .font(.footnote).foregroundStyle(.secondary)
    }
}

/// Deleted collections, folders and notes for 30 days (D-042, artifact IphoneKos), restorable; emptying by hand is
/// left out (D-015).
struct NotesTrashView: View {
    let store: NotesStore

    var body: some View {
        List {
            Section {} header: {
                Text("Deleted items are removed for good after 30 days. Until then you can restore them.")
                    .font(.footnote).foregroundStyle(.secondary).textCase(nil)
            }
            if !store.trash.collections.isEmpty {
                Section("Collections") {
                    ForEach(store.trash.collections) { c in
                        row(title: c.name, place: nil, deletedAt: c.deletedAt) { Task { await store.restoreCollection(c.id) } }
                    }
                }
            }
            if !store.trash.nodes.isEmpty {
                Section("Notes and Folders") {
                    ForEach(store.trash.nodes) { n in
                        row(title: n.kind == .note ? displayTitle(n.title) : n.title, place: store.tree?.collection(n.collectionId)?.name,
                            deletedAt: n.deletedAt) { Task { await store.restore(n.id) } }
                    }
                }
            }
            if !store.trash.isEmpty {
                Section {} footer: { Text("Swipe left to restore as well. The trash is not emptied by hand.") }
            }
        }
        .overlay {
            if store.trash.isEmpty {
                ContentUnavailableView("Trash is empty", systemImage: "trash", description: Text("Deleted notes, folders and collections stay here for 30 days."))
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Trash")
        .navigationBarTitleDisplayMode(.large)
        .refreshable { await store.refresh() }
    }

    private func row(title: String, place: String?, deletedAt: String, restore: @escaping () -> Void) -> some View {
        let left = NoteDates.parse(deletedAt).map { max(1, 30 - Int(Date.now.timeIntervalSince($0) / 86_400)) } ?? 30
        return HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title)
                Group {
                    if let place { Text(verbatim: place + " · ") + Text("\(left) days left") } else { Text("\(left) days left") }
                }
                .font(.footnote).foregroundStyle(.secondary)
            }
            Spacer()
            Button("Restore", action: restore).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
        }
        .swipeActions { Button("Restore", systemImage: "arrow.uturn.backward", action: restore).tint(.blue) }
    }
}
