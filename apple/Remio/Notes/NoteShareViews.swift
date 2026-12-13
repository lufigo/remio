import RemioCore
import SwiftUI
#if os(iOS)
import UIKit
#endif
import UniformTypeIdentifiers

/// What a share sheet is for: one note (people it is shared with, public links) or a collection (its members).
enum ShareTarget: Identifiable {
    case note(NoteNode)
    case collection(NoteCollection)

    var id: String { switch self { case .note(let n): "n" + n.id; case .collection(let c): "c" + c.id } }
}

/// Sharing of a note or a collection (IphoneSdileni, IpadPoznamkySdileni, like SharePage on Android): people with
/// their role, adding someone by name, leaving, and for a note its public links. A note is managed by the owner and
/// editors of its collection, a collection by its owner only (D-061).
struct NoteShareSheet: View {
    let store: NotesStore
    let target: ShareTarget
    @Environment(\.dismiss) private var dismiss
    @State private var people: [NotePerson] = []
    @State private var links: [NoteLink] = []
    @State private var loaded = false
    @State private var query = ""
    @State private var found: [Person] = []
    @State private var newLink = false
    @State private var problem: LocalizedStringResource?
    @State private var leave = false

    private var isCollection: Bool { if case .collection = target { true } else { false } }
    private var targetId: String { switch target { case .note(let n): n.id; case .collection(let c): c.id } }
    private var title: String { switch target { case .note(let n): displayTitle(n.title); case .collection(let c): c.name } }
    private var canManage: Bool {
        switch target {
        case .note(let n): store.tree?.canEdit(n.id) == true
        case .collection(let c): store.tree?.collection(c.id)?.isOwner == true
        }
    }

    var body: some View { content.macSheet() }

