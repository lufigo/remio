import RemioCore
import SwiftUI

/// Comments and saved versions of the open note (stage 2, step 6; IpadPoznamkyInfo: Komentáře, Historie). Comments
/// made here have no anchor in the text, as on Android; threads anchored on the web show the text they quote.
@MainActor @Observable
final class NoteSocial {
    let noteId: String
    private(set) var threads: [NoteThread] = []
    private(set) var commentsLoaded = false
    /// nil until loaded; readers never get them (earlier states may hold what was removed before sharing).
    private(set) var versions: [NoteVersion]?
    var problem: LocalizedStringResource?

    @ObservationIgnored private let store: NotesStore

    init(store: NotesStore, noteId: String) {
        self.store = store
        self.noteId = noteId
    }

    private var collection: NoteCollection? { store.tree?.node(noteId).flatMap { store.tree?.collection($0.collectionId) } }
    var canEdit: Bool { store.tree?.canEdit(noteId) == true }

    /// The author deletes their own comments, the collection's owner any.
    func canDelete(_ c: NoteComment) -> Bool { c.authorId == store.meId || collection?.isOwner == true }
    /// The author or anyone who may edit the note resolves a thread.
    func canResolve(_ c: NoteComment) -> Bool { c.authorId == store.meId || canEdit }

    func loadComments() async {
        guard let cs = try? await store.service.noteComments(noteId) else { return }
        threads = NoteThread.build(cs)
        commentsLoaded = true
    }

    func loadVersions() async {
        guard canEdit, let v = try? await store.service.noteVersions(noteId) else { return }
        versions = v
    }

    @discardableResult
    func comment(_ body: String, replyTo: String?) async -> Bool {
        let b = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !b.isEmpty else { return false }
        let ok = await run { () async throws(APIError) in
            try await store.service.addNoteComment(noteId, id: Uuid7.generate(), parentId: replyTo, body: String(b.prefix(4000)))
        }
        await loadComments()
        return ok
    }

    func resolve(_ c: NoteComment, _ on: Bool) async {
        await run { () async throws(APIError) in try await store.service.resolveNoteComment(c.id, on) }
        await loadComments()
    }

    func delete(_ c: NoteComment) async {
        await run { () async throws(APIError) in try await store.service.deleteNoteComment(c.id) }
        await loadComments()
    }

    func saveVersion() async {
        await run { () async throws(APIError) in try await store.service.saveNoteVersion(noteId) }
        await loadVersions()
    }

    func text(of v: NoteVersion) async -> String? {
        guard let d = try? await store.service.noteVersion(v.id) else { problem = Self.message("error"); return nil }
        return NoteVersionText.text(d.doc)
    }

    /// The note's content becomes the version's; the state it replaces is kept as a version of its own.
    func restore(_ v: NoteVersion) async -> Bool {
        let ok = await run { () async throws(APIError) in try await store.service.restoreNoteVersion(v.id) }
        await loadVersions()
        return ok
    }

    @discardableResult
    private func run(_ block: () async throws(APIError) -> Void) async -> Bool {
        do { try await block(); return true } catch {
            if case .network = error { problem = Self.message("network") } else { problem = Self.message(error.code) }
            return false
        }
    }

    static func message(_ code: String?) -> LocalizedStringResource {
        switch code {
        case "network": "The server cannot be reached. Try again with a connection."
        case "limit": "This note already has 50 versions saved by hand. Older automatic versions are kept as well."
        case "empty": "There is nothing saved in this note yet."
        case "forbidden": "You can only read this note."
        default: "The server refused the change. Try again."
        }
    }
}

// MARK: comments

/// The comments section of the note's information (IpadPoznamkyInfo): threads, replies, resolve and delete.
struct NoteCommentsSection: View {
    let social: NoteSocial
    @State private var draft = ""
    @State private var replyTo: NoteThread?
    @State private var showResolved = false
    @FocusState private var focused: Bool

