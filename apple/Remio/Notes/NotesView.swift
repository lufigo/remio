import RemioCore
import SwiftUI
import UniformTypeIdentifiers

/// Where the notes sidebar points (artifact IpadPoznamky): a collection, a folder, the notes shared with me, or the trash.
enum NotesDestination: Hashable {
    case scope(NoteScope)
    case trash
}

/// A name asked for in an alert: new collection or folder, or a rename.
struct NamePrompt: Identifiable {
    let id = UUID()
    let title: LocalizedStringResource
    var initial = ""
    let save: (String) -> Void
}

/// The notes module (D-065): collections and folders, notes of the chosen place newest first, and the note.
/// On iPhone the split view collapses into a stack (IphoneSlozky → IphonePoznamky → IphoneEditor),
/// on iPad it is three columns (IpadPoznamky).
struct NotesView: View {
    @Environment(AppModel.self) private var model
    let store: NotesStore
    @State private var destination: NotesDestination?
    @State private var selectedNote: String?
    /// A note to open once a new destination is shown (a change of destination clears the selection).
    @State private var pendingNote: String?
    /// The note just made with New Note, which opens with the caret in its title.
    @State private var freshNote: String?
    @State private var columns = NavigationSplitViewVisibility.all
    /// Info of the selected note on iPad, a column of its own beside the note.
    @State private var info: NoteInfoPanel?
    @State private var prompt: NamePrompt?
    @State private var promptText = ""
    @State private var coloring: ColorTarget?
    @State private var moving: NoteNode?
    @State private var sharing: ShareTarget?
    @State private var exported: ExportedFile?
    @State private var importing: ImportTarget?
    @State private var notice: LocalizedStringResource?
    /// This window's hold on the note it shows: a note open in another Mac window stays open (D-082).
    @State private var viewer = UUID().uuidString
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        #if os(macOS)
        split.modifier(MacSidebarButton(columns: $columns, hidden: .doubleColumn))
        #else
        iosBody
        #endif
    }

    private var iosBody: some View {
        // Info of the note is a column beside the whole split view: the system inspector inside the note's column sits
        // under the note's toolbar, and on the split view it breaks the list's layout and lies over the note
        HStack(spacing: 0) {
            split
            if let info {
                Divider().ignoresSafeArea()
                NoteInfoView(extras: info.extras, store: store, editable: info.editable, openNote: { actions.open($0) },
                             panel: true, close: { self.info = nil })
                    .frame(width: 340)
                    .transition(.move(edge: .trailing))
            }
        }
        .animation(reduceMotion ? nil : .default, value: info != nil)
    }

    @ViewBuilder private var detailColumn: some View {
        if let id = selectedNote, let tree = store.tree, tree.node(id) != nil || tree.shared(id) != nil {
            NoteDetailView(store: store, noteId: id, actions: actions, fresh: freshNote == id, info: $info)
        } else {
            ContentUnavailableView("No note selected", systemImage: "doc.text", description: Text("Pick a note to read it."))
        }
    }

    private var split: some View {
        NavigationSplitView(columnVisibility: $columns) {
            NotesSidebar(store: store, destination: $destination, actions: actions)
                .navigationSplitViewColumnWidth(min: 250, ideal: 280, max: 340)
                #if os(macOS)
                .macSidebarButton(columns: $columns, hidden: .doubleColumn)
                .rememberedColumnWidth("notes.sidebar", min: 250, ideal: 280, max: 340)
                .background(MacSplitWidths(widths: [ColumnWidth.saved("notes.sidebar", 280, 250...340),
                                                    ColumnWidth.saved("notes.list", 320, 300...600)]))
                #endif
        } content: {
            switch destination {
            case .scope(let scope)?:
                NoteListView(store: store, scope: scope, selection: $selectedNote, actions: actions)
                    .rememberedColumnWidth("notes.list", min: 300, ideal: 320, max: 600)
            case .trash?:
                NotesTrashView(store: store).rememberedColumnWidth("notes.list", min: 300, ideal: 360, max: 600)
            case nil:
                ContentUnavailableView("Choose a collection", systemImage: "folder")
            }
        } detail: {
            #if os(macOS)
            // Information is the note column's inspector, a full-height column of its own on the right with no
            // toolbar over it (MacPoznamky), as the task inspector in Tasks
            detailColumn
                // the note's buttons are a bar in its column (NoteDetailView.macBar); an empty spacer keeps the
                // window's toolbar, without which the title bar would shrink and the columns' titles move up
                .toolbar { macInspectorToolbar }
                .inspector(isPresented: Binding(get: { info != nil }, set: { if !$0 { info = nil } })) {
                    Group {
                        if let info {
                            NoteInfoView(extras: info.extras, store: store, editable: info.editable, openNote: { actions.open($0) },
                                         panel: true, close: { self.info = nil })
                        }
                    }
                    .rememberedInspectorWidth("notes.inspector", min: 280, ideal: 300, max: 420)
                }
            #else
            detailColumn
            #endif
        }
        // The selected note's document stays open while it is selected and this module is on screen.
        .onChange(of: selectedNote, initial: true) {
            store.show(selectedNote, viewer: viewer)
            if let selectedNote { model.opened(.note(selectedNote)) }
            if selectedNote == nil { info = nil } // another note: the open panel follows it (NoteDetailView)
            if freshNote != selectedNote, pendingNote != freshNote { freshNote = nil }
        }
        .onAppear { store.show(selectedNote, viewer: viewer); openRequested() }
        // a note or folder found by Search Everywhere (⌘K)
        .onChange(of: model.noteToOpen) { openRequested() }
        .onChange(of: store.tree == nil) { openRequested() }
        .onDisappear { store.show(nil, viewer: viewer) }
        .hidesOverlaySidebar(on: destination, columns: $columns)
        .onChange(of: destination) {
            selectedNote = pendingNote
            pendingNote = nil
        }
        // A note deleted here or by someone else clears the selection, so the iPhone stack pops back to the list.
        .onChange(of: store.tree) { _, tree in
            if let id = selectedNote, tree?.node(id) == nil && tree?.shared(id) == nil { selectedNote = nil }
            if case .scope(.folder(let f))? = destination, tree?.node(f) == nil { destination = firstDestination(tree) }
            if case .scope(.collection(let c))? = destination, tree?.collection(c) == nil { destination = firstDestination(tree) }
            if destination == nil && sizeClass != .compact { destination = firstDestination(tree) }
        }
        .task {
            await store.refresh()
            if destination == nil && sizeClass != .compact { destination = firstDestination(store.tree) }
            await store.runLive()
        }
        // Above the pencil in the iPhone bottom bar.
        .overlay(alignment: .bottom) { UndoBar().padding(.bottom, sizeClass == .compact ? 64 : 0) }
        .alert(Text(prompt?.title ?? "Name"), isPresented: Binding(get: { prompt != nil }, set: { if !$0 { prompt = nil } })) {
            TextField("Name", text: $promptText)
            Button("Cancel", role: .cancel) { prompt = nil }
            Button("Save") {
                let p = prompt
                prompt = nil
                p?.save(promptText)
            }
            .disabled(promptText.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        // Without a tree the sidebar itself says the server cannot be reached.
        .alert(Text(errorTitle), isPresented: Binding(get: { store.error != nil && !(store.error == "network" && store.tree == nil) },
                                                      set: { if !$0 { store.clearError() } })) {
            Button("OK") { store.clearError() }
        } message: {
            Text(errorMessage(store.error))
        }
        .sheet(item: $coloring) { target in
            ColorPickerSheet(current: target.current) { color in
                Task {
                    switch target.kind {
                    case .collection(let c): await store.recolorCollection(c, color)
                    case .node(let n): await store.recolor(n, color)
                    }
                }
            }
        }
        .sheet(item: $moving) { n in MoveSheet(store: store, node: n) }
        .sheet(item: $sharing) { t in NoteShareSheet(store: store, target: t) }
        #if os(iOS)
        .sheet(item: $exported) { f in ActivityView(items: [f.url]).ignoresSafeArea() }
        // a document picker of its own: a second `fileImporter` here would lose to the one of the open note's editor
        .sheet(item: $importing) { target in
            DocumentPicker(types: [.zip, UTType(filenameExtension: "md") ?? .plainText, .plainText]) { url in
                importing = nil
                if let url { Task { await importFile(url, into: target) } }
            }
            .ignoresSafeArea()
        }
        #else
        // the Mac saves an export where the user says and opens an import from a panel (MacPoznamkyMenu)
        .onChange(of: exported?.id) {
            guard let f = exported else { return }
            exported = nil
            MacFilePanels.save(f.url)
        }
        .onChange(of: importing?.id) {
            guard let target = importing else { return }
            importing = nil
            if let url = MacFilePanels.open([.zip, UTType(filenameExtension: "md") ?? .plainText, .plainText]) {
                Task { await importFile(url, into: target) }
            }
        }
        #endif
        .alert(Text(notice ?? ""), isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("OK", role: .cancel) {}
        }
        .onChange(of: prompt?.id) { promptText = prompt?.initial ?? "" }
    }

    /// Reads the chosen Markdown file or ZIP and imports it into the collection or folder.
    private func importFile(_ url: URL, into target: ImportTarget) async {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        guard size <= 64 * 1024 * 1024, let data = try? Data(contentsOf: url) else { notice = "That is too much to import at once."; return }
        store.clearError()
        if let r = await store.importMarkdown(into: target.collectionId, parent: target.parentId, name: url.lastPathComponent, data: data) {
            notice = "Imported \(r.notes) notes."
        } else if let code = store.error {
            store.clearError()
            notice = NoteTransfer.message(code == "network" ? .network("") : .server(status: 0, code: code))
        }
    }

    private var errorTitle: LocalizedStringResource { store.error == "network" ? "No connection" : "Not saved" }

    private func firstDestination(_ tree: NoteTree?) -> NotesDestination? {
        tree?.collections.first.map { .scope(.collection($0.id)) }
    }

    /// Everything the rows and menus can do, in one place so the sidebar, list and detail behave the same.
    private var actions: NoteActions {
        NoteActions(
            ask: { prompt = $0 },
            color: { coloring = $0 },
            move: { moving = $0 },
            show: { destination = $0 },
            // Like Apple Notes (IphoneKlavesnice): a new note opens at once, its first line becomes the title.
            newNote: { collection, parent in
                Task {
                    if let id = await store.create(.note, in: collection, parent: parent, title: "") {
                        freshNote = id
                        let place = NotesDestination.scope(parent.map { .folder($0) } ?? .collection(collection))
                        if destination == nil {
                            pendingNote = id
                            destination = place
                        } else {
                            selectedNote = id
                        }
                    }
                }
            },
            share: { sharing = $0 },
            export: { collection, id, title in
                Task {
                    do throws(APIError) { exported = ExportedFile(url: try await NoteTransfer.export(store, collection: collection, id: id, title: title)) }
                    catch { notice = NoteTransfer.message(error) }
                }
            },
            importInto: { importing = $0 },
            fromTemplate: { template, parent in
                Task {
                    if let id = await store.fromTemplate(template, parent: parent) {
                        let place = NotesDestination.scope(parent.map { .folder($0) } ?? .collection(template.collectionId))
                        if destination == place { selectedNote = id } else { pendingNote = id; destination = place }
                    }
                }
            },
            open: { id in
                guard let tree = store.tree else { return }
                let place: NotesDestination
                if let n = tree.node(id) { place = .scope(n.parentId.map { .folder($0) } ?? .collection(n.collectionId)) }
                else if tree.shared(id) != nil { place = .scope(.shared) }
                else { return }
                if destination == place { selectedNote = id } else { pendingNote = id; destination = place }
            },
            delete: { n in
                if selectedNote == n.id { selectedNote = nil }
                Task {
                    if await store.delete(n) {
                        let name = n.isNote ? displayTitle(n.title) : n.title
                        let msg = n.isNote ? String(localized: "Note “\(name)” is in the trash")
                                           : String(localized: "Folder “\(name)” is in the trash")
                        model.offerUndo(msg) { Task { await store.restore(n.id) } }
                    }
                }
            },
            deleteCollection: { c in
                Task {
                    if await store.deleteCollection(c) {
                        model.offerUndo(String(localized: "Collection “\(c.name)” is in the trash")) { Task { await store.restoreCollection(c.id) } }
                    }
                }
            },
            copyLink: { [model] n in if let u = noteWebLink(model.serverURL, n.id) { copyToClipboard(u.absoluteString) } })
    }

    /// Shows what Search Everywhere asked for: a folder as the list, a note in its place. Waits for the tree.
    private func openRequested() {
        guard let id = model.noteToOpen, let tree = store.tree else { return }
        model.noteToOpen = nil
        let place: NotesDestination
        if let n = tree.node(id), !n.isNote {
            destination = .scope(.folder(id))
            return
        } else if let n = tree.node(id) {
            place = .scope(n.parentId.map { .folder($0) } ?? .collection(n.collectionId))
        } else if tree.shared(id) != nil {
            place = .scope(.shared)
        } else { return }
        if destination == place { selectedNote = id } else { pendingNote = id; destination = place }
    }
}

struct ColorTarget: Identifiable {
    enum Kind { case collection(NoteCollection), node(NoteNode) }
    let kind: Kind
    var id: String { switch kind { case .collection(let c): "c" + c.id; case .node(let n): n.id } }
    var current: String? { switch kind { case .collection(let c): c.color; case .node(let n): n.color } }
}

struct NoteActions {
    var ask: (NamePrompt) -> Void
    var color: (ColorTarget) -> Void
    var move: (NoteNode) -> Void
    var show: (NotesDestination) -> Void
    var newNote: (_ collection: String, _ parent: String?) -> Void
    var share: (ShareTarget) -> Void
    /// Markdown of a note (`false`) or a collection (`true`) to the share sheet.
    var export: (_ collection: Bool, _ id: String, _ title: String) -> Void
    var importInto: (ImportTarget) -> Void
    /// A new note from a template into a folder (nil: the top of the template's collection), then opened.
    var fromTemplate: (NoteNode, String?) -> Void
    /// Opens a note by id (a link in a note, a backlink): its place in the sidebar, then the note.
    var open: (String) -> Void
    var delete: (NoteNode) -> Void
    var deleteCollection: (NoteCollection) -> Void
    /// The note's address on the web (`#/notes/<id>`) to the clipboard; it opens only for those who may read it.
    var copyLink: ((NoteNode) -> Void)? = nil
}

/// The web address of a note on this server, nil without a server.
func noteWebLink(_ server: URL?, _ id: String) -> URL? {
    server.flatMap { URL(string: "#/notes/" + id, relativeTo: $0)?.absoluteURL }
}

/// A plain string to the clipboard (a note's address).
func copyToClipboard(_ s: String) {
    #if os(iOS)
    UIPasteboard.general.string = s
    #else
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(s, forType: .string)
    #endif
}

/// Error codes of the notes API in words (the server's codes, D-061).
func errorMessage(_ code: String?) -> LocalizedStringResource {
    switch code {
    case "network": "The server cannot be reached. Changes to collections, folders and notes need a connection."
    case "forbidden": "You can only read this collection."
    case "cycle": "A folder cannot go inside itself."
    case "parent_trashed": "Restore the folder or collection it was in first."
    case "trashed": "It is in the trash. Restore it first."
    case "too_large": "There is too much in it to copy at once (500 items at most)."
    case "bad_parent": "That place no longer exists."
    default: "The server refused the change. Try again."
    }
}

/// A note without a title shows as "New Note", like Apple Notes.
func displayTitle(_ title: String) -> String {
    title.trimmingCharacters(in: .whitespaces).isEmpty ? String(localized: "New Note") : title
}

/// The place a new note goes from the folders screen: the first collection the user may write to.
func defaultNotePlace(_ tree: NoteTree?) -> String? { tree?.collections.first { $0.canEdit }?.id }

// MARK: sidebar

/// Collections and folders (artifact IphoneSlozky, IpadPoznamky): shared with me on top, then collections with their
/// folder tree, the trash on its own at the bottom.
struct NotesSidebar: View {
    let store: NotesStore
    @Binding var destination: NotesDestination?
    let actions: NoteActions
    /// Collections folded away and folders opened; collections start open, folders closed (as in the artifact).
    @State private var folded: Set<String> = []
    @State private var opened: Set<String> = []
    @Environment(\.horizontalSizeClass) private var sizeClass

    private var compact: Bool { sizeClass == .compact }

    var body: some View {
        List(selection: $destination) {
            if let tree = store.tree {
                // always there, as in the design (IpadPoznamky, MacPoznamky), so the places do not jump around
                Section {
                    NavigationLink(value: NotesDestination.scope(.mentions)) {
                        TreeRow(title: Text("Mentions"), symbol: "at", color: Color(hex: "#0066cc"), badge: compact,
                                count: store.mentions.count)
                    }
                    NavigationLink(value: NotesDestination.scope(.shared)) {
                        TreeRow(title: Text("Shared with Me"), symbol: "person.2.fill", color: Color(hex: "#0066cc"), badge: compact,
                                count: tree.data.shared.count)
                    }
                }
                Section("Collections") {
                    ForEach(tree.collections) { c in
                        let open = !folded.contains(c.id)
                        NavigationLink(value: NotesDestination.scope(.collection(c.id))) {
                            TreeRow(title: Text(verbatim: c.name), symbol: "folder.fill", color: Color(hex: c.color), badge: compact,
                                    count: tree.noteCount(.collection(c.id)),
                                    disclosure: tree.folders(c.id, nil).isEmpty ? nil : open,
                                    toggle: { toggle(&folded, c.id) })
                        }
                        .contextMenu { collectionMenu(c) }
                        if open { folderRows(tree, c.id, nil, depth: 1) }
                    }
                    if tree.collections.isEmpty {
                        Text("No collections yet").foregroundStyle(.secondary)
                    }
                }
                Section {
                    NavigationLink(value: NotesDestination.trash) {
                        TreeRow(title: Text("Trash"), symbol: "trash.fill", color: Color(hex: "#6b7785"), badge: compact, count: store.trash.count)
                    }
                }
            }
        }
        .overlay {
            if store.tree == nil {
                if store.error == nil { ProgressView() } else {
                    ContentUnavailableView {
                        Label("Notes are not available", systemImage: "wifi.slash")
                    } description: {
                        Text(errorMessage(store.error))
                    } actions: {
                        Button("Try Again") { store.clearError(); Task { await store.refresh() } }
                    }
                }
            }
        }
        .appSwitcher(title: "Notes")
        #if os(macOS)
        // like Tasks on the Mac (MacPoznamky): the sidebar ends with the sync state and + for a collection or folder
        .safeAreaInset(edge: .bottom) {
            HStack {
                syncStatus
                Spacer()
                newFolderMenu
                    .labelStyle(.iconOnly)
                    .menuStyle(.borderlessButton)
                    .menuIndicator(.hidden)
                    .fixedSize()
                    .frame(minWidth: 28, minHeight: 24).contentShape(.rect)
                    .help(Text("New Folder"))
                MacAccountAvatar()
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
        }
        #else
        .toolbar {
            ToolbarItem(placement: .trailingBar) { newFolderMenu }
            if compact, let place = defaultNotePlace(store.tree) {
                ToolbarItemGroup(placement: .bottom) {
                    Spacer()
                    Button { actions.newNote(place, nil) } label: { Label("New Note", systemImage: "square.and.pencil") }
                }
            }
            // the same status as in Tasks: plain text in the bottom bar, not a Liquid Glass button
            if #available(iOS 26, macOS 26, *) {
                ToolbarItem(placement: .status) { syncStatus }.sharedBackgroundVisibility(.hidden)
            } else {
                ToolbarItem(placement: .status) { syncStatus }
            }
        }
        #endif
        .refreshable { await store.refresh() }
    }

    /// Offline when the tree or the open note cannot reach the server, syncing while either is on its way.
    private var syncStatus: some View {
        let note = store.openNote?.sync
        let offline = store.offline || (note.map { !$0.synced && $0.dirty } ?? false)
        let state: SyncState = offline ? .offline : store.refreshing || note?.saving == true ? .syncing : .idle
        return SyncStatusLabel(state: state, pending: 0).font(.caption)
    }

    private func toggle(_ set: inout Set<String>, _ id: String) {
        if set.contains(id) { set.remove(id) } else { set.insert(id) }
    }

    private func folderRows(_ tree: NoteTree, _ collectionId: String, _ parent: String?, depth: Int) -> AnyView {
        AnyView(ForEach(tree.folders(collectionId, parent)) { f in
            let open = opened.contains(f.id)
            NavigationLink(value: NotesDestination.scope(.folder(f.id))) {
                TreeRow(title: Text(verbatim: f.title), symbol: "folder", color: f.color.map { Color(hex: $0) } ?? .secondary, badge: false,
                        count: tree.noteCount(.folder(f.id)),
                        disclosure: tree.folders(collectionId, f.id).isEmpty ? nil : open,
                        toggle: { toggle(&opened, f.id) }, depth: depth)
            }
            .contextMenu { NodeMenu(node: f, store: store, actions: actions) }
            if open { folderRows(tree, collectionId, f.id, depth: depth + 1) }
        })
    }

    /// "New folder" at the top right (IphoneSlozky); a collection is a folder at the top, so it is here too.
    private var newFolderMenu: some View {
        Menu {
            Button("New Collection", systemImage: "folder.badge.plus") {
                actions.ask(NamePrompt(title: "New Collection") { name in
                    Task { if let id = await store.createCollection(name: name) { actions.show(.scope(.collection(id))) } }
                })
            }
            let writable = store.tree?.collections.filter(\.canEdit) ?? []
            if !writable.isEmpty {
                Section("New Folder") {
                    ForEach(writable) { c in
                        Button { askFolder(in: c.id, parent: nil) } label: { Text(verbatim: c.name) }
                    }
                }
            }
        } label: {
            Label("New Folder", systemImage: "folder.badge.plus")
        }
        .disabled(store.tree == nil)
    }

    private func askFolder(in collection: String, parent: String?) {
        actions.ask(NamePrompt(title: "New Folder") { name in Task { await store.create(.folder, in: collection, parent: parent, title: name) } })
    }

    @ViewBuilder private func collectionMenu(_ c: NoteCollection) -> some View {
        CollectionMenu(collection: c, store: store, actions: actions)
    }
}

/// A row of the collection tree: a disclosure arrow on the left as in IpadPoznamky, the icon (a colour badge on
/// iPhone as in IphoneSlozky), the name and the number of notes.
struct TreeRow: View {
    let title: Text
    let symbol: String
    let color: Color
    let badge: Bool
    let count: Int
    var disclosure: Bool? = nil
    var toggle: () -> Void = {}
    var depth = 0
    @ScaledMetric(relativeTo: .body) private var icon: CGFloat = 28
    #if os(macOS)
    /// Places with nothing to open (Mentions, Shared with Me, Trash) start at the edge, not under the arrow.
    private static let flushTop = true
    private static let disclosureHeight: CGFloat = 20
    #else
    private static let flushTop = false
    private static let disclosureHeight: CGFloat = 28
    #endif

    var body: some View {
        HStack(spacing: 10) {
            if let open = disclosure {
                Button(action: toggle) {
                    Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(Color.secondary)
                        .rotationEffect(.degrees(open ? 90 : 0))
                        // the arrow is small: its click area is 4 points larger all round than the place it takes
                        .frame(width: 26, height: Self.disclosureHeight + 8).contentShape(.rect)
                        .padding(.horizontal, -4).padding(.vertical, -4)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(open ? Text("Collapse") : Text("Expand"))
            } else if depth > 0 || (!badge && !Self.flushTop) {
                Color.clear.frame(width: 18, height: 1)
            }
            if badge {
                Image(systemName: symbol)
                    .font(.system(size: icon * 0.46, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: icon, height: icon)
                    .background(color, in: .rect(cornerRadius: icon * 0.26))
                    .accessibilityHidden(true)
            } else {
                Image(systemName: symbol).foregroundStyle(color).frame(width: 24).accessibilityHidden(true)
            }
            title.lineLimit(1)
            Spacer()
            Text(count, format: .number).foregroundStyle(.secondary).monospacedDigit()
        }
        .padding(.leading, CGFloat(depth) * 18)
    }
}

/// The menu of a collection (long press, or "…" above its notes).
struct CollectionMenu: View {
    let collection: NoteCollection
    let store: NotesStore
    let actions: NoteActions

    var body: some View {
        let c = collection
        if c.canEdit {
            Button("New Note", systemImage: "square.and.pencil") { actions.newNote(c.id, nil) }
            Button("New Folder", systemImage: "folder.badge.plus") {
                actions.ask(NamePrompt(title: "New Folder") { name in Task { await store.create(.folder, in: c.id, parent: nil, title: name) } })
            }
        }
        Divider()
        Button("Share Collection…", systemImage: "person.crop.circle.badge.plus") { actions.share(.collection(c)) }
        if c.canEdit { Button("Import Markdown…", systemImage: "square.and.arrow.down") { actions.importInto(ImportTarget(collectionId: c.id, parentId: nil)) } }
        Button("Export as Markdown", systemImage: "square.and.arrow.up") { actions.export(true, c.id, c.name) }
        if c.isOwner {
            Divider()
            Button("Rename", systemImage: "pencil") {
                actions.ask(NamePrompt(title: "Rename Collection", initial: c.name) { name in Task { await store.renameCollection(c, to: name) } })
            }
            Button("Colour", systemImage: "paintpalette") { actions.color(ColorTarget(kind: .collection(c))) }
            Divider()
            Button("Delete Collection", systemImage: "trash", role: .destructive) { actions.deleteCollection(c) }
        }
    }
}

/// The menu of a folder or note (long press, artifact IpadPoznamkyMenu, IphoneMenu). A note's title is its first line,
/// so notes have no Rename. Editing needs write access to the collection; a reader can still export.
struct NodeMenu: View {
    let node: NoteNode
    let store: NotesStore
    let actions: NoteActions
    /// The Mac's Note menu shows the shortcuts of the design (MacPoznamkyMenu).
    var shortcuts = false

    var body: some View {
        if store.tree?.canEdit(node.id) == true {
            if shortcuts { full } else { short }
        } else {
            exportButton
        }
    }

    /// The Note menu in the menu bar: everything, with its shortcuts (MacPoznamkyMenu).
    @ViewBuilder private var full: some View {
        if !node.isNote {
            newNote
            newFolder
            Divider()
            rename
            colour
            importButton
        }
        if node.isNote {
            fromTemplate
            share
            templateToggle
        }
        duplicate
        moveTo
        copyLink
        exportButton
        Divider()
        delete
    }

    /// A context menu: what is done often first, the rest under More, so there are a few choices to read (Hick).
    @ViewBuilder private var short: some View {
        if node.isNote {
            fromTemplate
            share
            copyLink
            duplicate
            moveTo
            Menu("More", systemImage: "ellipsis.circle") {
                templateToggle
                exportButton
            }
        } else {
            newNote
            newFolder
            Divider()
            rename
            moveTo
            Menu("More", systemImage: "ellipsis.circle") {
                colour
                duplicate
                importButton
                exportButton
            }
        }
        Divider()
        delete
    }

    private var newNote: some View {
        Button("New Note", systemImage: "square.and.pencil") { actions.newNote(node.collectionId, node.id) }
    }

    private var newFolder: some View {
        Button("New Folder", systemImage: "folder.badge.plus") {
            actions.ask(NamePrompt(title: "New Folder") { name in Task { await store.create(.folder, in: node.collectionId, parent: node.id, title: name) } })
        }
    }

    private var rename: some View {
        Button("Rename", systemImage: "pencil") {
            actions.ask(NamePrompt(title: "Rename Folder", initial: node.title) { t in Task { await store.rename(node, to: t) } })
        }
    }

    private var colour: some View {
        Button("Colour", systemImage: "paintpalette") { actions.color(ColorTarget(kind: .node(node))) }
    }

    private var importButton: some View {
        Button("Import Markdown…", systemImage: "square.and.arrow.down") { actions.importInto(ImportTarget(collectionId: node.collectionId, parentId: node.id)) }
    }

    @ViewBuilder private var fromTemplate: some View {
        if node.template {
            Button("New Note from Template", systemImage: "doc.badge.plus") { actions.fromTemplate(node, node.parentId) }
        }
    }

    private var share: some View {
        Button("Share…", systemImage: "person.crop.circle.badge.plus") { actions.share(.note(node)) }
    }

    private var templateToggle: some View {
        Toggle(isOn: Binding(get: { node.template }, set: { on in Task { await store.setTemplate(node, on) } })) {
            Label("Template", systemImage: "doc.on.doc")
        }
    }

    private var duplicate: some View {
        Button("Duplicate", systemImage: "plus.square.on.square") {
            Task { await store.duplicate(node, title: String(localized: "\(displayTitle(node.title)) copy")) }
        }
        .keyboardShortcut(shortcuts ? KeyboardShortcut("d") : nil)
    }

    private var moveTo: some View {
        Button("Move To…", systemImage: "folder") { actions.move(node) }
    }

    @ViewBuilder private var copyLink: some View {
        if node.isNote, let copy = actions.copyLink {
            Button("Copy Link to Note", systemImage: "link") { copy(node) }
                .keyboardShortcut(shortcuts ? KeyboardShortcut("l", modifiers: [.command, .option]) : nil)
        }
    }

    /// A folder exports with everything in it, as a ZIP.
    private var exportButton: some View {
        Button("Export as Markdown", systemImage: "square.and.arrow.up") { actions.export(false, node.id, displayTitle(node.title)) }
            .keyboardShortcut(shortcuts ? KeyboardShortcut("e", modifiers: [.command, .shift]) : nil)
    }

    private var delete: some View {
        Button("Delete", systemImage: "trash", role: .destructive) { actions.delete(node) }
    }
}

// MARK: sheets

struct ColorPickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let current: String?
    let save: (String?) -> Void

    var body: some View { content.macSheet() }

    private var content: some View {
        NavigationStack {
            Form {
                Section {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 14) {
                        ForEach(listColors, id: \.self) { c in
                            Button { save(c); dismiss() } label: {
                                Circle().fill(Color(hex: c)).frame(width: 40, height: 40)
                                    .overlay { if c == current { Image(systemName: "checkmark").font(.headline).foregroundStyle(.white) } }
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(Text(colorName(c)))
                            .accessibilityAddTraits(c == current ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, 6)
                }
                Section { Button("No Colour") { save(nil); dismiss() } }
            }
            .navigationTitle("Colour")
            .titleMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium])
    }
}

/// "Move to…" (artifact PoznamkyPresunout): the tree of places it may go, the current one marked.
struct MoveSheet: View {
    @Environment(\.dismiss) private var dismiss
    let store: NotesStore
    let node: NoteNode

    var body: some View { content.macSheet() }

    private var content: some View {
        NavigationStack {
            List {
                ForEach(store.tree?.moveTargets(for: node) ?? []) { t in
                    Button {
                        Task { await store.move(node, to: t) }
                        dismiss()
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: "folder").foregroundStyle(.secondary).accessibilityHidden(true)
                            Text(verbatim: t.title).fontWeight(t.depth == 0 ? .semibold : .regular)
                            Spacer()
                            if t.current { Text("Here now").font(.caption).foregroundStyle(.secondary) }
                        }
                        .padding(.leading, CGFloat(t.depth) * 18)
                    }
                    .disabled(t.current)
                    .foregroundStyle(.primary)
                }
            }
            .navigationTitle("Move To")
            .titleMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}
