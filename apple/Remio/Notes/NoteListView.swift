import PhotosUI
import QuickLook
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
    #if os(macOS)
    @Environment(\.openWindow) private var openWindow
    #endif
    @State private var query = ""
    @FocusState private var searchFocused: Bool

    private var title: String {
        guard let tree = store.tree else { return "" }
        switch scope {
        case .collection(let c): return tree.collection(c)?.name ?? ""
        case .folder(let f): return tree.node(f)?.title ?? ""
        case .shared: return String(localized: "Shared with Me")
        case .mentions: return String(localized: "Mentions")
        }
    }

    /// Where a new note goes, nil where the user may not write.
    private var newNotePlace: (collection: String, parent: String?)? {
        guard let tree = store.tree else { return nil }
        switch scope {
        case .collection(let c): return tree.collection(c)?.canEdit == true ? (c, nil) : nil
        case .folder(let f): return tree.node(f).flatMap { tree.canEdit($0.id) ? ($0.collectionId, $0.id) : nil }
        case .shared, .mentions: return nil
        }
    }

    private var scopeCollection: String? {
        switch scope {
        case .collection(let c): c
        case .folder(let f): store.tree?.node(f)?.collectionId
        case .shared, .mentions: nil
        }
    }

    var body: some View {
        Group {
            if query.trimmingCharacters(in: .whitespaces).isEmpty {
                notesList
            } else {
                NoteSearchResults(store: store, query: query, collectionId: scopeCollection, selection: $selection)
            }
        }
        #if os(macOS)
        // the Mac: the field heads the list column, not the window toolbar (MacPoznamky)
        .safeAreaInset(edge: .top, spacing: 0) { MacSearchField(text: $query, prompt: Text("Search in \(title)"), focused: $searchFocused) }
        // The list's title and count are drawn here, not by the toolbar: the toolbar's title spans the whole toolbar
        // and takes the clicks meant for the note's bar (a click there drags the window), as in Tasks.
        .toolbar(removing: .title)
        .overlay(alignment: .topLeading) {
            let count = scope == .mentions ? store.mentionItems.count : store.tree?.notes(in: scope).count ?? 0
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: title).font(.system(size: 13, weight: .bold)).lineLimit(1)
                Text("\(count) notes").font(.system(size: 11)).foregroundStyle(.secondary)
            }
            .padding(.leading, 20).padding(.trailing, 72).padding(.top, 10)
            .ignoresSafeArea(.container, edges: .top)
            .allowsHitTesting(false)
        }
        // the pencil at the top right of the list column, beside its title: in the column, not the window toolbar,
        // which would move it to the window's edge once the note's column has no toolbar items (the note's bar)
        .overlay(alignment: .topTrailing) {
            if let place = newNotePlace {
                MacBarCapsule {
                    newNoteButton(place)
                        .labelStyle(.iconOnly)
                        .menuStyle(.button).menuIndicator(.hidden)
                        .macBarButton()
                }
                .help(Text("New Note"))
                .padding(.trailing, 20).padding(.top, MacBar.top)
                .ignoresSafeArea(.container, edges: .top)
            }
        }
        #else
        // always shown, as in the design (IphonePoznamky, IpadPoznamky)
        .searchable(text: $query, placement: .alwaysShown, prompt: Text("Search notes and tasks"))
        .searchFocused($searchFocused)
        #endif
        // ⌘F (Search in the menu) while the notes module is on screen
        .focusedSceneValue(\.notesSearch) { searchFocused = true }
        .focusedSceneValue(\.newNote, newNotePlace.map { p in { actions.newNote(p.collection, p.parent) } })
        .navigationTitle(Text(verbatim: title))
    }

    private var notesList: some View {
        let items = scope == .mentions ? store.mentionItems : store.tree?.notes(in: scope) ?? []
        return List(selection: $selection) {
            ForEach(NoteDateGroup.sections(items, now: .now, calendar: .current), id: \.0) { group, notes in
                Section {
                    ForEach(notes) { item in
                        NoteRow(item: item, showLocation: sizeClass != .compact)
                            .tag(item.id)
                            #if os(macOS)
                            .listRowSeparator(.hidden)
                            #endif
                            #if os(iOS)
                            .contextMenu { if let n = store.tree?.node(item.id) { NodeMenu(node: n, store: store, actions: actions) } }
                            #endif
                            .swipeActions {
                                if let n = store.tree?.node(item.id), store.tree?.canEdit(n.id) == true {
                                    Button("Delete", systemImage: "trash", role: .destructive) { actions.delete(n) }
                                }
                            }
                    }
                } header: {
                    #if os(macOS)
                    // a small bold heading over rows with no lines between them (MacPoznamky)
                    Text(group.title).font(.system(size: 15, weight: .bold)).foregroundStyle(.primary).textCase(nil)
                        .padding(.top, 10).padding(.bottom, 4)
                    #else
                    Text(group.title).font(.title3.weight(.bold)).foregroundStyle(.primary).textCase(nil)
                    #endif
                }
            }
        }
        #if os(macOS)
        .listStyle(.sidebar)
        .scrollContentBackground(.hidden)
        #else
        .groupedList()
        #endif
        #if os(macOS)
        // the Mac: the menu of the clicked note, and a double click opens it in a window of its own (MacOkna)
        .contextMenu(forSelectionType: String.self) { ids in
            if let id = ids.first, let n = store.tree?.node(id) { NodeMenu(node: n, store: store, actions: actions) }
        } primaryAction: { ids in
            if let id = ids.first { openWindow(id: "note", value: id) }
        }
        .focusedSceneValue(\.selectedNote, selection)
        .onDeleteCommand {
            if let id = selection, let n = store.tree?.node(id), store.tree?.canEdit(id) == true { actions.delete(n) }
        }
        #endif
        .overlay {
            if items.isEmpty && store.tree != nil {
                if scope == .mentions {
                    ContentUnavailableView("No mentions", systemImage: "at",
                                           description: Text("Notes where someone mentions you with @ show up here."))
                } else {
                    ContentUnavailableView("No notes", systemImage: "doc.text",
                                           description: Text(newNotePlace == nil ? "Nothing here yet." : "Write the first one with the pencil button."))
                }
            }
        }
        .titleMode(.large)
        .modifier(NoteCountSubtitle(count: items.count, show: sizeClass != .compact))
        .toolbar {
            // iPad: the pencil next to the title (IpadPoznamky); iPhone: "…" at the top, the pencil at the bottom (IphonePoznamky).
            if sizeClass == .compact {
                if hasMenu {
                    ToolbarItem(placement: .trailingBar) {
                        Menu { scopeMenu } label: { Label("More", systemImage: "ellipsis") }
                    }
                }
                if let place = newNotePlace {
                    ToolbarItemGroup(placement: .bottom) {
                        Spacer()
                        newNoteButton(place)
                    }
                }
            } else if !platformMac, let place = newNotePlace {
                ToolbarItem(placement: .primaryAction) { newNoteButton(place) }
            }
        }
        .refreshable { await store.refresh() }
    }

    /// The pencil; with templates in this collection a long press offers a new note from one of them.
    @ViewBuilder private func newNoteButton(_ place: (collection: String, parent: String?)) -> some View {
        let templates = store.templates.filter { $0.collectionId == place.collection }
        if templates.isEmpty {
            Button { actions.newNote(place.collection, place.parent) } label: { Label("New Note", systemImage: "square.and.pencil") }
        } else {
            Menu {
                Section("New from Template") {
                    ForEach(templates) { t in
                        Button { actions.fromTemplate(t, place.parent) } label: { Label(displayTitle(t.title), systemImage: "doc.on.doc") }
                    }
                }
            } label: {
                Label("New Note", systemImage: "square.and.pencil")
            } primaryAction: {
                actions.newNote(place.collection, place.parent)
            }
        }
    }

    private var hasMenu: Bool {
        switch scope {
        case .collection(let c): store.tree?.collection(c).map { $0.canEdit || $0.isOwner } ?? false
        case .folder(let f): store.tree?.canEdit(f) ?? false
        case .shared, .mentions: false
        }
    }

    @ViewBuilder private var scopeMenu: some View {
        switch scope {
        case .collection(let c): if let col = store.tree?.collection(c) { CollectionMenu(collection: col, store: store, actions: actions) }
        case .folder(let f): if let n = store.tree?.node(f) { NodeMenu(node: n, store: store, actions: actions) }
        case .shared, .mentions: EmptyView()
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
        #if os(macOS)
        // MacPoznamky: bold title, the time in the ink colour before a grey preview, the place smaller under it
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(verbatim: displayTitle(item.title)).font(.body.weight(.bold)).lineLimit(1)
                if item.template {
                    Image(systemName: "doc.on.doc").font(.caption).foregroundStyle(.secondary)
                        .accessibilityLabel(Text("Template"))
                }
            }
            HStack(spacing: 6) {
                if let at = item.changedAt { Text(shortDate(at)).fontWeight(.medium).foregroundStyle(.primary) }
                Text(verbatim: item.preview.isEmpty ? String(localized: "No additional text") : item.preview).foregroundStyle(.secondary).lineLimit(1)
            }
            .font(.callout)
            if let by = item.sharedBy {
                HStack(spacing: 4) { Image(systemName: "person.2"); Text("Shared by \(by)") }.font(.subheadline).foregroundStyle(.secondary)
            } else if let place = item.place {
                // every row says where it is, even in its own folder (MacPoznamky)
                HStack(spacing: 4) { Image(systemName: "folder"); Text(verbatim: place) }.font(.subheadline).foregroundStyle(.secondary)
                    .padding(.top, 1)
            }
        }
        .padding(.vertical, 6)
        #else
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(verbatim: displayTitle(item.title)).font(.headline).lineLimit(1)
                if item.template {
                    Image(systemName: "doc.on.doc").font(.caption).foregroundStyle(.secondary)
                        .accessibilityLabel(Text("Template"))
                }
            }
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
        #endif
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

