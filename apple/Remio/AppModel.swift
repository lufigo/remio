import Foundation
import RemioCore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// A server that answered: its address, version and how to sign in to it (D-075).
struct ServerProbe: Equatable {
    let url: URL
    let version: String?
    let config: AuthConfig
    var host: String { ServerAddress.display(url) }
}

/// App state: the server, the session and the local database. Signing in follows D-075, tokens live in the Keychain.
@Observable
final class AppModel {
    enum Phase: Equatable { case launching, signedOut, signedIn(Me) }

    private(set) var phase: Phase = .launching
    /// The session ended on the server (refresh token rejected): the sign-in screen says so.
    private(set) var expired = false
    private(set) var serverURL: URL?
    private(set) var api: APIClient?
    /// Sync (SYNC.md): state of the last round and live counts of the local database.
    private(set) var syncState: SyncState = .idle
    private(set) var summary = SyncSummary()
    /// Lists and tasks for the screens, rebuilt after every local write.
    private(set) var library = Library(today: Day.today().description)
    /// The last deletion, offered back for a few seconds (D-042: no confirmation, Undo instead).
    private(set) var undo: UndoOffer?
    private var undoTimer: Task<Void, Never>?

    private let tokens: TokenStore = KeychainTokenStore()
    private let defaults = UserDefaults.standard
    private var database: AppDatabase?
    private var engine: SyncEngine?
    private var liveTask: Task<Void, Never>?
    private var summaryTask: Task<Void, Never>?
    private var recordsTask: Task<Void, Never>?
    private var lastRecords: [Rec] = []
    private var active = true

    /// Plain HTTP only to this machine and only in Debug builds, to test against `docker compose` (D-022).
    static var allowLocalHTTP: Bool {
        #if DEBUG
        true
        #else
        false
        #endif
    }

    init() {
        serverURL = defaults.url(forKey: Keys.server)
    }

    /// Runs once; the scene and a notification answered from the background (the app launched without a window) both wait for it.
    func start() async {
        if let starting { return await starting.value }
        let t = Task { await load() }
        starting = t
        await t.value
    }

    private var starting: Task<Void, Never>?

    private func load() async {
        database = try? AppDatabase.onDisk(at: URL.applicationSupportDirectory.appending(path: "remio/remio.sqlite"))
        guard let url = serverURL, tokens.load() != nil else {
            phase = .signedOut
            return
        }
        let api = client(for: url)
        self.api = api
        if let cached = cachedMe { // offline-first: the last known account, local data at once
            phase = .signedIn(cached)
            startSync(api, me: cached)
        }
        do {
            let me = try await api.me()
            remember(me)
            phase = .signedIn(me)
            if engine == nil { startSync(api, me: me) }
        } catch .signedOut {
            sessionEnded()
        } catch {
            if cachedMe == nil { phase = .signedOut }
        }
    }

    // MARK: sign-in

    func probe(_ input: String) async throws -> ServerProbe {
        let url = try ServerAddress.normalize(input, allowLocalHTTP: Self.allowLocalHTTP)
        let api = APIClient(server: url, tokens: MemoryTokenStore())
        let health = try await api.health()
        let config = try await api.authConfig()
        return ServerProbe(url: url, version: health.version, config: config)
    }

    func signIn(_ server: ServerProbe, email: String, password: String) async throws(APIError) {
        let api = client(for: server.url)
        try await api.login(email: email.trimmingCharacters(in: .whitespaces), password: password, device: Self.device)
        try await finishSignIn(api, server: server.url)
    }

    func register(_ server: ServerProbe, name: String, email: String, password: String) async throws(APIError) -> APIClient.Registration {
        let api = client(for: server.url)
        let r = try await api.register(name: name.trimmingCharacters(in: .whitespaces), email: email.trimmingCharacters(in: .whitespaces),
                                       password: password, device: Self.device)
        if r == .signedIn { try await finishSignIn(api, server: server.url) }
        return r
    }

    /// OIDC button: the authorization code from ASWebAuthenticationSession, exchanged for remio tokens.
    func signInOIDC(_ server: ServerProbe, request: OIDCRequest, callback: URL) async throws(APIError) {
        guard let code = request.code(from: callback) else { throw .server(status: 400, code: "denied") }
        let api = client(for: server.url)
        try await api.exchange(code: code, verifier: request.verifier, redirectURI: request.redirectURI, device: Self.device)
        try await finishSignIn(api, server: server.url)
    }

    func forgotPassword(_ server: ServerProbe, email: String) async throws(APIError) -> Bool {
        try await APIClient(server: server.url, tokens: MemoryTokenStore()).forgotPassword(email: email.trimmingCharacters(in: .whitespaces))
    }

