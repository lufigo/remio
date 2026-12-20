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
                SettingsSection(me: model.me ?? me)
                Section {
                    NavigationLink { AppPasswordsView() } label: {
                        Label("Calendar Apps", systemImage: "calendar.badge.checkmark")
                    }
                } footer: {
                    Text("App passwords for Apple Calendar, Reminders and other CalDAV apps.")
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
                Section {
                    NavigationLink("Delete Account") { DeleteAccountView(me: model.me ?? me) }
                        .foregroundStyle(.red)
                } footer: {
                    if let url = model.serverURL {
                        Link("Privacy Policy", destination: url.appending(path: "privacy"))
                    }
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
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        // a state change crossfades the indicator (Motion.swift); only its opacity animates, never its place
        HStack(spacing: 6) {
            ZStack {
                ProgressView().controlSize(.mini)
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.2)) { $0.opacity(state == .syncing ? 1 : 0) }
                Circle().fill(color).frame(width: 8, height: 8)
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.2)) { $0.opacity(state == .syncing ? 0 : 1) }
            }
            .frame(width: 12, height: 12)
            .accessibilityHidden(true)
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


/// Name, the time of all-day reminders, notifications of assigned tasks and the password (artifact IphoneUcet).
struct SettingsSection: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @State private var name = ""
    @State private var password = false
    @State private var failed = false

    var body: some View {
        Section("Settings") {
            if me.oidc && !me.hasPassword {
                LabeledContent("Name") { Text(verbatim: me.displayName) } // the provider owns it (D-075)
            } else {
                TextField("Name", text: $name)
                    .submitLabel(.done)
                    .onSubmit {
                        let n = name.trimmingCharacters(in: .whitespaces)
                        guard !n.isEmpty, n != me.displayName else { return }
                        save { try await model.updateMe(displayName: n) }
                    }
            }
            DatePicker("All-day reminders", selection: Binding {
                DateText.timeDate(me.prefs?.allDayTime ?? "09:00") ?? Date()
            } set: { d in save { try await model.updateMe(allDayTime: DateText.hhmm(d)) } }, displayedComponents: .hourAndMinute)
            Toggle("Notify me of assigned tasks", isOn: Binding { me.prefs?.notifyAssigned ?? true } set: { v in
                save { try await model.updateMe(notifyAssigned: v) }
            })
            if me.hasPassword || me.email != nil {
                Button(me.hasPassword ? "Change Password" : "Set a Password") { password = true }
            }
        }
        .onAppear { name = me.displayName }
        .sheet(isPresented: $password) { PasswordSheet(hasPassword: me.hasPassword) }
        .alert("The change was not saved. Check the connection and try again.", isPresented: $failed) { Button("OK", role: .cancel) {} }
    }

    private func save(_ work: @escaping () async throws -> Void) {
        Task { do { try await work() } catch { failed = true } }
    }
}

struct PasswordSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let hasPassword: Bool
    @State private var current = ""
    @State private var new = ""
    @State private var error: LocalizedStringResource?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                if hasPassword { SecureField("Current password", text: $current).textContentType(.password) }
                Section {
                    SecureField("New password", text: $new).textContentType(.newPassword)
                } footer: {
                    Text("At least 10 characters. Other devices are signed out.")
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle(hasPassword ? "Change Password" : "Set a Password")
            .titleMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        busy = true
                        Task {
                            do {
                                try await model.changePassword(current: hasPassword ? current : nil, new: new)
                                dismiss()
                            } catch let e {
                                error = switch e.code {
                                case "wrong_password": "The current password is wrong."
                                case "reauth_required": "For your security, sign out and sign in again with OIDC, then set the password within 10 minutes."
                                default: "The password was not changed."
                                }
                            }
                            busy = false
                        }
                    }
                    .disabled(busy || new.count < 10 || (hasPassword && current.isEmpty))
                }
            }
        }
    }
}

/// Deleting the account (D-069, App Store 5.1.1(v)): says what happens, asks for the password of a password account.
struct DeleteAccountView: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @State private var password = ""
    @State private var confirm = false
    @State private var busy = false
    @State private var error: LocalizedStringResource?

    var body: some View {
        Form {
            Section {
                Text("Your account and everything that is only yours is deleted from the server right away: lists you do not share, their tasks and files, and your note collections.")
                Text("Lists and collections you share pass to another member. Tasks you created in other people's lists stay there without your name.")
                Text("This cannot be undone.").fontWeight(.semibold)
            }
            if me.hasPassword {
                Section {
                    SecureField("Password", text: $password).textContentType(.password)
                } footer: {
                    Text("Enter your password to confirm.")
                }
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
            Section {
                Button(role: .destructive) { confirm = true } label: {
                    HStack { Text("Delete Account"); if busy { Spacer(); ProgressView() } }
                }
                .disabled(busy || (me.hasPassword && password.isEmpty))
            }
        }
        .navigationTitle("Delete Account")
        .confirmationDialog("Delete the account for good?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Delete Account", role: .destructive) {
                busy = true
                error = nil
                Task {
                    do { try await model.deleteAccount(password: me.hasPassword ? password : nil) } catch let e {
                        error = switch e.code {
                        case "wrong_password": "The password is wrong."
                        case "last_admin": "You are the last administrator. Make someone else an administrator first."
                        default: "The account was not deleted. Check the connection and try again."
                        }
                    }
                    busy = false
                }
            }
        }
    }
}