    private var content: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(people) { p in personRow(p) }
                    if loaded && people.isEmpty {
                        Text(isCollection ? "Only you have this collection." : "Not shared with anyone yet.").foregroundStyle(.secondary)
                    }
                } header: {
                    Text("People")
                } footer: {
                    if !isCollection { Text("Members of the collection see this note too.") }
                }
                if canManage {
                    Section("Add Person") {
                        TextField("Name or e-mail", text: $query)
                            .capitalization(.never).autocorrectionDisabled()
                        ForEach(found) { u in
                            Button { add(u) } label: { Label { Text(verbatim: u.displayName) } icon: { Image(systemName: "person.badge.plus") } }
                        }
                    }
                } else if let me = people.first(where: { $0.userId == store.meId }), me.role != .owner, isCollection {
                    Section { Button("Leave Collection", role: .destructive) { leave = true } }
                }
                if case .note = target, canManage {
                    Section {
                        ForEach(links) { l in linkRow(l) }
                        Button { newLink = true } label: { Label("New Public Link…", systemImage: "link.badge.plus") }
                            .tint(.primary)
                    } header: {
                        Text("Public Links")
                    } footer: {
                        Text("Anyone with the address can read the note, without signing in.")
                    }
                }
            }
            .navigationTitle(isCollection ? "Share Collection" : "Share Note")
            .titleMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .overlay { if !loaded { ProgressView() } }
            .task { await load() }
            .task(id: query) { await search() }
            .sheet(isPresented: $newLink) {
                NewLinkSheet(store: store, noteId: targetId, title: title) { Task { await load() } }
            }
            .confirmationDialog("Leave this collection?", isPresented: $leave, titleVisibility: .visible) {
                Button("Leave", role: .destructive) {
                    Task {
                        if await act({ () async throws(APIError) in try await store.service.removeShare(collection: true, targetId, userId: store.meId) }) {
                            await store.refresh()
                            dismiss()
                        }
                    }
                }
            } message: {
                Text("Its notes disappear from your devices. The owner can add you again.")
            }
            .alert(Text(problem ?? ""), isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    @ViewBuilder private func personRow(_ p: NotePerson) -> some View {
        HStack(spacing: 12) {
            PeerAvatar(name: p.displayName, color: NotePalette.color(for: p.userId), size: 32)
            Text(verbatim: p.displayName.isEmpty ? "?" : p.displayName)
            if p.userId == store.meId { Text("(you)").foregroundStyle(.secondary) }
            Spacer()
            if canManage && p.role != .owner {
                Menu {
                    Picker("Role", selection: Binding(get: { p.role ?? .viewer }, set: { r in setRole(p, r) })) {
                        Text("Can Edit").tag(NoteRole.editor)
                        Text("Can Read").tag(NoteRole.viewer)
                    }
                    Divider()
                    Button("Remove", systemImage: "person.badge.minus", role: .destructive) { remove(p) }
                } label: {
                    HStack(spacing: 4) { Text(Self.roleName(p.role)); Image(systemName: "chevron.up.chevron.down").font(.caption2) }
                        .foregroundStyle(.secondary)
                }
            } else {
                Text(Self.roleName(p.role)).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder private func linkRow(_ l: NoteLink) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Label {
                Text("Created \(NoteDates.parse(l.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? "")")
            } icon: { Image(systemName: "link") }
            let until = l.expiresAt.flatMap(NoteDates.parse).map { String(localized: "until \($0.formatted(date: .abbreviated, time: .omitted))") }
            let pw = l.hasPassword ? String(localized: "with password") : nil
            let sub = [until, pw].compactMap { $0 }.joined(separator: " · ")
            if !sub.isEmpty { Text(verbatim: sub).font(.footnote).foregroundStyle(.secondary).padding(.leading, 36) }
        }
        .swipeActions {
            Button("Revoke", systemImage: "link.badge.minus", role: .destructive) {
                Task {
                    await act { () async throws(APIError) in try await store.service.revokeNoteLink(l.id) }
                    await load()
                }
            }
        }
        .contextMenu {
            Button("Revoke", systemImage: "link.badge.minus", role: .destructive) {
                Task {
                    await act { () async throws(APIError) in try await store.service.revokeNoteLink(l.id) }
                    await load()
                }
            }
        }
    }

    static func roleName(_ r: NoteRole?) -> LocalizedStringResource {
        switch r {
        case .owner: "Owner"
        case .editor: "Can Edit"
        default: "Can Read"
        }
    }

    private func load() async {
        if let p = try? await store.service.sharePeople(collection: isCollection, targetId) { people = p }
        if case .note = target, canManage, let l = try? await store.service.noteLinks(targetId) { links = l }
        loaded = true
    }

    private func search() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { found = []; return }
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled, let hits = try? await store.service.searchUsers(q) else { return }
        let have = Set(people.map(\.userId))
        found = hits.filter { !have.contains($0.id) && $0.id != store.meId }
    }

    private func add(_ u: Person) {
        Task {
            if await act({ () async throws(APIError) in try await store.service.setShareRole(collection: isCollection, targetId, userId: u.id, role: .viewer) }) {
                query = ""
                found = []
            }
            await load()
        }
    }

    private func setRole(_ p: NotePerson, _ r: NoteRole) {
        guard r != p.role else { return }
        Task {
            await act { () async throws(APIError) in try await store.service.setShareRole(collection: isCollection, targetId, userId: p.userId, role: r) }
            await load()
        }
    }

    private func remove(_ p: NotePerson) {
        Task {
            await act { () async throws(APIError) in try await store.service.removeShare(collection: isCollection, targetId, userId: p.userId) }
            await load()
        }
    }

    @discardableResult
    private func act(_ block: () async throws(APIError) -> Void) async -> Bool {
        do { try await block(); return true } catch {
            problem = Self.message(error)
            return false
        }
    }

    static func message(_ e: APIError) -> LocalizedStringResource {
        if case .network = e { return "The server cannot be reached. Sharing needs a connection." }
        switch e.code {
        case "already_member": return "This person is already a member of the collection."
        case "owner": return "The owner of the collection cannot be changed here."
        case "links_disabled": return "Public links are turned off on this server."
        case "forbidden": return "Only the owner and editors of the collection can share it."
        default: return "The server refused the change. Try again."
        }
    }
}

/// A new public link (PoznamkySdileniOdkaz): an optional password and how long it works. The address is shown only
/// now, because the server keeps just a hash of its token.
private struct NewLinkSheet: View {
    let store: NotesStore
    let noteId: String
    let title: String
    let created: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var days = 0
    @State private var url: URL?
    @State private var problem: LocalizedStringResource?
    @State private var busy = false

    var body: some View { content.macSheet() }

