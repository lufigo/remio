import RemioCore
import SwiftUI
import YrsBridge

/// What the open note shows besides its text (stage 2, step 5): its properties (the Yjs map `props`, definitions
/// from the server), links and backlinks, the people who can be mentioned, and its files. The properties are read
/// from the document again whenever it changes.
@MainActor @Observable
final class NoteExtras {
    let noteId: String
    private(set) var info: NoteInfo?
    private(set) var people: [NotePerson] = []
    private(set) var taskStates: [String: NoteTaskState] = [:]
    /// The note's property values; a key with null is a row shown empty.
    private(set) var values: [String: JSONValue] = [:]
    private(set) var refs = NoteRefs([])
    private(set) var uploading = 0
    /// A message for the user (an upload or a new property refused).
    var problem: LocalizedStringResource?
    /// The Mac's history sheet over the note (the inspector's footer, ⌥⌘Y).
    var historyShown = false

    @ObservationIgnored private let store: NotesStore
    @ObservationIgnored private weak var document: NoteDocument?
    @ObservationIgnored private var seenVersion = -1
    @ObservationIgnored private var defaultsDone = false

    /// Comments and history, loaded when the information is shown.
    let social: NoteSocial

    init(store: NotesStore, noteId: String) {
        self.store = store
        self.noteId = noteId
        social = NoteSocial(store: store, noteId: noteId)
    }

    var collectionId: String? { store.tree?.node(noteId)?.collectionId }
    var defs: [PropDef] { (info?.properties ?? []).sorted { $0.position < $1.position } }
    /// Definitions the note has a row for, in their order.
    var shown: [PropDef] { defs.filter { values.keys.contains($0.id) } }
    var unused: [PropDef] { defs.filter { !values.keys.contains($0.id) } }

    // MARK: loading

    func load() async {
        async let i = try? store.service.noteInfo(noteId)
        async let p = try? store.service.notePeople(collectionId: collectionId, noteId: noteId)
        info = await i
        people = await p ?? []
        await loadTaskStates()
        applyDefaultsOnce()
    }

    private func loadTaskStates() async {
        guard !refs.tasks.isEmpty, let states = try? await store.service.noteTaskStates(noteId) else { return }
        taskStates = Dictionary(states.map { ($0.taskId, $0) }, uniquingKeysWith: { a, _ in a })
    }

    /// Reads values and references again when the document changed.
    func follow(_ document: NoteDocument) {
        self.document = document
        guard document.loaded, document.sync.version != seenVersion else { return }
        seenVersion = document.sync.version
        let before = refs.tasks
        (values, refs) = document.session.edit(Self.read)
        if refs.tasks != before { Task { await loadTaskStates() } }
        applyDefaultsOnce()
    }

    /// A note made on this device gets the defaults of its properties once (Android: `takeFresh`).
    private func applyDefaultsOnce() {
        guard !defaultsDone, let info, let document, document.loaded, document.sync.synced else { return }
        defaultsDone = true
        guard store.takeFresh(noteId) else { return }
        let today = Date.now.formatted(.iso8601.year().month().day())
        let me = store.meId
        document.session.edit { NoteProps(doc: $0).applyDefaults(info.properties, me: me, today: today) }
        reread()
    }

    private func reread() {
        guard let document else { return }
        (values, refs) = document.session.edit(Self.read)
    }

    private static func read(_ doc: YrsDoc) -> ([String: JSONValue], NoteRefs) {
        (NoteProps(doc: doc).values(), NoteRefs(NoteEdits(doc: doc).tree()))
    }

    // MARK: properties

    func set(_ id: String, _ v: JSONValue?) {
        document?.session.edit { NoteProps(doc: $0).set(id, v) }
        reread()
    }

    /// Adds an empty row for a definition.
    func add(_ def: PropDef) { set(def.id, nil) }

    func remove(_ id: String) {
        document?.session.edit { NoteProps(doc: $0).drop(id) }
        reread()
    }

    /// A new property of the collection, made from this note and added to it.
    func create(name: String, type: String) async {
        guard let collectionId else { return }
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty else { return }
        let id = Uuid7.generate()
        let position = (try? FractionalIndex.between(defs.map(\.position).max(), nil)) ?? "a0"
        do {
            try await store.service.createCollectionProperty(collectionId, id: id, name: String(n.prefix(60)), type: type, position: position)
            info = try? await store.service.noteInfo(noteId)
            set(id, nil)
        } catch {
            problem = if case .server(_, "conflict") = error { "A property with this name already exists." } else { "The server refused the change. Try again." }
        }
    }

    /// What a pill or a row shows for a value; nil when it has none to show.
    func display(_ d: PropDef, _ v: JSONValue?) -> String? {
        switch d.type {
        case "checkbox": return NoteProps.checked(v) ? d.name : nil
        case "multi":
            let m = NoteProps.multi(v)
            return m.isEmpty ? nil : m.joined(separator: ", ")
        case "number": return NoteProps.number(v).map { $0.formatted() }
        case "date":
            let s = NoteProps.text(v)
            guard !s.isEmpty else { return nil }
            return Self.day(s)?.formatted(date: .abbreviated, time: .omitted) ?? s
        case "user":
            let id = NoteProps.text(v)
            return id.isEmpty ? nil : people.first { $0.userId == id }?.displayName ?? (id == store.meId ? nil : id)
        case "note":
            let id = NoteProps.text(v)
            return id.isEmpty ? nil : store.tree.flatMap { $0.node(id)?.title ?? $0.shared(id)?.title }.map(displayTitle)
        default:
            let s = NoteProps.text(v)
            return s.isEmpty ? nil : s
        }
    }

    static func day(_ s: String) -> Date? {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.date(from: String(s.prefix(10)))
    }

    static func dayString(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 2000, c.month ?? 1, c.day ?? 1)
    }

    /// Pills under the title (IphoneVlastnosti): values in the order of the definitions.
    var pills: [(def: PropDef, text: String)] {
        shown.compactMap { d in display(d, values[d.id]).map { (d, $0) } }
    }

    // MARK: files

    func upload(name: String, data: Data) async -> NoteFile? {
        uploading += 1
        defer { uploading -= 1 }
        do {
            return try await store.service.uploadNoteFile(noteId: noteId, name: name, data: data)
        } catch {
            problem = switch error {
            case .server(413, _): "The file is larger than 25 MB."
            case .server(507, _): "The server has no space left for files."
            case .network: "The server cannot be reached. Files need a connection."
            default: "The server refused the file."
            }
            return nil
        }
    }

    func file(_ id: String) async -> Data? { try? await store.service.noteFileBytes(id) }

    /// The bytes of a file block saved where Quick Look can open them: `note-files/<id>/<name>` in the caches folder.
    func localCopy(id: String, name: String) async -> URL? {
        guard UUID(uuidString: id) != nil else { return nil }
        // a folder per file keeps its own name for Quick Look; the name from the note is only a last path part
        let base = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appending(path: "note-files", directoryHint: .isDirectory).appending(path: id.lowercased(), directoryHint: .isDirectory)
        let url = dir.appending(path: base.isEmpty ? "file" : String(base.prefix(120)))
        if FileManager.default.fileExists(atPath: url.path) { return url }
        guard let data = await file(id) else { problem = "The file could not be downloaded."; return nil }
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            return url
        } catch {
            return nil
        }
    }
}
