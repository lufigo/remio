import Foundation
import YrsBridge

/// Values of a note's properties: the Yjs map `props`, key = definition id (D-062; Android: `NoteProps`). A key
/// with a null value is a row the note shows empty. Call inside `HocuspocusSession.edit`.
public struct NoteProps {
    static let map = "props"
    let doc: YrsDoc

    public init(doc: YrsDoc) { self.doc = doc }

    public func values() -> [String: JSONValue] {
        (try? JSONDecoder().decode([String: JSONValue].self, from: Data(doc.mapJson(name: Self.map).utf8))) ?? [:]
    }

    /// Empty strings and lists are stored as null, like on the web.
    public func set(_ id: String, _ v: JSONValue?) {
        let empty: Bool = switch v {
        case nil, .null?: true
        case .string(let s)?: s.isEmpty
        case .array(let a)?: a.isEmpty
        default: false
        }
        try? doc.mapSet(name: Self.map, key: id, jsonValue: empty ? "null" : NoteEdits.json(v!))
    }

    public func drop(_ id: String) { doc.mapRemove(name: Self.map, key: id) }

    /// Gives a new note the defaults of its properties, without touching keys it has.
    public func applyDefaults(_ defs: [PropDef], me: String, today: String) {
        let have = values()
        for d in defs {
            guard let dv = d.defaultValue, dv != .null, have[d.id] == nil else { continue }
            set(d.id, Self.resolveDefault(dv, me: me, today: today))
        }
    }

    /// `@today` and `@author` are resolved when a note is made.
    public static func resolveDefault(_ v: JSONValue, me: String, today: String) -> JSONValue {
        switch v.string {
        case "@today": .string(today)
        case "@author": .string(me)
        default: v
        }
    }

    // What an editor shows for a stored value; anything that does not fit the type reads as empty.
    public static func text(_ v: JSONValue?) -> String { v?.string ?? "" }
    public static func number(_ v: JSONValue?) -> Double? { if case .number(let n)? = v, n.isFinite { n } else { nil } }
    public static func checked(_ v: JSONValue?) -> Bool { v?.bool == true }
    public static func multi(_ v: JSONValue?) -> [String] { if case .array(let a)? = v { a.compactMap(\.string) } else { [] } }
}

/// What a note points to from its text: links to other notes and the tasks it was made from.
public struct NoteRefs: Equatable, Sendable {
    public struct Ref: Hashable, Sendable { public var id: String; public var title: String }
    public var notes: [Ref] = []
    public var tasks: [Ref] = []

    public init(_ tree: [XNode]) {
        var seenNotes = Set<String>(), seenTasks = Set<String>()
        func walk(_ nodes: [XNode]) {
            for case .el(let e) in nodes {
                if e.tag == "noteLink", let id = e.str("noteId"), seenNotes.insert(id).inserted { notes.append(Ref(id: id, title: e.str("title") ?? "")) }
                if e.tag == "taskRef", let id = e.str("taskId"), seenTasks.insert(id).inserted { tasks.append(Ref(id: id, title: e.str("title") ?? "")) }
                walk(e.children)
            }
        }
        walk(tree)
    }
}

/// Colours of people in a note, the web editor's six (its cursor CSS finds them by index); one per user, the same on
/// every device.
public enum NotePalette {
    public static let colors = ["#0a7aff", "#ff3b30", "#34c759", "#af52de", "#ff9500", "#00a3a3"]

    public static func color(for userId: String) -> String {
        var h: Int32 = 0 // Java's String.hashCode, so a user keeps one colour wherever it is computed
        for u in userId.utf16 { h = h &* 31 &+ Int32(u) }
        let n = Int32(colors.count)
        return colors[Int(((h % n) + n) % n)]
    }
}