/// The note itself (IphoneEditor, IpadPoznamky): the editor once the document is there (from the device or the
/// server), before that the date, the title and the start of the text. Information (properties, links) opens as a
/// sheet on iPhone and a side panel on iPad (IphoneVlastnosti, IpadPoznamkyInfo).
struct NoteDetailView: View {
    let store: NotesStore
    let noteId: String
    let actions: NoteActions
    /// Just made: typing starts in its title.
    var fresh = false
    /// Info on iPad: the split view shows it in a column of its own (a panel of the note's column would sit under
    /// the note's toolbar); iPhone shows it as a sheet from here.
    var info: Binding<NoteInfoPanel?>?
    /// A note in a window of its own: the window's title takes the left, so all the buttons go right (MacOkna).
    var ownWindow = false
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.openURL) private var openURL
    @State private var editor = NoteEditorController()
    #if os(macOS)
    @State private var sharingHere = false
    #endif

    #if os(macOS)
    private var inspectorToggle: NotesInspector {
        NotesInspector(shown: info?.wrappedValue != nil) {
            if info?.wrappedValue == nil { openInfo() } else { info?.wrappedValue = nil }
        }
    }

    private var menuContext: NoteMenuContext? {
        guard let node = store.tree?.node(noteId) else { return nil }
        return NoteMenuContext(node: node, store: store, actions: actions)
    }
    #endif
    @State private var extras: NoteExtras?
    @State private var showInfo = false
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var preview: URL?

    var body: some View {
        let document = store.document(noteId)
        let tree = store.tree
        let node = tree?.node(noteId)
        let shared = tree?.shared(noteId)
        let title = node?.title ?? shared?.title ?? ""
        let changed = NoteDates.parse(node?.changedAt ?? shared?.changedAt)
        let editable = tree?.canEdit(noteId) == true && document?.sync.denied == nil
        let gap: CGFloat = extras?.pills.isEmpty == false ? 40 : 0
        Group {
            if let document, document.loaded {
                let header: String? = changed?.formatted(date: .long, time: .shortened)
                let pills: NotePropertyPills? = extras.map { e in NotePropertyPills(extras: e) { openInfo() } }
                NoteTextEditor(controller: editor, document: document, version: document.sync.version, editable: editable,
                               header: header, pills: pills)
                    .ignoresSafeArea(.container, edges: .bottom)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        if let changed {
                            Text(changed.formatted(date: .long, time: .shortened)).font(.caption).foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity)
                        }
                        Text(verbatim: displayTitle(title)).font(.title.bold())
                        let preview = node?.preview ?? shared?.preview ?? ""
                        if !preview.isEmpty { Text(verbatim: preview).font(.body).foregroundStyle(.secondary) }
                    }
                    .padding(.horizontal, sizeClass == .compact ? 20 : 48).padding(.vertical, 14)
                    .frame(maxWidth: 760, alignment: .leading)
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 4) {
                if let document { NoteSyncLabel(sync: document.sync, loaded: document.loaded) }
                if (extras?.uploading ?? 0) > 0 { Label("Uploading…", systemImage: "arrow.up.circle").font(.footnote).foregroundStyle(.secondary) }
            }
            .padding(.horizontal, 20)
        }
        #if os(macOS)
        // The note's buttons live in the note's column, not in the window toolbar: a toolbar item cannot be made to
        // end where the Information panel starts, so they would lie over it (as the task bar in Tasks, MacTaskBar)
        .overlay(alignment: .top) {
            macBar(node: node, editable: editable, loaded: document?.loaded == true, peers: document?.sync.peers ?? [])
                .padding(.horizontal, MacBar.side).padding(.top, MacBar.top)
                .ignoresSafeArea(.container, edges: .top)
        }
        .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
        .modifier(MacNoTopEdge())
        #endif
        .toolbar {
            #if os(iOS)
            // iPad shows the text tools in the bar as the design does, before Share and More (IpadPoznamky), also
            // while typing: a wide window has no bar over the keyboard
            if editable, document?.loaded == true, sizeClass != .compact {
                ToolbarItemGroup(placement: .primaryAction) { formatButtons }
            }
            if editor.editing {
                ToolbarItem(placement: .confirmationAction) {
                    Button { editor.endEditing() } label: { Label("Done", systemImage: "checkmark") }
                }
            } else if document?.loaded == true {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button { openInfo() } label: { Label("Information", systemImage: "info.circle") }
                        if editable { Button { editor.beginInsert(.task) } label: { Label("Make Task", systemImage: "checklist.checked") } }
                        if let node, tree?.canEdit(node.id) == true { NodeMenu(node: node, store: store, actions: actions) }
                    } label: { Label("More", systemImage: "ellipsis") }
                }
            }
            if let node, node.isNote, tree?.canEdit(node.id) == true, !editor.editing {
                ToolbarItem(placement: .primaryAction) {
                    Button { actions.share(.note(node)) } label: { Label("Share", systemImage: "square.and.arrow.up") }
                }
            }
            if let peers = document?.sync.peers, !peers.isEmpty {
                ToolbarItem(placement: .primaryAction) { NotePeersView(peers: peers) }
            }
            if editable, document?.loaded == true, !editor.editing {
                if sizeClass == .compact {
                    ToolbarItemGroup(placement: .bottom) {
                        formatButtons
                        Spacer()
                        if let node { Button { actions.newNote(node.collectionId, node.parentId) } label: { Label("New Note", systemImage: "square.and.pencil") } }
                    }
                }
            } else if let node, tree?.canEdit(node.id) == true, sizeClass == .compact, !editor.editing {
                ToolbarItemGroup(placement: .bottom) {
                    Spacer()
                    Button { actions.newNote(node.collectionId, node.parentId) } label: { Label("New Note", systemImage: "square.and.pencil") }
                }
            }
            #endif
        }
        #if os(iOS)
        .sheet(isPresented: $editor.showFormat, onDismiss: { editor.formatClosed() }) { NoteFormatSheet(controller: editor) }
        #endif
        .sheet(isPresented: requesting(.noteLink), onDismiss: { editor.sheetClosed() }) {
            NoteLinkPicker(store: store, exclude: noteId) { id, title in
                editor.insertAtom("noteLink", ["noteId": .string(id), "title": .string(title)])
            }
        }
        .sheet(isPresented: requesting(.mention), onDismiss: { editor.sheetClosed() }) {
            MentionPicker(people: extras?.people ?? []) { p in
                editor.insertAtom("mention", ["userId": .string(p.userId), "name": .string(p.displayName)])
            }
        }
        .sheet(isPresented: requesting(.task), onDismiss: { editor.sheetClosed() }) {
            let line = editor.lineForTask
            TaskListPicker(line: line) { list in
                guard let id = model.addTask(line, to: list.id) else { return }
                editor.insertTaskRef(taskId: id, title: line)
            }
        }
        .onChange(of: editor.request) {
            // a line without text (or one that already is a task) cannot become a task
            guard editor.request == .task, editor.lineForTask.isEmpty else { return }
            editor.request = nil
            editor.sheetClosed()
            extras?.problem = "Write the task on the line first, then make it a task."
        }
        #if os(macOS)
        // ⇧⌘1 and the other Format menu items work on the note in this window (MacPoznamkyStyly)
        .modifier(MacNoteFocus(editor: editable && document?.loaded == true ? editor : nil, menu: menuContext, inspector: inspectorToggle, extras: extras))
        #endif
        .photosPicker(isPresented: requesting(.photo), selection: $photoItems, maxSelectionCount: 10, matching: .images)
        .fileImporter(isPresented: requesting(.file), allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { editor.sheetClosed(); return }
            Task { await uploadFiles(urls) }
        }
        .onChange(of: photoItems) {
            let items = photoItems
            photoItems = []
            guard !items.isEmpty else { editor.sheetClosed(); return }
            Task { await uploadPhotos(items) }
        }
        .sheet(isPresented: $showInfo) {
            if let extras {
                NoteInfoView(extras: extras, store: store, editable: editable, openNote: { actions.open($0) }, close: { showInfo = false })
                    .presentationDetents([.medium, .large])
            }
        }
        // the panel follows the note's rights and, once the note's info is loaded anew, its info
        .onChange(of: editable) { if info?.wrappedValue != nil, let extras { info?.wrappedValue = NoteInfoPanel(extras: extras, editable: editable) } }
        .onChange(of: extras?.noteId) { if info?.wrappedValue != nil, let extras { info?.wrappedValue = NoteInfoPanel(extras: extras, editable: editable) } }
        .quickLookPreview($preview)
        .alert(Text(extras?.problem ?? "The server refused the change. Try again."), isPresented: Binding(get: { extras?.problem != nil }, set: { if !$0 { extras?.problem = nil } })) {
            Button("OK", role: .cancel) {}
        }
        .task(id: noteId) {
            let e = extras?.noteId == noteId ? extras! : NoteExtras(store: store, noteId: noteId)
            extras = e
            editor.loadFile = { [weak e] id in await e?.file(id) }
            editor.openNote = { id in actions.open(id) }
            editor.openBlock = { p in openBlock(p) }
            if let document { e.follow(document) }
            await e.load()
        }
        .onChange(of: document?.sync.version, initial: true) { if let document, let extras, extras.noteId == noteId { extras.follow(document) } }
        .onChange(of: fresh, initial: true) { editor.focusWhenShown = fresh }
        .onChange(of: document?.loaded) { if let document, let extras, extras.noteId == noteId { extras.follow(document) } }
        .onChange(of: gap, initial: true) { editor.titleGap = gap }
        // the first line names the note (D-065), once typing pauses and only while connected
        .task(id: "\(editor.title)|\(document?.sync.synced == true)") {
            guard let node, editable, document?.sync.synced == true, !editor.title.isEmpty, editor.title != node.title else { return }
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled else { return }
            await store.rename(node, to: String(editor.title.prefix(200)))
        }
        .titleMode(.inline)
    }

    #if os(macOS)
    /// The note's bar on the Mac (MacPoznamky): text tools, attachment, link and mention on the left, then Share, More
    /// and Information on the right, at the column's edge (beside the Information panel when it is open).
    @ViewBuilder
    private func macBar(node: NoteNode?, editable: Bool, loaded: Bool, peers: [NotePeer]) -> some View {
        HStack(spacing: MacBar.gap) {
            if ownWindow { Spacer(minLength: 0) }
            if editable, loaded {
                MacBarCapsule {
                    Button { editor.openFormat(keepFocus: true) } label: { Text(verbatim: "Aa").font(.system(size: 16, weight: .medium)) }
                        .macBarButton()
                        .help(Text("Text Styles")).accessibilityLabel(Text("Text Styles"))
                        .popover(isPresented: Binding(get: { editor.showFormat }, set: { if !$0 { editor.showFormat = false; editor.formatClosed() } }),
                                 arrowEdge: .bottom) {
                            NoteFormatPopover(controller: editor)
                        }
                }
                MacBarCapsule {
                    Button { editor.setStyle(.checklist) } label: { Image(systemName: "checklist") }
                        .macBarButton().help(Text("Checklist")).accessibilityLabel(Text("Checklist"))
                    Button { editor.beginInsert(.file) } label: { Image(systemName: "paperclip") }
                        .macBarButton().help(Text("Image or Attachment")).accessibilityLabel(Text("Image or Attachment"))
                    Button { editor.beginInsert(.noteLink) } label: { Image(systemName: "link") }
                        .macBarButton().help(Text("Link to Note")).accessibilityLabel(Text("Link to Note"))
                    Button { editor.beginInsert(.mention) } label: { Image(systemName: "at") }
                        .macBarButton().help(Text("Mention")).accessibilityLabel(Text("Mention"))
                }
            }
            if !ownWindow { Spacer(minLength: 0) }
            if !peers.isEmpty { NotePeersView(peers: peers) }
            MacBarCapsule {
                if let node, node.isNote, store.tree?.canEdit(node.id) == true {
                    // a popover from the button, as the design has it (MacPoznamkySdileni)
                    Button { sharingHere = true } label: { Image(systemName: "square.and.arrow.up") }
                        .macBarButton().help(Text("Share")).accessibilityLabel(Text("Share"))
                        .popover(isPresented: $sharingHere, arrowEdge: .bottom) {
                            MacSharePanel(store: store, note: node)
                        }
                }
                if loaded {
                    Menu {
                        if editable { Button { editor.beginInsert(.task) } label: { Label("Make Task", systemImage: "checklist.checked") } }
                        if let node { NodeMenu(node: node, store: store, actions: actions) }
                    } label: { Image(systemName: "ellipsis") }
                    .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
                    .macBarButton()
                    .help(Text("More")).accessibilityLabel(Text("More"))
                }
                Button { if info?.wrappedValue == nil { openInfo() } else { info?.wrappedValue = nil } } label: {
                    Image(systemName: "info.circle")
                }
                .macBarButton(on: info?.wrappedValue != nil)
                .help(Text("Information")).accessibilityLabel(Text("Information"))
            }
        }
    }
    #endif

    @ViewBuilder private var formatButtons: some View {
        Button { editor.openFormat() } label: { Text(verbatim: "Aa").font(.body.bold()) }
            .accessibilityLabel(Text("Text Styles"))
        Button { editor.setStyle(.checklist) } label: { Label("Checklist", systemImage: "checklist") }
        Menu {
            Button { editor.beginInsert(.photo) } label: { Label("Photo Library", systemImage: "photo.on.rectangle") }
            Button { editor.beginInsert(.file) } label: { Label("Choose File", systemImage: "folder") }
            Button { editor.beginInsert(.noteLink) } label: { Label("Link to Note", systemImage: "link") }
        } label: { Label("Attachment", systemImage: "paperclip") }
        Button { editor.beginInsert(.mention) } label: { Label("Mention", systemImage: "at") }
    }

    /// A picker is up while the editor asks for it; closing it clears the request.
    private func requesting(_ r: NoteInsertRequest) -> Binding<Bool> {
        Binding(get: { editor.request == r }, set: { if !$0, editor.request == r { editor.request = nil } })
    }

    private func uploadPhotos(_ items: [PhotosPickerItem]) async {
        guard let extras else { return }
        for (i, item) in items.enumerated() {
            guard let data = try? await item.loadTransferable(type: Data.self) else { continue }
            // HEIC and other formats become JPEG, which every client shows; big photos are scaled down first
            let jpeg = await Task.detached { NoteImages.decode(data, maxPixels: 2560)?.noteJPEG(quality: 0.85) }.value
            guard let jpeg else { continue }
            let name = "IMG-\(Date.now.formatted(.iso8601.year().month().day()))-\(i + 1).jpg"
            if let f = await extras.upload(name: name, data: jpeg) { editor.insertFile(f) }
        }
        editor.sheetClosed()
    }

    private func uploadFiles(_ urls: [URL]) async {
        guard let extras else { return }
        for url in urls {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            guard size <= NoteFiles.maxBytes else { extras.problem = "The file is larger than 25 MB."; continue }
            guard let data = try? Data(contentsOf: url) else { continue }
            if let f = await extras.upload(name: url.lastPathComponent, data: data) { editor.insertFile(f) }
        }
        editor.sheetClosed()
    }

    /// A tap on an image or a file opens it in Quick Look, on an embedded page opens the page.
    private func openBlock(_ p: NotePara) {
        guard let extras else { return }
        switch p.block {
        case .image(let alt, let src):
            guard let id = NoteFiles.id(fromSrc: src) else { return }
            let name = (alt as NSString).pathExtension.isEmpty ? "image.jpg" : alt
            Task { preview = await extras.localCopy(id: id, name: name) }
        case .attachment(let name):
            guard let id = p.attrs["id"]?.string else { return }
            Task { preview = await extras.localCopy(id: id, name: name) }
        case .embed(let url):
            if let u = URL(string: url), ["http", "https"].contains(u.scheme?.lowercased() ?? "") { openURL(u) }
        default:
            break
        }
    }
}

