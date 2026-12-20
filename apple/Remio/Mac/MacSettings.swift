#if os(macOS)
import RemioCore
import SwiftUI
import UserNotifications

/// Settings (⌘,) with the tabs of the artifact: General, Account, Reminders, Sync (MacNastaveni*).
struct MacSettingsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        TabView {
            Tab("General", systemImage: "gear") { GeneralSettings() }
            if let me = model.me {
                Tab("Account", systemImage: "person.crop.circle") { AccountSettings(me: me) }
                Tab("Reminders", systemImage: "bell") { ReminderSettings(me: me) }
                Tab("Sync", systemImage: "arrow.triangle.2.circlepath") { SyncSettings() }
                Tab("Calendar Apps", systemImage: "calendar.badge.checkmark") { AppPasswordsView().frame(height: 560) }
                Tab("Bookings", systemImage: "calendar.badge.clock") { NavigationStack { BookingsView { model.eventToOpen = EventTarget(id: $0, rid: nil) } }.frame(height: 620) }
            }
        }
        .frame(width: 560)
    }
}

private struct GeneralSettings: View {
    @AppStorage(MacPrefs.closeBehavior) private var close = CloseBehavior.dock
    @AppStorage(MacPrefs.menuBarIcon) private var menuBarIcon = true
    @AppStorage(MacPrefs.menuBarCount) private var menuBarCount = true
    @AppStorage(MacPrefs.askedLogin) private var askedLogin = false
    @State private var login = LaunchAtLogin.isOn
    @State private var ask = false
    @State private var updater = AppUpdater.shared

    var body: some View {
        Form {
            Section("When the last window closes") {
                Picker(selection: $close) {
                    choice("Keep running in the Dock", "Reminders and sync keep running; click the Dock icon to open a window.").tag(CloseBehavior.dock)
                    choice("Only the menu bar icon", "remio leaves the Dock and stays in the menu bar with quick entry.").tag(CloseBehavior.menuBar)
                    choice("Quit remio", "Reminders still arrive as system notifications.").tag(CloseBehavior.quit)
                } label: { EmptyView() }
                .pickerStyle(.radioGroup)
                .onChange(of: close) { _, new in
                    if new == .menuBar { menuBarIcon = true; if !login && !askedLogin { ask = true } }
                    DockPolicy.update()
                }
                if ask {
                    HStack {
                        Image(systemName: "info.circle")
                        Text("Open remio when you log in to the Mac? Otherwise the menu bar icon is gone after a restart.")
                        Spacer()
                        Button("Not Now") { ask = false; askedLogin = true }
                        Button("Open at Login") { LaunchAtLogin.set(true); login = LaunchAtLogin.isOn; ask = false; askedLogin = true }
                            .buttonStyle(.borderedProminent)
                    }
                    .font(.callout)
                }
            }
            Section("Menu bar") {
                Toggle("Show icon in the menu bar", isOn: $menuBarIcon).disabled(close == .menuBar)
                Toggle("Show the number of tasks for today", isOn: $menuBarCount).disabled(!menuBarIcon)
            }
            Section {
                LabeledContent("Shortcut from any app") { HotKeyRecorder() }
            } header: { Text("Quick entry") } footer: {
                Text("No shortcut by default. Click the field and press a key combination with ⌘, ⌥ or ⌃.")
            }
            Section("Startup") {
                Toggle("Open remio when you log in", isOn: Binding { login } set: { LaunchAtLogin.set($0); login = LaunchAtLogin.isOn })
            }
            if updater.isAvailable {
                Section {
                    Toggle("Check for updates automatically", isOn: $updater.checksAutomatically)
                    Toggle("Get beta versions", isOn: $updater.takesBetas)
                    LabeledContent("Check for updates") { Button("Check Now") { updater.check() }.disabled(!updater.canCheck) }
                } header: { Text("Updates") } footer: {
                    Text("remio downloads updates from GitHub and checks their signature. Beta versions come before the final ones and may have bugs; without them you stay on your version until the next final one.")
                }
            }
        }
        .formStyle(.grouped)
        .frame(height: 600)
        .onAppear { login = LaunchAtLogin.isOn }
    }

    private func choice(_ title: LocalizedStringResource, _ detail: LocalizedStringResource) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
            Text(detail).font(.caption).foregroundStyle(.secondary)
        }
    }
}

