import RemioCore
import SwiftUI

extension AppModel {
    func appPasswords() async throws(APIError) -> AppPasswords {
        guard let api else { throw .signedOut }
        return try await api.appPasswords()
    }

    func createAppPassword(name: String) async throws(APIError) -> NewAppPassword {
        guard let api else { throw .signedOut }
        return try await api.createAppPassword(name: name)
    }

    func appPasswordProfileLink(name: String) async throws(APIError) -> AppPasswordProfileLink {
        guard let api else { throw .signedOut }
        return try await api.appPasswordProfileLink(name: name)
    }

    func revokeAppPassword(_ id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.revokeAppPassword(id)
    }
}

/// App passwords for calendar apps (CalDAV server, D-105): what to type into Calendar, Reminders or Thunderbird, a new
/// password shown once, and revoking. Under Account › Calendar Apps.
struct AppPasswordsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @State private var state: AppPasswords?
    @State private var name = ""
    @State private var busy = false
    @State private var error: LocalizedStringKey?
    /// Lives only while the sheet shows it; never saved anywhere.
    @State private var fresh: NewAppPassword?
    @State private var revoking: AppPassword?

    var body: some View {
        List {
            Section {
                Text("Apple Calendar, Reminders, Thunderbird and other apps connect over CalDAV. Each gets its own app password, which you can revoke at any time. They see your calendars and task lists.")
                    .font(.footnote).foregroundStyle(.secondary)
                    .listRowBackground(Color.clear)
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if let state, !state.enabled {
                Section { Text("The CalDAV server is turned off on this server.").foregroundStyle(.secondary) }
            }
            if let state, state.enabled {
                Section("Connection Details") {
                    copyRow("Server", state.serverURL)
                    copyRow("User Name", state.username)
                }
                Section {
                    TextField("App Name", text: $name, prompt: Text("e.g. Calendar on my Mac"))
                        #if os(iOS)
                        .textInputAutocapitalization(.sentences)
                        #endif
                        .submitLabel(.done)
                        .onSubmit(create)
                    Button("Create Password", action: create)
                        .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                    Button("Install Profile", systemImage: "gear.badge.checkmark", action: installProfile)
                        .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                } header: {
                    Text("New Password")
                } footer: {
                    #if os(macOS)
                    Text("The profile sets up Calendar and Reminders on this Mac, password included. Then install it in System Settings › General › Device Management.")
                    #else
                    Text("The profile sets up Calendar and Reminders on this device, password included. Allow the download in Safari, then install it in Settings › Profile Downloaded.")
                    #endif
                }
                Section("Connected Apps") {
                    if state.items.isEmpty { Text("None yet.").foregroundStyle(.secondary) }
                    ForEach(state.items) { item in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: item.name)
                            Text("Last used: \(used(item.lastUsedAt))").font(.footnote).foregroundStyle(.secondary)
                        }
                        .swipeActions { Button("Revoke", role: .destructive) { revoking = item } }
                        .contextMenu { Button("Revoke", systemImage: "xmark.circle", role: .destructive) { revoking = item } }
                        // on iPad the question points at the row it is about
                        .confirmationDialog(Text("Revoke the password for “\(item.name)”?"),
                                            isPresented: Binding(get: { revoking?.id == item.id }, set: { if !$0 { revoking = nil } }),
                                            titleVisibility: .visible) {
                            Button("Revoke", role: .destructive) { revoke(item) }
                        } message: {
                            Text("The app stops syncing right away. To connect it again, create a new password.")
                        }
                    }
                }
            }
        }
        .navigationTitle("Calendar Apps")
        .task { await load() }
        // back from Safari or System Settings: the profile made a new password
        .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await load() } } }
        .refreshable { await load() }
        .sheet(item: $fresh) { p in FreshPasswordSheet(password: p) }
    }

    private func copyRow(_ label: LocalizedStringKey, _ value: String) -> some View {
        LabeledContent(label) {
            Text(verbatim: value).textSelection(.enabled).lineLimit(1).truncationMode(.middle)
        }
        .contextMenu { Button("Copy", systemImage: "doc.on.doc") { copy(value, secret: false) } }
        .accessibilityAction(named: "Copy") { copy(value, secret: false) }
    }

    private func used(_ iso: String?) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let iso, let date = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return String(localized: "never") }
        return date.formatted(date: .abbreviated, time: .omitted)
    }

    private func load() async {
        do { state = try await model.appPasswords(); error = nil } catch { self.error = message(error) }
    }

    private func create() {
        let n = name.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty, !busy else { return }
        busy = true
        Task {
            do {
                fresh = try await model.createAppPassword(name: String(n.prefix(100)))
                name = ""
                await load()
            } catch {
                self.error = switch (error as? APIError)?.code {
                case "limit_reached": "You cannot have more app passwords, revoke one first."
                case "caldav_disabled": "The CalDAV server is turned off on this server."
                default: message(error as? APIError)
                }
            }
            busy = false
        }
    }

    #if os(macOS)
    /// The profile holds the password, so it is not left in Downloads: it goes to a private temporary folder,
    /// System Settings takes it over when it opens, and the file is deleted after a minute.
    private func openProfile(_ url: URL) async throws {
        var req = URLRequest(url: url)
        req.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        let data: Data, res: URLResponse
        do { (data, res) = try await URLSession(configuration: .ephemeral).data(for: req) }
        catch { throw APIError.network(error.localizedDescription) }
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw APIError.server(status: status, code: status == 409 ? "limit_reached" : "profile") }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        let file = dir.appendingPathComponent("remio-calendar.mobileconfig")
        try data.write(to: file, options: [.atomic, .completeFileProtection])
        NSWorkspace.shared.open(file)
        Task.detached {
            try? await Task.sleep(for: .seconds(60))
            try? FileManager.default.removeItem(at: dir)
        }
    }
    #endif

    /// A one-time link to the profile (D-106), opened in Safari: only Safari installs profiles on iPhone and iPad.
    private func installProfile() {
        let n = name.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty, !busy else { return }
        busy = true
        Task {
            do {
                let link = try await model.appPasswordProfileLink(name: String(n.prefix(100)))
                guard let url = URL(string: link.url), let scheme = url.scheme?.lowercased(),
                      scheme == "https" || (scheme == "http" && ["localhost", "127.0.0.1"].contains(url.host() ?? "")) else {
                    self.error = "Something went wrong. Try again."
                    busy = false
                    return
                }
                #if os(iOS)
                var safari = URLComponents(url: url, resolvingAgainstBaseURL: false)!
                safari.scheme = "x-safari-\(scheme)"
                // x-safari-https opens Safari even when another browser is the default; plain http (a local server) has no such scheme
                openURL(safari.url ?? url) { accepted in if !accepted { openURL(url) } }
                #else
                try await openProfile(url)
                #endif
                name = ""
                error = nil
            } catch {
                self.error = switch (error as? APIError)?.code {
                case "limit_reached": "You cannot have more app passwords, revoke one first."
                case "caldav_disabled": "The CalDAV server is turned off on this server."
                case "too_many_links": "Too many profile links at once. Try again in a few minutes."
                default: message(error as? APIError)
                }
            }
            busy = false
        }
    }

    private func revoke(_ item: AppPassword) {
        revoking = nil
        Task {
            do { try await model.revokeAppPassword(item.id); await load() } catch { self.error = message(error as? APIError) }
        }
    }

    private func message(_ e: APIError?) -> LocalizedStringKey {
        if case .network = e { return "The server cannot be reached. Try again with a connection." }
        return "Something went wrong. Try again."
    }
}