extension NoteDetailView {
    /// Opens Info: the split view's panel on iPad, a sheet on iPhone.
    func openInfo() {
        guard let info, sizeClass != .compact else { showInfo = true; return }
        guard let extras else { return }
        let document = store.document(noteId)
        info.wrappedValue = NoteInfoPanel(extras: extras, editable: store.tree?.canEdit(noteId) == true && document?.sync.denied == nil)
    }

}

/// What the split view's Info panel shows: the open note's info and whether it may be changed.
struct NoteInfoPanel: Equatable {
    let extras: NoteExtras
    let editable: Bool

    static func == (a: Self, b: Self) -> Bool { a.extras === b.extras && a.editable == b.editable }
}

/// Where the open note stands when it is not simply connected: offline with its copy on the device, or refused.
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
        .groupedList()
        .navigationTitle("Trash")
        .titleMode(.large)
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

#if os(macOS)
/// What the Mac menus act on in the window showing a note: the editor for Format, the note for Note, the panel.
private struct MacNoteFocus: ViewModifier {
    let editor: NoteEditorController?
    let menu: NoteMenuContext?
    let inspector: NotesInspector
    let extras: NoteExtras?

    func body(content: Content) -> some View {
        content
            .focusedSceneValue(\.noteEditor, editor)
            .focusedSceneValue(\.noteMenu, menu)
            .focusedSceneValue(\.notesInspector, inspector)
            .focusedSceneValue(\.noteHistory, extras?.social.canEdit == true ? { [weak extras] in extras?.historyShown = true } : nil)
            // the history over the note (MacPoznamkyHistorie): from the inspector's footer or ⌥⌘Y
            .sheet(isPresented: Binding(get: { extras?.historyShown == true }, set: { extras?.historyShown = $0 })) {
                if let extras { MacNoteHistoryView(social: extras.social) { extras.historyShown = false } }
            }
    }
}
#endif

