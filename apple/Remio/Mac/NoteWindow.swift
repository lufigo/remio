#if os(macOS)
import RemioCore
import SwiftUI

/// A note in a window of its own (MacOkna, D-082): opened by a double click in the list or File › Open in New Window
/// (⌥⌘O). The window holds only its note; data is shared with every other window. One window per note: opening the
/// same note again brings its window forward.
struct NoteWindowRoot: View {
    @Environment(AppModel.self) private var model
    let noteId: String?

    var body: some View {
        if case .signedIn = model.phase, let notes = model.notes, let noteId {
            NoteWindowView(store: notes, initial: noteId)
        } else {
            ContentUnavailableView("No note selected", systemImage: "doc.text")
        }
    }
}

struct NoteWindowView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let store: NotesStore
    let initial: String
    @State private var noteId: String?
    @State private var fresh: String?
    @State private var viewer = UUID().uuidString
    @State private var info: NoteInfoPanel?
    @State private var sharing: ShareTarget?
    @State private var moving: NoteNode?
    @State private var notice: LocalizedStringResource?

    private var shown: String { noteId ?? initial }

    var body: some View {
        let tree = store.tree
        let title = tree?.node(shown)?.title ?? tree?.shared(shown)?.title ?? ""
        NavigationStack {
            if tree == nil || tree?.node(shown) != nil || tree?.shared(shown) != nil {
                NoteDetailView(store: store, noteId: shown, actions: actions, fresh: fresh == shown, info: $info, ownWindow: true)
                    .id(shown)
            } else {
                ContentUnavailableView("This note is gone", systemImage: "doc.text", description: Text("It was deleted or is no longer shared with you."))
            }
        }
        .inspector(isPresented: Binding(get: { info != nil }, set: { if !$0 { info = nil } })) {
            Group {
                if let info {
                    NoteInfoView(extras: info.extras, store: store, editable: info.editable, openNote: { actions.open($0) },
                                 panel: true, close: { self.info = nil })
                }
            }
            .rememberedInspectorWidth("notes.inspector", min: 280, ideal: 320, max: 420)
        }
        // The note's buttons are a bar in the note (NoteDetailView.macBar). An empty spacer keeps the toolbar's height;
        // the title and the place under it are drawn here (MacOkna), as the toolbar's title spans the whole toolbar
        // and would take the bar's clicks. The window keeps its title for the Window menu.
        .toolbar { macInspectorToolbar }
        .toolbar(removing: .title)
        .overlay(alignment: .topLeading) {
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: displayTitle(title)).font(.system(size: 13, weight: .bold)).lineLimit(1)
                if !location.isEmpty { Text(verbatim: location).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1) }
            }
            .padding(.leading, 92).padding(.top, 9)
            .frame(maxWidth: 300, alignment: .leading)
            .ignoresSafeArea(.container, edges: .top)
            .allowsHitTesting(false)
        }
        .navigationTitle(Text(verbatim: displayTitle(title)))
        .navigationSubtitle(Text(verbatim: location))
        .overlay(alignment: .bottom) { UndoBar() }
        .sheet(item: $sharing) { t in NoteShareSheet(store: store, target: t) }
        .sheet(item: $moving) { n in MoveSheet(store: store, node: n) }
        .alert(Text(notice ?? ""), isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("OK", role: .cancel) {}
        }
        .onChange(of: shown, initial: true) { store.show(shown, viewer: viewer) }
        .onDisappear { store.show(nil, viewer: viewer) }
        .task { if store.tree == nil { await store.refresh() } }
        .frame(minWidth: 480, minHeight: 360)
    }

    /// "Projekty · Práce": the folder and collection the note is in, or who shared it.
    private var location: String {
        guard let tree = store.tree else { return "" }
        if let n = tree.node(shown) {
            let c = tree.collection(n.collectionId)?.name ?? ""
            if let p = n.parentId, let f = tree.node(p) { return f.title + " · " + c }
            return c
        }
        if let by = tree.shared(shown)?.sharedBy { return String(localized: "Shared by \(by)") }
        return ""
    }

    private var actions: NoteActions {
        NoteActions(
            ask: { _ in },
            color: { _ in },
            move: { moving = $0 },
            show: { _ in },
            newNote: { collection, parent in
                Task {
                    if let id = await store.create(.note, in: collection, parent: parent, title: "") {
                        fresh = id
                        noteId = id
                    }
                }
            },
            share: { sharing = $0 },
            export: { collection, id, title in
                Task {
                    do throws(APIError) { MacFilePanels.save(try await NoteTransfer.export(store, collection: collection, id: id, title: title)) }
                    catch { notice = NoteTransfer.message(error) }
                }
            },
            importInto: { _ in },
            fromTemplate: { template, parent in
                Task { if let id = await store.fromTemplate(template, parent: parent) { noteId = id } }
            },
            open: { id in noteId = id },
            delete: { n in
                Task {
                    if await store.delete(n) {
                        let msg = String(localized: "Note “\(displayTitle(n.title))” is in the trash")
                        model.offerUndo(msg) { Task { await store.restore(n.id) } }
                        if n.id == shown { dismiss() }
                    }
                }
            },
            deleteCollection: { _ in },
            copyLink: { [model] n in if let u = noteWebLink(model.serverURL, n.id) { copyToClipboard(u.absoluteString) } })
    }
}
#endif