/// The new password, shown once; only Done closes it, so it is not lost by a swipe.
private struct FreshPasswordSheet: View {
    @Environment(\.dismiss) private var dismiss
    let password: NewAppPassword
    @State private var copied = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(verbatim: password.password)
                        .font(.title3.monospaced()).textSelection(.enabled)
                        .accessibilityLabel(Text(verbatim: password.password.replacingOccurrences(of: "-", with: " ")))
                    Button(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") {
                        copy(password.password, secret: true)
                        copied = true
                    }
                } footer: {
                    Text("You can see the password only now, remio does not keep it. Enter it in the app instead of your account password.")
                }
                Section("Connection Details") {
                    LabeledContent("Server") { Text(verbatim: password.serverURL).textSelection(.enabled) }
                    LabeledContent("User Name") { Text(verbatim: password.username).textSelection(.enabled) }
                }
            }
            .navigationTitle(Text("Password for “\(password.name)”"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .interactiveDismissDisabled()
    }
}

/// Copies to the pasteboard; a password expires there after a few minutes and stays on this device.
private func copy(_ text: String, secret: Bool) {
    #if os(iOS)
    if secret {
        UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: text]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
    } else {
        UIPasteboard.general.string = text
    }
    #elseif os(macOS)
    NSPasteboard.general.clearContents()
    if secret {
        // clipboard managers and Universal Clipboard skip concealed and transient items (nspasteboard.org)
        let marks = [NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType"), NSPasteboard.PasteboardType("org.nspasteboard.TransientType")]
        NSPasteboard.general.declareTypes([.string] + marks, owner: nil)
        for m in marks { NSPasteboard.general.setString("", forType: m) }
    }
    NSPasteboard.general.setString(text, forType: .string)
    #endif
}
