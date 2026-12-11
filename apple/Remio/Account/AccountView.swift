import RemioCore
import SwiftUI

/// The account sheet (artifact IphoneUcet, IpadUcet): who is signed in, where, the sync state and signing out.
struct AccountView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let me: Me
    @State private var signingOut = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(spacing: 6) {
                        Text(verbatim: String(me.displayName.prefix(1)).uppercased())
                            .font(.largeTitle.weight(.semibold)).foregroundStyle(.white)
                            .frame(width: 72, height: 72).background(Color.accentColor, in: .circle)
                            .accessibilityHidden(true)
                        Text(verbatim: me.displayName).font(.title2.weight(.semibold))
                        if let email = me.email { Text(verbatim: email).foregroundStyle(.secondary) }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                Section("Account") {
                    LabeledContent("Sign-in", value: me.oidc && !me.hasPassword ? String(localized: "Sign-in provider") : String(localized: "Email and password"))
                    if let url = model.serverURL { LabeledContent("Server") { Text(verbatim: ServerAddress.display(url)) } }
                    if me.role == "admin" { LabeledContent("Role", value: String(localized: "Administrator")) }
                }
                Section("Sync") {
                    LabeledContent("Status") { SyncStatusLabel(state: model.syncState, pending: model.summary.pending) }
                    LabeledContent("Lists") { Text(model.summary.lists, format: .number) }
                    LabeledContent("Tasks") { Text(model.summary.tasks, format: .number) }
                    Button("Sync now") { model.syncNow() }
                        .disabled(model.syncState == .syncing)
                }
                Section {
                    Button("Sign out") {
                        signingOut = true
                        Task { await model.signOut() }
                    }
                    .disabled(signingOut)
                }
            }
            .navigationTitle("Account")
            .refreshable { model.syncNow() }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }
}

/// The sync dot (SYNC.md): synced, syncing, N changes waiting, offline or an error.
struct SyncStatusLabel: View {
    let state: SyncState
    let pending: Int

    var body: some View {
        HStack(spacing: 6) {
            if state == .syncing {
                ProgressView().controlSize(.mini)
            } else {
                Circle().fill(color).frame(width: 8, height: 8).accessibilityHidden(true)
            }
            Text(text)
        }
        .foregroundStyle(.secondary)
    }

    private var text: LocalizedStringResource {
        switch state {
        case .syncing: "Syncing…"
        case .offline: pending > 0 ? "Offline, \(pending) changes waiting" : "Offline"
        case .authRequired: "Sign in again"
        case .failed(let code): "Sync failed (\(code))"
        case .idle: pending > 0 ? "\(pending) changes waiting" : "Synced"
        }
    }

    private var color: Color {
        switch state {
        case .idle: pending > 0 ? .orange : .green
        case .offline: .gray
        case .syncing: .accentColor
        case .authRequired, .failed: .red
        }
    }
}