private struct AccountSettings: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @State private var name = ""
    @State private var password = false
    @State private var deleting = false
    @State private var signOut = false
    @State private var failed = false

    private var providerOwnsName: Bool { me.oidc && !me.hasPassword } // D-075

    var body: some View {
        Form {
            Section {
                HStack(spacing: 14) {
                    Text(verbatim: String(me.displayName.prefix(1)).uppercased())
                        .font(.title.weight(.semibold)).foregroundStyle(.white)
                        .frame(width: 52, height: 52).background(Color.accentColor, in: .circle)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading) {
                        Text(verbatim: me.displayName).font(.title3.weight(.semibold))
                        if let email = me.email { Text(verbatim: email).foregroundStyle(.secondary) }
                    }
                }
            }
            Section("Account") {
                if providerOwnsName {
                    LabeledContent("Name") { Text(verbatim: me.displayName) }
                } else {
                    TextField("Name", text: $name)
                        .onSubmit {
                            let n = name.trimmingCharacters(in: .whitespaces)
                            guard !n.isEmpty, n != me.displayName else { return }
                            Task { do { try await model.updateMe(displayName: n) } catch { failed = true } }
                        }
                }
                LabeledContent("Sign-in", value: providerOwnsName ? String(localized: "Sign-in provider") : String(localized: "Email and password"))
                if let url = model.serverURL { LabeledContent("Server") { Text(verbatim: ServerAddress.display(url)) } }
                if me.role == "admin" { LabeledContent("Role", value: String(localized: "Administrator")) }
                if me.hasPassword || me.email != nil {
                    LabeledContent("Password") {
                        Button(me.hasPassword ? "Change Password…" : "Set a Password…") { password = true }
                    }
                }
            }
            Section {
                LabeledContent("Sign out of this Mac") { Button("Sign Out…") { signOut = true } }
            } footer: {
                Text("Signing out removes your data from this Mac, including changes not sent yet.")
            }
            Section {
                LabeledContent("Delete the account and your data on the server") {
                    Button("Delete Account…", role: .destructive) { deleting = true }
                }
            } footer: {
                if let url = model.serverURL { Link("Privacy Policy", destination: url.appending(path: "privacy")) }
            }
        }
        .formStyle(.grouped)
        .frame(height: 560)
        .onAppear { name = me.displayName }
        .sheet(isPresented: $password) { PasswordSheet(hasPassword: me.hasPassword).frame(minWidth: 380, minHeight: 220) }
        .sheet(isPresented: $deleting) {
            NavigationStack {
                DeleteAccountView(me: me)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { deleting = false } } }
            }
            .frame(minWidth: 460, minHeight: 400)
        }
        .confirmationDialog("Sign out of remio on this Mac?", isPresented: $signOut) {
            Button("Sign Out", role: .destructive) { Task { await model.signOut() } }
        } message: {
            if model.summary.pending > 0 { Text("\(model.summary.pending) changes have not been sent yet and will be lost.") }
        }
        .alert("The change was not saved. Check the connection and try again.", isPresented: $failed) { Button("OK", role: .cancel) {} }
    }
}

private struct ReminderSettings: View {
    @Environment(AppModel.self) private var model
    let me: Me
    @AppStorage(MacPrefs.alarmWindow) private var alarmWindow = true
    @AppStorage(MacPrefs.alarmSound) private var alarmSound = true
    @State private var allowed: Bool?
    @State private var failed = false

    var body: some View {
        Form {
            Section {
                LabeledContent {
                    Button("Open System Settings…") {
                        if let url = URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=cz.remio.app") {
                            NSWorkspace.shared.open(url)
                        }
                    }
                } label: {
                    HStack(spacing: 6) {
                        Circle().fill(allowed == false ? Color.orange : .green).frame(width: 8, height: 8).accessibilityHidden(true)
                        Text(allowed == false ? "Notifications are off, reminders will not arrive" : "Notifications are allowed")
                    }
                }
            } header: { Text("Notifications") }
            Section("Defaults") {
                DatePicker("All-day reminders at", selection: Binding {
                    DateText.timeDate(me.prefs?.allDayTime ?? "09:00") ?? Date()
                } set: { d in save { try await model.updateMe(allDayTime: DateText.hhmm(d)) } }, displayedComponents: .hourAndMinute)
                Toggle("Notify me of assigned tasks", isOn: Binding { me.prefs?.notifyAssigned ?? true } set: { v in
                    save { try await model.updateMe(notifyAssigned: v) }
                })
            }
            Section {
                Toggle("Show a window while remio runs", isOn: $alarmWindow)
                Toggle("Play a sound with the window", isOn: $alarmSound).disabled(!alarmWindow)
            } header: { Text("Urgent reminders") } footer: {
                Text("The notification always comes and repeats 5 times, 2 minutes apart, until you complete or snooze it. The Mac has no alarms like the iPhone, so the window and its sound need remio running.")
            }
        }
        .formStyle(.grouped)
        .frame(height: 560)
        .task {
            let s = await UNUserNotificationCenter.current().notificationSettings()
            allowed = s.authorizationStatus == .notDetermined ? nil : [.authorized, .provisional].contains(s.authorizationStatus)
        }
        .onChange(of: alarmWindow) { model.scheduleReplan() }
        .alert("The change was not saved. Check the connection and try again.", isPresented: $failed) { Button("OK", role: .cancel) {} }
    }

    private func save(_ work: @escaping () async throws -> Void) {
        Task { do { try await work() } catch { failed = true } }
    }
}

private struct SyncSettings: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Form {
            Section("Status") {
                LabeledContent("Status") { SyncStatusLabel(state: model.syncState, pending: model.summary.pending) }
                LabeledContent("Waiting to be sent") { Text(model.summary.pending, format: .number) }
                LabeledContent("Lists") { Text(model.summary.lists, format: .number) }
                LabeledContent("Tasks") { Text(model.summary.tasks, format: .number) }
            }
            Section {
                LabeledContent("Sync with the server") {
                    Button("Sync now") { model.syncNow() }.disabled(model.syncState == .syncing)
                }
            } footer: {
                Text("remio works offline. Reminders still ring, and changes are sent once the connection is back. ⌘R syncs from any window.")
            }
        }
        .formStyle(.grouped)
        .frame(height: 380)
    }
}

#endif