    var body: some View {
        Section {
            let open = social.threads.filter { !$0.root.isResolved }
            let resolved = social.threads.filter(\.root.isResolved)
            ForEach(open) { t in thread(t) }
            if !resolved.isEmpty {
                DisclosureGroup(isExpanded: $showResolved) {
                    ForEach(resolved) { t in thread(t) }
                } label: {
                    Text("Resolved (\(resolved.count))").foregroundStyle(.secondary)
                }
            }
            if social.commentsLoaded && social.threads.isEmpty {
                Text("No comments yet").foregroundStyle(.secondary)
            }
            HStack(alignment: .firstTextBaseline) {
                TextField(replyTo.map { String(localized: "Reply to \($0.root.author ?? "?")…") } ?? String(localized: "Add a comment…"),
                          text: $draft, axis: .vertical)
                    .lineLimit(1...5)
                    .focused($focused)
                    .submitLabel(.send)
                    // a vertical field turns Return into a newline: the Send key sends instead
                    .onChange(of: draft) { _, new in
                        guard new.hasSuffix("\n") else { return }
                        draft.removeLast()
                        send()
                    }
                if replyTo != nil {
                    Button { replyTo = nil } label: { Label("Cancel Reply", systemImage: "xmark.circle.fill") }
                        .labelStyle(.iconOnly).foregroundStyle(.secondary).buttonStyle(.plain)
                }
                Button(action: send) { Label("Send", systemImage: "arrow.up.circle.fill") }
                    .labelStyle(.iconOnly).font(.title3).buttonStyle(.plain).foregroundStyle(.tint)
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        } header: {
            Text("Comments")
        }
        .task { await social.loadComments() }
    }

    private func send() {
        let text = draft, parent = replyTo?.id
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        Task {
            if await social.comment(text, replyTo: parent) {
                draft = ""
                replyTo = nil
            }
        }
    }

    @ViewBuilder private func thread(_ t: NoteThread) -> some View {
        CommentRow(comment: t.root, reply: false)
            .contextMenu { menu(t.root, thread: t) }
            .swipeActions(edge: .leading) {
                if !t.root.isResolved { Button("Reply", systemImage: "arrowshape.turn.up.left") { reply(t) }.tint(.blue) }
            }
            .swipeActions { swipe(t.root) }
        ForEach(t.replies) { r in
            CommentRow(comment: r, reply: true)
                .contextMenu { menu(r, thread: t) }
                .swipeActions { swipe(r) }
        }
    }

    private func reply(_ t: NoteThread) {
        replyTo = t
        focused = true
    }

    @ViewBuilder private func menu(_ c: NoteComment, thread t: NoteThread) -> some View {
        if !t.root.isResolved { Button("Reply", systemImage: "arrowshape.turn.up.left") { reply(t) } }
        if c.parentId == nil && social.canResolve(c) {
            if c.isResolved { Button("Reopen", systemImage: "arrow.uturn.backward") { Task { await social.resolve(c, false) } } }
            else { Button("Resolve", systemImage: "checkmark.circle") { Task { await social.resolve(c, true) } } }
        }
        if social.canDelete(c) {
            Button("Delete", systemImage: "trash", role: .destructive) { Task { await social.delete(c) } }
        }
    }

    @ViewBuilder private func swipe(_ c: NoteComment) -> some View {
        if social.canDelete(c) { Button("Delete", systemImage: "trash", role: .destructive) { Task { await social.delete(c) } } }
        if c.parentId == nil && social.canResolve(c) && !c.isResolved {
            Button("Resolve", systemImage: "checkmark.circle") { Task { await social.resolve(c, true) } }.tint(.green)
        }
    }
}

private struct CommentRow: View {
    let comment: NoteComment
    let reply: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            PeerAvatar(name: comment.author ?? "?", color: NotePalette.color(for: comment.authorId ?? ""), size: reply ? 22 : 28)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Text(verbatim: comment.author ?? "?").font(.subheadline.weight(.semibold))
                    if let d = NoteDates.parse(comment.createdAt) {
                        Text(verbatim: "· " + d.formatted(.relative(presentation: .named))).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                if let q = comment.quote, !q.isEmpty {
                    Text(verbatim: q).font(.footnote).italic().foregroundStyle(.secondary).lineLimit(2)
                        .padding(.leading, 8).overlay(alignment: .leading) { Rectangle().fill(.quaternary).frame(width: 2) }
                }
                Text(verbatim: comment.body).font(.body)
            }
        }
        .padding(.leading, reply ? 24 : 0)
        .opacity(comment.isResolved ? 0.6 : 1)
        .accessibilityElement(children: .combine)
    }
}

// MARK: history

/// Saved versions of a note, newest first (PoznamkyHistorie): open one to read it and restore it.
struct NoteHistoryView: View {
    let social: NoteSocial

    var body: some View {
        List {
            if let versions = social.versions {
                if versions.isEmpty { Text("No saved versions yet").foregroundStyle(.secondary) }
                ForEach(versions) { v in
                    NavigationLink { NoteVersionView(social: social, version: v) } label: { VersionRow(version: v) }
                }
            }
        }
        .navigationTitle("History")
        .titleMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { Task { await social.saveVersion() } } label: { Label("Save Version", systemImage: "square.and.arrow.down") }
            }
        }
        .overlay { if social.versions == nil { ProgressView() } }
        .refreshable { await social.loadVersions() }
        .task { await social.loadVersions() }
    }
}