    private var content: some View {
        NavigationStack {
            Form {
                if let url {
                    Section {
                        Text(verbatim: url.absoluteString).font(.callout.monospaced()).textSelection(.enabled)
                        ShareLink(item: url, subject: Text(verbatim: title)) { Label("Share Link", systemImage: "square.and.arrow.up") }
                        Button { copy(url) } label: { Label("Copy Link", systemImage: "doc.on.doc") }
                    } footer: {
                        Text("Copy the address now: it cannot be shown again. You can revoke the link at any time.")
                    }
                } else {
                    Section {
                        SecureField("Password (optional)", text: $password)
                        Picker("Expires", selection: $days) {
                            Text("Never").tag(0)
                            Text("In a day").tag(1)
                            Text("In a week").tag(7)
                            Text("In a month").tag(30)
                        }
                    } footer: {
                        Text("A password has at least 8 characters.")
                    }
                }
            }
            .navigationTitle("New Public Link")
            .titleMode(.inline)
            .toolbar {
                if url == nil {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Create") { Task { await create() } }
                            .disabled(busy || (!password.isEmpty && password.count < 8))
                    }
                } else {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
            }
            .alert(Text(problem ?? ""), isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func create() async {
        busy = true
        defer { busy = false }
        let expires = days > 0 ? Calendar.current.date(byAdding: .day, value: days, to: .now) : nil
        do {
            let l = try await store.service.createNoteLink(noteId, password: password.isEmpty ? nil : password, expiresAt: expires)
            guard let path = l.path, let u = (store.service as? APIClient)?.publicURL(path) else { problem = "The server refused the change. Try again."; return }
            url = u
            copy(u)
            created()
        } catch {
            problem = NoteShareSheet.message(error)
        }
    }

    private func copy(_ u: URL) {
        // the address opens the note: kept off other devices and out of the clipboard after a while
        #if os(iOS)
        UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: u]], options: [.localOnly: true, .expirationDate: Date.now.addingTimeInterval(600)])
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(u.absoluteString, forType: .string)
        #endif
    }
}

// MARK: export and import

/// A file ready to hand over (an export): the share sheet of the system.
struct ExportedFile: Identifiable {
    let url: URL
    var id: String { url.path }
}

/// A place to import Markdown into: a collection, or a folder in it.
struct ImportTarget: Identifiable {
    let collectionId: String
    let parentId: String?
    var id: String { collectionId + (parentId ?? "") }
}

enum NoteTransfer {
    /// Fetches the Markdown of a note or a collection and writes it to a temporary file named after its title.
    static func export(_ store: NotesStore, collection: Bool, id: String, title: String) async throws(APIError) -> URL {
        let data = try await store.service.exportMarkdown(collection: collection, id)
        let dir = FileManager.default.temporaryDirectory.appending(path: "export-\(UUID().uuidString)", directoryHint: .isDirectory)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appending(path: NoteExport.fileName(title, data: data))
            try data.write(to: url, options: .atomic)
            return url
        } catch {
            throw .decoding(String(describing: error))
        }
    }

    static func message(_ e: APIError) -> LocalizedStringResource {
        if case .network = e { return "The server cannot be reached. Import and export need a connection." }
        switch e.code {
        case "too_large", "too_many": return "That is too much to import at once."
        case "empty", "no_notes": return "There is no Markdown note in it."
        case "unsupported": return "Choose a Markdown file (.md) or a ZIP archive of them."
        case "bad_archive": return "The ZIP archive cannot be read."
        case "rate": return "Too many exports in a short time. Try again in a minute."
        default: return "The server refused the change. Try again."
        }
    }
}

#if os(iOS)
/// Picks one file to read (a copy, so it needs no security scope); nil when the picker is cancelled.
struct DocumentPicker: UIViewControllerRepresentable {
    let types: [UTType]
    let pick: (URL?) -> Void

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let vc = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
        vc.allowsMultipleSelection = false
        vc.delegate = context.coordinator
        return vc
    }
    func updateUIViewController(_ vc: UIDocumentPickerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(pick: pick) }

    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        let pick: (URL?) -> Void
        init(pick: @escaping (URL?) -> Void) { self.pick = pick }
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { pick(urls.first) }
        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { pick(nil) }
    }
}

struct ActivityView: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
#endif