    func resendVerification(_ server: ServerProbe, email: String) async throws(APIError) {
        try await APIClient(server: server.url, tokens: MemoryTokenStore()).resendVerification(email: email.trimmingCharacters(in: .whitespaces))
    }

    /// Signs this device out and forgets the account's local data, unsent changes too.
    func signOut() async {
        await stopSync()
        replanTask?.cancel()
        await reminders.clear()
        await api?.logout()
        tokens.save(nil)
        try? database?.eraseAll()
        defaults.removeObject(forKey: Keys.me)
        api = nil
        expired = false
        phase = .signedOut
    }

    // MARK: sync

    /// Sync now: the Sync button, pull to refresh, the app coming to the foreground.
    func syncNow() {
        guard let engine else { return }
        Task { await engine.sync() }
    }

    /// The app is in front: sync and keep the SSE connection. In the background it closes (silent push comes later, step 5).
    func setActive(_ isActive: Bool) {
        active = isActive
        guard engine != nil else { return }
        if isActive {
            rebuild() // the day may have changed while the app was away
            syncNow()
            startLive()
        } else {
            liveTask?.cancel()
            liveTask = nil
        }
    }

    private func startSync(_ api: APIClient, me: Me) {
        guard engine == nil, let database, let deviceId = tokens.load()?.deviceId ?? me.deviceId else { return }
        do {
            engine = try SyncEngine.open(db: database, api: api, deviceId: deviceId, onState: { [weak self] s in
                Task { @MainActor in self?.syncState = s }
            })
        } catch {
            syncState = .failed("storage")
            return
        }
        summaryTask = Task { [weak self] in
            do {
                for try await s in database.summaries() { self?.summary = s }
            } catch {}
        }
        recordsTask = Task { [weak self] in
            do {
                for try await recs in database.recordChanges() {
                    self?.lastRecords = recs
                    self?.rebuild()
                }
            } catch {}
        }
        syncNow()
        if active { startLive() }
        Task { await registerPush() }
    }

    private func startLive() {
        guard liveTask == nil, let engine else { return }
        liveTask = Task { await engine.runLive() }
    }

    private func stopSync() async {
        liveTask?.cancel()
        summaryTask?.cancel()
        recordsTask?.cancel()
        liveTask = nil
        summaryTask = nil
        recordsTask = nil
        lastRecords = []
        library = Library(today: Day.today().description)
        undo = nil
        let engine = self.engine
        self.engine = nil
        await engine?.finish()
        syncState = .idle
        summary = SyncSummary()
    }

    // MARK: tasks and lists

    var userId: String? { if case .signedIn(let me) = phase { me.id } else { nil } }

    private func rebuild() {
        let next = Library(records: lastRecords, today: Day.today().description)
        if next != library { library = next }
        scheduleReplan()
    }

    // MARK: reminders (D-006, D-070)

    let reminders = ReminderScheduler()
    private var replanTask: Task<Void, Never>?
    private var pushToken: String?

