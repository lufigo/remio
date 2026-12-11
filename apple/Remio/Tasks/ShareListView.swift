import RemioCore
import SwiftUI

/// Sharing a list (D-023, artifact Sdileni): members with their role; the owner adds people by name and removes
/// them, a member may leave. No confirmation from the other side (SERVER.md).
struct ShareListView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let list: TaskList
    @State private var query = ""
    @State private var found: [Person] = []
    @State private var error: String?
    @State private var leaving = false

    private var members: [ListMember] { model.extras.members[list.id] ?? [] }
    private var isOwner: Bool { model.extras.owner(of: list.id) == model.userId }

    var body: some View {
        NavigationStack {
            List {
                Section("Members") {
                    ForEach(members, id: \.userId) { m in
                        HStack {
                            Text(verbatim: model.name(of: m.userId) ?? "…")
                            if m.userId == model.userId { Text("(you)").foregroundStyle(.secondary) }
                            Spacer()
                            Text(m.isOwner ? "Owner" : "Member").foregroundStyle(.secondary)
                        }
                        .swipeActions {
                            if isOwner && !m.isOwner {
                                Button("Remove", role: .destructive) { run { try await model.removeMember(m.userId, from: list.id) } }
                            }
                        }
                    }
                }
                if isOwner {
                    Section {
                        TextField("Name", text: $query)
                            .textInputAutocapitalization(.words)
                            .autocorrectionDisabled()
                        ForEach(found.filter { p in !members.contains { $0.userId == p.id } }) { p in
                            Button { run { try await model.addMember(p, to: list.id); query = "" } } label: {
                                Label { Text(verbatim: p.displayName) } icon: { Image(systemName: "person.badge.plus") }
                            }
                        }
                    } header: {
                        Text("Add Person")
                    } footer: {
                        Text("People on this server. They see the list at once, without having to accept.")
                    }
                } else if model.userId != nil {
                    Section {
                        Button("Leave List", role: .destructive) { leaving = true }
                    }
                }
                if let error { Section { Text(verbatim: error).foregroundStyle(.red) } }
            }
            .navigationTitle(Text(verbatim: list.name))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task { await model.loadMembers(list.id) }
            .task(id: query) {
                try? await Task.sleep(for: .milliseconds(300))
                found = await model.searchPeople(query)
            }
            .confirmationDialog("Leave the list? Its tasks disappear from this device.", isPresented: $leaving, titleVisibility: .visible) {
                Button("Leave List", role: .destructive) {
                    guard let me = model.userId else { return }
                    run { try await model.removeMember(me, from: list.id); dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func run(_ work: @escaping () async throws -> Void) {
        error = nil
        Task {
            do { try await work() } catch { self.error = String(localized: "That did not work. Check the connection and try again.") }
        }
    }
}

/// The trash (D-042): deleted lists and tasks for 30 days, restorable; emptying it by hand is left out on purpose (D-015).
struct TrashView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            ForEach(model.extras.trash) { item in
                HStack {
                    Image(systemName: item.kind == .list ? "list.bullet" : "circle").foregroundStyle(.secondary).accessibilityHidden(true)
                    VStack(alignment: .leading) {
                        Text(verbatim: item.title)
                        Text("Deleted for good in \(item.daysLeft) days").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Restore") { model.restore(item) }.buttonStyle(.borderless)
                }
                .swipeActions(edge: .leading) { Button("Restore", systemImage: "arrow.uturn.backward") { model.restore(item) }.tint(.blue) }
            }
        }
        .overlay {
            if model.extras.trash.isEmpty {
                ContentUnavailableView("Trash is empty", systemImage: "trash", description: Text("Deleted lists and tasks stay here for 30 days."))
            }
        }
        .navigationTitle("Recently Deleted")
    }
}

/// Search over every task, done ones last (artifact Hledani).
struct SearchResultsView: View {
    @Environment(AppModel.self) private var model
    let query: String
    @Binding var selection: String?

    var body: some View {
        let hits = model.library.search(query)
        List(selection: $selection) {
            ForEach(hits) { t in
                TaskRow(task: t, list: model.library.list(t.listId), subtasks: model.library.subtaskCount[t.id], today: model.library.today,
                        tags: model.extras.tags(of: t.id, in: t.listId))
                    .tag(t.parentId ?? t.id)
            }
        }
        .overlay { if hits.isEmpty { ContentUnavailableView.search(text: query) } }
        .navigationTitle("Search")
    }
}