struct VersionRow: View {
    let version: NoteVersion

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(NoteDates.parse(version.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? version.createdAt)
            HStack(spacing: 4) {
                Text(Self.reason(version.reason))
                if let by = version.createdBy, !by.isEmpty { Text(verbatim: "· " + by) }
            }
            .font(.footnote).foregroundStyle(.secondary)
        }
    }

    static func reason(_ r: NoteVersion.Reason) -> LocalizedStringResource {
        switch r {
        case .auto: "Saved automatically"
        case .manual: "Saved by hand"
        case .restore: "Before a restore"
        }
    }
}

private struct NoteVersionView: View {
    let social: NoteSocial
    let version: NoteVersion
    /// After a restore: the Mac closes its history sheet, iOS goes back.
    var done: (() -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var text: String?
    @State private var confirm = false

    var body: some View {
        #if os(macOS)
        if done != nil {
            // the Mac's history sheet: a header with Restore instead of a toolbar, which a sheet does not show
            VStack(spacing: 0) {
                HStack {
                    Text(NoteDates.parse(version.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? "").font(.headline)
                    Spacer()
                    if social.canEdit { Button("Restore This Version…") { confirm = true } }
                }
                .padding(12)
                Divider()
                page
            }
        } else {
            page
        }
        #else
        page
        #endif
    }

    private var page: some View {
        ScrollView {
            Text(verbatim: text ?? "")
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
        }
        .overlay { if text == nil { ProgressView() } }
        .navigationTitle(NoteDates.parse(version.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? "")
        .titleMode(.inline)
        .toolbar {
            if social.canEdit {
                ToolbarItem(placement: .primaryAction) {
                    Button("Restore This Version…") { confirm = true }
                }
            }
        }
        .confirmationDialog("Restore this version?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Restore") {
                Task { if await social.restore(version) { if let done { done() } else { dismiss() } } }
            }
        } message: {
            Text("The note will read as it did then, for everyone. Its current text is kept in the history.")
        }
        .task { text = await social.text(of: version) }
    }
}

#if os(macOS)
/// The Mac's history (MacPoznamkyHistorie): the versions on the left, the chosen one read-only on the right with
/// Restore, Save Version Now under the list.
struct MacNoteHistoryView: View {
    let social: NoteSocial
    let close: () -> Void
    @State private var selected: NoteVersion.ID?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    List(selection: $selected) {
                        if let versions = social.versions {
                            if versions.isEmpty { Text("No saved versions yet").foregroundStyle(.secondary) }
                            ForEach(versions) { VersionRow(version: $0).tag($0.id) }
                        }
                    }
                    .overlay { if social.versions == nil { ProgressView() } }
                    if social.canEdit {
                        Divider()
                        Button { Task { await social.saveVersion() } } label: {
                            Label("Save Version Now", systemImage: "square.and.arrow.down").frame(maxWidth: .infinity)
                        }
                        .padding(10)
                    }
                }
                .frame(width: 240)
                Divider()
                if let v = social.versions?.first(where: { $0.id == selected }) {
                    NoteVersionView(social: social, version: v, done: close).id(v.id)
                } else {
                    ContentUnavailableView("Choose a version", systemImage: "clock.arrow.circlepath")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            Divider()
            HStack {
                Text("Restoring first saves the current text as a version, nothing is lost.")
                    .font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Close", action: close).keyboardShortcut(.cancelAction)
            }
            .padding(12)
        }
        .frame(minWidth: 680, idealWidth: 760, minHeight: 440, idealHeight: 560)
        .task {
            await social.loadVersions()
            if selected == nil { selected = social.versions?.first?.id }
        }
    }
}
#endif

// MARK: task from text

/// The list a task made from a line of the note goes to (task from text, like the web and Android).
struct TaskListPicker: View {
    let line: String
    let pick: (TaskList) -> Void
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View { content.macSheet() }

    private var content: some View {
        NavigationStack {
            List {
                Section {
                    Label { Text(verbatim: line).lineLimit(3) } icon: { Image(systemName: "circle") }
                } header: { Text("New Task") }
                Section("Add to List") {
                    ForEach(model.library.lists) { list in
                        Button {
                            pick(list)
                            dismiss()
                        } label: {
                            Label {
                                Text(verbatim: list.name)
                            } icon: {
                                Image(systemName: "list.bullet.circle.fill").foregroundStyle(Color(hex: list.color))
                            }
                        }
                    }
                    if model.library.lists.isEmpty { Text("Make a list in Reminders first.").foregroundStyle(.secondary) }
                }
            }
            .tint(.primary)
            .navigationTitle("Make Task")
            .titleMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}
