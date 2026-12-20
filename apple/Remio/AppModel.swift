import CryptoKit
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
    enum Phase: Equatable {
        case launching, signedOut, signedIn(Me)
        var isSignedIn: Bool { if case .signedIn = self { true } else { false } }
    }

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
    /// Tags, members, attachments and the trash, from the same records.
    private(set) var extras = Extras()
    /// Calendars, events and their alarms (D-089), from the same records.
    private(set) var cal = CalData.empty
    /// A change of a series waiting for the scope question (D-103: "Just this one" first).
    var seriesAsk: SeriesAsk?
    /// Booking requests waiting for my approval (D-108), for the badge in the calendars list.
    var bookingPending = 0
    /// Names of list members by list, fetched when a shared list is opened (sync carries only ids).
    private(set) var people: [String: [Person]] = [:]
    /// The last deletion, offered back for a few seconds (D-042: no confirmation, Undo instead).
    private(set) var undo: UndoOffer?
    private var undoTimer: Task<Void, Never>?
    /// The notes module (stage 2, D-065, D-076): the tree over REST, live while its screen is open.
    private(set) var notes: NotesStore?
    /// A task to show in the tasks module (a hit of the notes search); the tasks screen opens it and clears this.
    var taskToOpen: String?
    /// A list or smart list to show in the tasks module (Search Everywhere); the tasks screen opens it and clears this.
    var placeToOpen: Destination?
    /// Lists whose tasks are left out of the calendar (D-094); every list is in by default. Kept on this device only.
    var calTasksOff: Set<String> = Set(UserDefaults.standard.stringArray(forKey: "cal.tasksOff") ?? []) {
        didSet { defaults.set(Array(calTasksOff).sorted(), forKey: "cal.tasksOff") }
    }
    /// An event to show in the calendar (a search hit, an alarm opened); the calendar screen opens it and clears this.
    var eventToOpen: EventTarget?
    /// A note or folder to show in the notes module (Search Everywhere); the notes screen opens it and clears this.
    var noteToOpen: String?
    /// Search Everywhere shown as a sheet (iPad, ⌘K).
    var searchShown = false
    /// What was opened last, newest first, for Search Everywhere with no query (MacHledaniPrazdne).
    private(set) var recents: [Recent] = []
    /// Tasks or notes, switched by a click on "remio" (D-065). Remembered across launches.
    var module: AppModule = .tasks {
        didSet { defaults.set(module.rawValue, forKey: Keys.module) }
    }

    /// Notes stay hidden in release builds until they are checked on devices (APPLE.md, stage 2); Debug builds show
    /// them, on the Mac as well (D-082).
    static var notesEnabled: Bool {
        #if DEBUG
        true
        #else
        false
        #endif
    }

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
        if Self.notesEnabled, let m = defaults.string(forKey: Keys.module).flatMap(AppModule.init(rawValue:)) { module = m }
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
        await api?.logout()
        await forgetAccount()
    }

    private func forgetAccount() async {
        await stopSync()
        replanTask?.cancel()
        await reminders.clear()
        tokens.save(nil)
        try? database?.eraseAll()
        try? FileManager.default.removeItem(at: Self.filesDir)
        defaults.removeObject(forKey: Keys.me)
        defaults.removeObject(forKey: Keys.recents)
        recents = []
        api = nil
        expired = false
        phase = .signedOut
    }

    // MARK: sync

    /// Sync now: the Sync button, pull to refresh, the app coming to the foreground.
    func syncNow() {
        guard let engine else { return }
        Task {
            await engine.sync()
            await uploadPending()
        }
    }

    /// Syncs and waits until the screens have what came: after a REST call that made records on the server.
    func sync() async {
        guard let engine else { return }
        await engine.sync()
        if let recs = try? await database?.allRecords() { lastRecords = recs; rebuild() }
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
        let cache = DatabaseNotesCache(database)
        let peer = NotePeer(name: me.displayName, color: NotePalette.color(for: me.id))
        notes = NotesStore(service: api, cache: cache) { id in
            NoteDocument(id: id, channel: NoteSocket(api: api), cache: cache, me: peer)
        }
        notes?.meId = me.id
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
        extras = Extras()
        cal = .empty
        seriesAsk = nil
        people = [:]
        undo = nil
        await notes?.closeNote()
        notes = nil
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
        let more = Extras(records: lastRecords)
        if more != extras { extras = more }
        let calendar = CalData(records: lastRecords, userId: userId ?? "")
        if calendar != cal { cal = calendar }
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
        let now = Date()
        let planned = Reminders.merge(Reminders.plan(library.allTasks, userId: userId, now: now, allDayTime: allDayTime),
                                      Reminders.planEvents(cal, now: now))
        await reminders.apply(planned)
        #if os(macOS)
        AlarmClock.shared.plan(planned) // the window with a sound while remio runs (D-082)
        #endif
    }

    /// Complete or Snooze on a notification, or the notification opened. Waits until the change is stored and sent,
    /// because an action answered from the lock screen may run with the app in the background.
    func answerReminder(taskId: String, key: String, kind: ReminderKind, at: Int, action: String,
                        snoozeMinutes: Int = Reminders.snoozeMinutes) async {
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
            if kind == .due && !task.isDone { edits = [Edits.snooze(task, minutes: snoozeMinutes)] } // snoozing the early reminder only dismisses it
        default:
            break
        }
        if !edits.isEmpty { try? await engine.commit(edits) }
        await engine.sync()
    }

    /// An event's alarm opened: its repeats stop and the calendar shows the occurrence.
    func answerEventReminder(eventId: String, rid: String?, key: String, at: Int) async {
        reminders.acknowledge(key: key, at: at)
        await start()
        guard AppModel.notesEnabled else { return }
        module = .calendar
        eventToOpen = EventTarget(id: eventId, rid: rid)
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

    /// Like [commit], but waits for the sync and returns the server's reason when it refused the change.
    func commitAndWait(_ edits: [Edit]) async -> String? {
        guard let engine, !edits.isEmpty else { return nil }
        do {
            try await engine.commit(edits)
            await engine.sync()
        } catch { return "storage" }
        if case .failed(let code) = await engine.state { return code }
        return nil
    }

    /// Stores the edits locally (visible at once through the records stream) and syncs.
    func commit(_ edits: [Edit]) {
        guard let engine, !edits.isEmpty else { return }
        Task {
            do {
                try await engine.commit(edits)
                await engine.sync()
                await uploadPending()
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

    /// Drag & drop among the rows as shown (open tasks of one list), `to` in `onMove` terms.
    func move(_ rows: [TaskItem], from: Int, to: Int) {
        guard rows.indices.contains(from), let pos = Reorder.position(from: from, to: to, in: rows.map(\.position)) else { return }
        commit([Edits.move(rows[from], to: pos)])
    }

    /// Move Up (-1) or Down (+1) among the open tasks of its list, for the keyboard and VoiceOver.
    func nudge(_ task: TaskItem, by step: Int) {
        let rows = library.open(in: task.listId)
        guard let i = rows.firstIndex(where: { $0.id == task.id }) else { return }
        move(rows, from: i, to: step < 0 ? i - 1 : i + 2)
    }

    func canNudge(_ task: TaskItem, by step: Int) -> Bool {
        guard task.parentId == nil, !task.isDone else { return false }
        let rows = library.open(in: task.listId)
        guard let i = rows.firstIndex(where: { $0.id == task.id }) else { return false }
        return step < 0 ? i > 0 : i < rows.count - 1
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
        if let action = offer.action { action() } else { commit(offer.edits) }
    }

    /// Undo for something outside the synced records (a note or folder in the trash, D-042).
    func offerUndo(_ message: String, action: @escaping @MainActor () -> Void) {
        offerUndo(message, [], action: action)
    }

    func offerUndo(_ message: String, edits: [Edit]) { offerUndo(message, edits, action: nil) }

    private func offerUndo(_ message: String, _ edits: [Edit], action: (@MainActor () -> Void)? = nil) {
        undo = UndoOffer(message: message, edits: edits, action: action)
        undoTimer?.cancel()
        undoTimer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled { self?.undo = nil }
        }
    }

    // MARK: smart entry, tags, assignment (step 6)

    /// A typed line: smart entry picks date, time, repeat, #tags and !priority (D-043). `defaults` are what a smart
    /// list needs for the task to show up there; what the line says wins.
    @discardableResult
    func addSmartTask(_ line: String, to listId: String, defaults: [String: JSONValue] = [:]) -> String? {
        guard !line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let parsed = SmartEntry.parse(line, today: Day(library.today) ?? Day.today())
        var (id, edits) = Edits.smartTask(parsed, listId: listId, position: library.nextTaskPosition(in: listId),
                                          existingTags: extras.tags[listId] ?? [])
        for (k, v) in defaults where edits[0].fields[k] == nil { edits[0].fields[k] = v }
        commit(edits)
        return id
    }

    func addSubtask(_ title: String, to parent: TaskItem) {
        guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        let last = library.subtasks[parent.id]?.map(\.position).max()
        let pos = (try? FractionalIndex.between(last, nil)) ?? "a0"
        commit([Edits.newTask(id: Uuid7.generate(), listId: parent.listId, title: title, position: pos, fields: ["parent_id": .string(parent.id)])])
    }

    func toggleTag(_ tag: Tag, on task: TaskItem) {
        if let link = extras.taskTags[task.id]?.first(where: { $0.tagId == tag.id }) {
            commit([Edits.removeTag(link, listId: task.listId)])
        } else {
            commit([Edits.addTag(tag.id, to: task)])
        }
    }

    /// A tag by name: an existing one of the list is reused.
    func addTag(named raw: String, to task: TaskItem) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "")
        guard !name.isEmpty else { return }
        if let t = extras.tags[task.listId]?.first(where: { $0.name.lowercased() == name.lowercased() }) {
            if !(extras.taskTags[task.id] ?? []).contains(where: { $0.tagId == t.id }) { commit([Edits.addTag(t.id, to: task)]) }
            return
        }
        let id = Uuid7.generate()
        commit([Edits.newTag(id: id, listId: task.listId, name: name), Edits.addTag(id, to: task)])
    }

    func assign(_ task: TaskItem, to userId: String?) { commit([Edits.assign(task, to: userId)]) }

    // MARK: sharing (D-023)

    func name(of userId: String) -> String? {
        if userId == self.userId, case .signedIn(let me) = phase { return me.displayName }
        return people.values.lazy.flatMap { $0 }.first { $0.id == userId }?.displayName
    }

    func loadMembers(_ listId: String) async {
        guard let api, let p = try? await api.members(of: listId) else { return }
        people[listId] = p
    }

    func searchPeople(_ q: String) async -> [Person] {
        guard let api, q.trimmingCharacters(in: .whitespaces).count >= 2 else { return [] }
        return (try? await api.searchUsers(q.trimmingCharacters(in: .whitespaces))) ?? []
    }

    func addMember(_ person: Person, to listId: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.addMember(person.id, to: listId)
        await loadMembers(listId)
        await engine?.sync()
    }

    /// The owner removes a member; a member passing their own id leaves the list.
    func removeMember(_ userId: String, from listId: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.removeMember(userId, from: listId)
        await loadMembers(listId)
        await engine?.sync()
    }

    // MARK: trash (D-042)

    func restore(_ item: TrashItem) {
        if item.kind == .task, let rec = lastRecords.first(where: { $0.id == item.id }) {
            // subtasks deleted with it come back with it
            let children = lastRecords.filter { $0.entity == Entities.task && $0.isDeleted && $0.fields["parent_id"]?.v == .string(rec.id) }
            commit(Edits.restore(item) + children.map { Edit(entity: Entities.task, id: $0.id, listId: $0.listId, restore: true) })
        } else {
            commit(Edits.restore(item))
        }
    }

    // MARK: settings and the account

    var me: Me? { if case .signedIn(let me) = phase { me } else { nil } }

    /// The time an all-day reminder rings (the account's preference, 09:00 by default).
    var allDayTime: (hour: Int, minute: Int) {
        let p = (me?.prefs?.allDayTime ?? "09:00").split(separator: ":").compactMap { Int($0) }
        return p.count == 2 ? (p[0], p[1]) : (9, 0)
    }

    func updateMe(displayName: String? = nil, allDayTime: String? = nil, notifyAssigned: Bool? = nil) async throws(APIError) {
        guard let api else { throw .signedOut }
        let me = try await api.updateMe(displayName: displayName, allDayTime: allDayTime, notifyAssigned: notifyAssigned)
        remember(me)
        phase = .signedIn(me)
        scheduleReplan()
    }

    func changePassword(current: String?, new: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.changePassword(current: current, new: new)
        if let me = try? await api.me() { remember(me); phase = .signedIn(me) }
    }

    /// D-069: deletes the account on the server, then everything of it on this device.
    func deleteAccount(password: String?) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.deleteAccount(password: password)
        await forgetAccount()
    }

    // MARK: attachments

    static var filesDir: URL { URL.applicationSupportDirectory.appending(path: "remio/files", directoryHint: .isDirectory) }
    private var uploading: Set<String> = []

    func localFile(_ id: String) -> URL { Self.filesDir.appending(path: id) }

    /// Keeps a copy here, writes the record and uploads the bytes once the record reached the server.
    func attach(_ data: Data, filename: String, mime: String, to task: TaskItem) {
        let id = Uuid7.generate()
        do {
            try FileManager.default.createDirectory(at: Self.filesDir, withIntermediateDirectories: true)
            try data.write(to: localFile(id), options: [.atomic, .completeFileProtection])
        } catch {
            syncState = .failed("storage")
            return
        }
        let sha = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        commit([Edits.newAttachment(id: id, task: task, filename: filename, mime: mime, size: data.count, sha256: sha)])
    }

    func deleteAttachment(_ a: Attachment) {
        commit([Edits.deleteAttachment(a)])
        offerUndo(String(localized: "Attachment deleted"), [Edit(entity: Entities.attachment, id: a.id, listId: a.listId, restore: true)])
    }

    /// The file to show: the local copy, else downloaded into the cache.
    func file(for a: Attachment) async throws(APIError) -> URL {
        let local = localFile(a.id)
        if FileManager.default.fileExists(atPath: local.path) { return named(local, a) }
        guard let api else { throw .signedOut }
        let data = try await api.downloadAttachment(a.id)
        do {
            try FileManager.default.createDirectory(at: Self.filesDir, withIntermediateDirectories: true)
            try data.write(to: local, options: [.atomic, .completeFileProtection])
        } catch { throw .decoding("storage") }
        return named(local, a)
    }

    /// A copy under the real file name, so Quick Look and sharing show it.
    private func named(_ url: URL, _ a: Attachment) -> URL {
        let dir = URL.temporaryDirectory.appending(path: a.id, directoryHint: .isDirectory)
        let safe = a.filename.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: ":", with: "_")
        let out = dir.appending(path: safe.isEmpty ? "file" : safe)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? FileManager.default.removeItem(at: out)
        try? FileManager.default.copyItem(at: url, to: out)
        return out
    }

    /// Bytes of attachments this device created whose file the server does not have yet. A record not pushed yet
    /// answers 404 and is tried again after the next sync.
    private func uploadPending() async {
        guard let api else { return }
        for list in extras.attachments.values {
            for a in list where !a.uploaded && !uploading.contains(a.id) {
                let url = localFile(a.id)
                guard let data = try? Data(contentsOf: url) else { continue }
                uploading.insert(a.id)
                do { try await api.uploadAttachment(a.id, data: data) } catch {
                    // a plain `if case`, the `catch .server(...) where` form crashed the compiler of Xcode 26.6
                    if case .server(let status, _) = error, status == 422 || status == 413 {
                        commit([Edits.deleteAttachment(a)]) // the server will never take this file
                    }
                }
                uploading.remove(a.id)
            }
        }
    }

    // MARK: private

    private enum Keys {
        static let server = "server"
        static let me = "me"
        static let module = "module"
        static let recents = "recents"
    }

    // MARK: recently opened

    /// Remembers a task, note or list as just opened; the eight newest are kept on this device.
    func opened(_ r: Recent) {
        if recents.isEmpty { recents = (defaults.stringArray(forKey: Keys.recents) ?? []).compactMap(Recent.init(key:)) }
        guard recents.first != r else { return }
        recents.removeAll { $0 == r }
        recents.insert(r, at: 0)
        recents = Array(recents.prefix(8))
        defaults.set(recents.map(\.key), forKey: Keys.recents)
    }

    /// The remembered ones, read on first use.
    func loadRecents() {
        if recents.isEmpty { recents = (defaults.stringArray(forKey: Keys.recents) ?? []).compactMap(Recent.init(key:)) }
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
    var action: (@MainActor () -> Void)?

    static func == (a: UndoOffer, b: UndoOffer) -> Bool { a.id == b.id }
}

/// The two apps in one (D-054, D-065).
enum AppModule: String {
    case tasks, notes, calendar
    var title: LocalizedStringResource {
        switch self {
        case .tasks: "Tasks"
        case .notes: "Notes"
        case .calendar: "Calendar"
        }
    }
}

/// Something opened, for the recents of Search Everywhere.
enum Recent: Hashable {
    case task(String), note(String), list(String)

    var key: String {
        switch self {
        case .task(let id): "t:" + id
        case .note(let id): "n:" + id
        case .list(let id): "l:" + id
        }
    }

    init?(key: String) {
        let id = String(key.dropFirst(2))
        guard !id.isEmpty else { return nil }
        switch key.prefix(2) {
        case "t:": self = .task(id)
        case "n:": self = .note(id)
        case "l:": self = .list(id)
        default: return nil
        }
    }
}
