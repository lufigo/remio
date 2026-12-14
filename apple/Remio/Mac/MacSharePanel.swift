import SwiftUI
import RemioCore

#if os(macOS)
/// Sharing a note on the Mac (MacPoznamkySdileni): a panel from the Share button with a field to add a person and
/// their role, the people with theirs, and the public link as one switch with its password and how long it works.
/// The server keeps only a hash of a link's token, so its address can be copied only right after it was made.
struct MacSharePanel: View {
    let store: NotesStore
    let note: NoteNode
    @State private var people: [NotePerson] = []
    @State private var links: [NoteLink] = []
    @State private var loaded = false
    @State private var query = ""
    @State private var found: [Person] = []
    @State private var newRole: NoteRole = .editor
    @State private var password = ""
    @State private var days = 0
    @State private var url: URL?
    @State private var busy = false
    @State private var problem: LocalizedStringResource?

    private var canManage: Bool { store.tree?.canEdit(note.id) == true }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Share Note").font(.headline)
            if canManage { addRow }
            card {
                ForEach(Array(people.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Divider() }
                    personRow(p)
                }
                if loaded && people.isEmpty {
                    row { Text("Not shared with anyone yet.").foregroundStyle(.secondary); Spacer() }
                }
            }
            .overlay { if !loaded { ProgressView().controlSize(.small) } }
            .frame(minHeight: 36)
            if !people.isEmpty { Text("Members of the collection see this note too.").font(.caption).foregroundStyle(.secondary) }
            if canManage { linkSection }
            if let problem { Text(problem).font(.caption).foregroundStyle(.red) }
        }
        .padding(14)
        .frame(width: 380)
        .task { await load() }
        .task(id: query) { await search() }
    }

    // MARK: people

    private var addRow: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "person.badge.plus").foregroundStyle(.secondary)
                    TextField("Add a person (name or e-mail)", text: $query).textFieldStyle(.plain)
                }
                .padding(.horizontal, 8).frame(height: 28)
                .background(Color.tertiaryFill.opacity(0.6), in: .rect(cornerRadius: 8))
                Picker(selection: $newRole) {
                    Text(NoteShareSheet.roleName(.editor)).tag(NoteRole.editor)
                    Text(NoteShareSheet.roleName(.viewer)).tag(NoteRole.viewer)
                } label: { EmptyView() }
                .labelsHidden().fixedSize()
            }
            ForEach(found) { u in
                Button { add(u) } label: {
                    HStack(spacing: 8) {
                        PeerAvatar(name: u.displayName, color: NotePalette.color(for: u.id), size: 20)
                        Text(verbatim: u.displayName)
                        Spacer()
                        Image(systemName: "plus.circle.fill").foregroundStyle(Color.accentColor)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 8).padding(.vertical, 3)
            }
        }
    }

    private func personRow(_ p: NotePerson) -> some View {
        HStack(spacing: 8) {
            PeerAvatar(name: p.displayName, color: NotePalette.color(for: p.userId), size: 22)
            Text(verbatim: p.displayName.isEmpty ? "?" : p.displayName).lineLimit(1)
            if p.userId == store.meId { Text("(you)").foregroundStyle(.secondary) }
            Spacer()
            if canManage && p.role != .owner {
                Menu {
                    Picker(selection: Binding(get: { p.role ?? .viewer }, set: { setRole(p, $0) })) {
                        Text(NoteShareSheet.roleName(.editor)).tag(NoteRole.editor)
                        Text(NoteShareSheet.roleName(.viewer)).tag(NoteRole.viewer)
                    } label: { EmptyView() }
                    .pickerStyle(.inline)
                    Divider()
                    Button("Remove", role: .destructive) { remove(p) }
                } label: { Text(NoteShareSheet.roleName(p.role)) }
                .fixedSize()
            } else {
                Text(NoteShareSheet.roleName(p.role)).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 10).frame(minHeight: 34)
    }

    // MARK: public link

    @ViewBuilder private var linkSection: some View {
        let link = links.first
        Text("Public Link").font(.caption.weight(.semibold)).foregroundStyle(.secondary).padding(.top, 4)
        card {
            row {
                Text("Anyone with the link can read")
                Spacer()
                Toggle("Anyone with the link can read", isOn: Binding(get: { link != nil }, set: { on in
                    Task { if on { await create() } else { await revokeAll() } }
                }))
                .toggleStyle(.switch).labelsHidden().controlSize(.small).disabled(busy)
            }
            Divider()
            row {
                Text("Password")
                Spacer()
                if let link {
                    Text(link.hasPassword ? "With password" : "No password").foregroundStyle(.secondary)
                } else {
                    SecureField("No password", text: $password).textFieldStyle(.plain).multilineTextAlignment(.trailing).frame(width: 150)
                }
            }
            Divider()
            row {
                Text("Expires")
                Spacer()
                if let link {
                    Text(link.expiresAt.flatMap(NoteDates.parse).map { $0.formatted(date: .abbreviated, time: .omitted) } ?? String(localized: "Never"))
                        .foregroundStyle(.secondary)
                } else {
                    Picker(selection: $days) {
                        Text("Never").tag(0)
                        Text("In a day").tag(1)
                        Text("In a week").tag(7)
                        Text("In a month").tag(30)
                    } label: { EmptyView() }
                    .labelsHidden().fixedSize()
                }
            }
        }
        HStack(spacing: 8) {
            Button("Revoke Link", role: .destructive) { Task { await revokeAll() } }
                .disabled(link == nil || busy)
            Spacer()
            CopyButton(title: "Copy Link", symbol: nil) { if let url { copy(url) } }
                .buttonStyle(.borderedProminent)
                .disabled(url == nil)
        }
        Text("The link shows only once; it stays in the clipboard for 10 minutes and only on this Mac.")
            .font(.caption).foregroundStyle(.secondary)
            .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: pieces

    private func card<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        VStack(spacing: 0, content: content)
            .background(Color.tertiaryFill.opacity(0.35), in: .rect(cornerRadius: 10))
    }

    private func row<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        HStack(spacing: 8, content: content).padding(.horizontal, 10).frame(minHeight: 34)
    }

    // MARK: actions

    private func load() async {
        if let p = try? await store.service.sharePeople(collection: false, note.id) { people = p }
        if canManage, let l = try? await store.service.noteLinks(note.id) { links = l }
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
            let role = newRole
            if await act({ () async throws(APIError) in try await store.service.setShareRole(collection: false, note.id, userId: u.id, role: role) }) {
                query = ""
                found = []
            }
            await load()
        }
    }

    private func setRole(_ p: NotePerson, _ r: NoteRole) {
        guard r != p.role else { return }
        Task {
            await act { () async throws(APIError) in try await store.service.setShareRole(collection: false, note.id, userId: p.userId, role: r) }
            await load()
        }
    }

    private func remove(_ p: NotePerson) {
        Task {
            await act { () async throws(APIError) in try await store.service.removeShare(collection: false, note.id, userId: p.userId) }
            await load()
        }
    }

    private func create() async {
        guard password.isEmpty || password.count >= 8 else { problem = "A password has at least 8 characters."; return }
        busy = true
        defer { busy = false }
        let expires = days > 0 ? Calendar.current.date(byAdding: .day, value: days, to: .now) : nil
        do {
            let l = try await store.service.createNoteLink(note.id, password: password.isEmpty ? nil : password, expiresAt: expires)
            if let path = l.path, let u = (store.service as? APIClient)?.publicURL(path) {
                url = u
                copy(u)
            }
            password = ""
            problem = nil
        } catch {
            problem = NoteShareSheet.message(error)
        }
        await load()
    }

    private func revokeAll() async {
        busy = true
        defer { busy = false }
        for l in links {
            await act { () async throws(APIError) in try await store.service.revokeNoteLink(l.id) }
        }
        url = nil
        await load()
    }

    @discardableResult
    private func act(_ block: () async throws(APIError) -> Void) async -> Bool {
        do { try await block(); problem = nil; return true } catch {
            problem = NoteShareSheet.message(error)
            return false
        }
    }

    /// The address opens the note: out of the clipboard after ten minutes, unless something else was copied since.
    private func copy(_ u: URL) {
        let board = NSPasteboard.general
        board.clearContents()
        board.setString(u.absoluteString, forType: .string)
        let count = board.changeCount
        Task {
            try? await Task.sleep(for: .seconds(600))
            if board.changeCount == count { board.clearContents() }
        }
    }
}
#endif