    /// Re-plans a moment after the last change, so a sync page or typing does not re-plan for every record.
    func scheduleReplan() {
        replanTask?.cancel()
        replanTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(800))
            guard !Task.isCancelled else { return }
            await self?.replanNow()
        }
    }

    func replanNow() async {
        guard let userId, engine != nil else { return } // an expired session keeps what was planned
        await reminders.apply(Reminders.plan(library.allTasks, userId: userId, now: Date()))
    }

    /// Complete or Snooze on a notification, or the notification opened. Waits until the change is stored and sent,
    /// because an action answered from the lock screen may run with the app in the background.
    func answerReminder(taskId: String, key: String, kind: ReminderKind, at: Int, action: String) async {
        reminders.acknowledge(key: key, at: at)
        await start()
        guard let userId, let engine else { return }
        if lastRecords.isEmpty, let recs = try? await database?.allRecords() { lastRecords = recs; rebuild() }
        guard let task = library.task(taskId) else { return }
        var edits: [Edit] = []
        switch action {
        case ReminderScheduler.completeAction:
            if !task.isDone { edits = Edits.toggleDone(task, userId: userId, today: Day.today().description) } // a stale one must not reopen it
        case ReminderScheduler.snoozeAction:
            if kind == .due && !task.isDone { edits = [Edits.snooze(task)] } // snoozing the early reminder only dismisses it
        default:
            break
        }
        if !edits.isEmpty { try? await engine.commit(edits) }
        await engine.sync()
    }

    /// A silent push or a background refresh: pull, then re-plan with what came.
    func backgroundSync() async {
        await start()
        guard let engine else { return }
        await engine.sync()
        if let recs = try? await database?.allRecords() { lastRecords = recs; rebuild() }
        await replanNow()
    }

    func setPushToken(_ token: String) {
        pushToken = token
        Task { await registerPush() }
    }

    private func registerPush() async {
        guard let pushToken, let api, case .signedIn(let me) = phase, let deviceId = tokens.load()?.deviceId ?? me.deviceId else { return }
        try? await api.registerPush(deviceId: deviceId, token: pushToken)
    }

    /// Stores the edits locally (visible at once through the records stream) and syncs.
    func commit(_ edits: [Edit]) {
        guard let engine, !edits.isEmpty else { return }
        Task {
            do {
                try await engine.commit(edits)
                await engine.sync()
            } catch {
                syncState = .failed("storage")
            }
        }
    }

    /// Returns the new task's id, nil for a blank title.
    @discardableResult
    func addTask(_ title: String, to listId: String, fields: [String: JSONValue] = [:]) -> String? {
        guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let id = Uuid7.generate()
        commit([Edits.newTask(id: id, listId: listId, title: title, position: library.nextTaskPosition(in: listId), fields: fields)])
        return id
    }

    func update(_ task: TaskItem, _ fields: [String: JSONValue]) { commit([Edits.set(task, fields)]) }

    func toggleDone(_ task: TaskItem) {
        guard let userId else { return }
        commit(Edits.toggleDone(task, userId: userId, today: library.today))
    }

    func delete(_ task: TaskItem) {
        let all = [task] + (library.subtasks[task.id] ?? [])
        commit(Edits.delete(all))
        offerUndo(String(localized: "Task deleted"), Edits.restore(all))
    }

    @discardableResult
    func createList(name: String, color: String) -> String? {
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let id = Uuid7.generate()
        commit([Edits.newList(id: id, name: name, color: color, position: library.nextListPosition)])
        return id
    }

    func updateList(_ list: TaskList, name: String, color: String) {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty, n != list.name || color != list.color else { return }
        commit([Edit(entity: Entities.list, id: list.id, listId: list.id, fields: ["name": .string(n), "color": .string(color)])])
    }

    func delete(_ list: TaskList) {
        commit([Edit(entity: Entities.list, id: list.id, listId: list.id, delete: true)])
        offerUndo(String(localized: "List deleted"), [Edit(entity: Entities.list, id: list.id, listId: list.id, restore: true)])
    }

    func completeAll(in listId: String) {
        guard let userId else { return }
        commit(library.open(in: listId).flatMap { Edits.toggleDone($0, userId: userId, today: library.today) })
    }

    func undoLast() {
        guard let offer = undo else { return }
        undo = nil
        undoTimer?.cancel()
        commit(offer.edits)
    }

    private func offerUndo(_ message: String, _ edits: [Edit]) {
        undo = UndoOffer(message: message, edits: edits)
        undoTimer?.cancel()
        undoTimer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled { self?.undo = nil }
        }
    }

    // MARK: private

    private enum Keys {
        static let server = "server"
        static let me = "me"
    }

    private func client(for url: URL) -> APIClient {
        APIClient(server: url, tokens: tokens, onSignedOut: { [weak self] in
            Task { @MainActor in self?.sessionEnded() }
        })
    }

    private func finishSignIn(_ api: APIClient, server: URL) async throws(APIError) {
        let me = try await api.me()
        if serverURL != server { try? database?.eraseAll() } // another server: nothing of the old one may stay
        serverURL = server
        defaults.set(server, forKey: Keys.server)
        remember(me)
        self.api = api
        expired = false
        phase = .signedIn(me)
        await stopSync()
        startSync(api, me: me)
    }

    private func sessionEnded() {
        guard phase != .signedOut else { return }
        Task { await stopSync() } // unsent changes stay queued for the next sign-in to the same server
        expired = true
        api = nil
        phase = .signedOut
    }

    private func remember(_ me: Me) {
        defaults.set(try? JSONEncoder().encode(me), forKey: Keys.me)
    }

    private var cachedMe: Me? {
        defaults.data(forKey: Keys.me).flatMap { try? JSONDecoder().decode(Me.self, from: $0) }
    }

    static var device: DeviceInfo {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        #if canImport(UIKit)
        let name = UIDevice.current.name
        #else
        let name = Host.current().localizedName ?? "Mac"
        #endif
        return DeviceInfo(name: name, platform: "ios", appVersion: version)
    }
}

struct UndoOffer: Identifiable, Equatable {
    let id = UUID()
    let message: String
    let edits: [Edit]
}
