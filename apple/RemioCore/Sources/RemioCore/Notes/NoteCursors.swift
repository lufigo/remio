import Foundation
import YrsBridge

/// Carets shared with the others in a note: a flat offset of the editor (`NoteFlow`) to a Yjs relative position and
/// back. Inside text a position sticks to the character before it (Yjs assoc -1, as the web editor's carets);
/// between atoms or in an empty paragraph it points at a child of the block. Call inside `HocuspocusSession.edit`.
public enum NoteCursors {
    /// The node and index a flat offset stands for, and whether it sticks to what precedes it.
    public static func target(_ flow: NoteFlow, _ offset: Int) -> (path: [Int], index: Int, before: Bool)? {
        guard let (i, o) = flow.locate(offset) else { return nil }
        let p = flow.paras[i]
        guard p.isText else { return (Array(p.path.dropLast()), p.path.last! + (o == 0 ? 0 : 1), false) }
        if let t = p.parts.first(where: { $0.atom == nil && $0.start < o && o <= $0.end }) ?? p.parts.first(where: { $0.atom == nil && $0.start == o }) {
            return (p.path + [t.index], o - t.start, true)
        }
        return (p.path, p.parts.first { $0.start >= o }?.index ?? p.parts.count, false)
    }

    /// The flat offset of a node and index, nil when no paragraph shows that node.
    public static func offset(_ flow: NoteFlow, path: [Int], index: Int) -> Int? {
        for p in flow.paras {
            if p.path == path {
                return p.start + (index < p.parts.count ? p.parts[index].start : p.length)
            }
            if p.path.count == path.count - 1, Array(path.dropLast()) == p.path, let part = p.parts.first(where: { $0.index == path.last! }) {
                return p.start + part.start + min(max(0, index), part.end - part.start)
            }
        }
        // a position between blocks: the start of the first paragraph at or after it, else the end of the last inside
        let inside = flow.paras.filter { $0.path.count > path.count && Array($0.path.prefix(path.count)) == path }
        if let next = inside.first(where: { $0.path[path.count] >= index }) { return next.start }
        if let last = inside.last { return last.start + last.length }
        return nil
    }

    public static func sticky(_ doc: YrsDoc, _ flow: NoteFlow, offset: Int) -> String? {
        guard let t = target(flow, offset) else { return nil }
        return try? doc.stickyIndex(fragment: NoteEdits.frag, path: t.path.map { UInt32($0) }, index: UInt32(t.index), before: t.before)
    }

    public static func resolve(_ doc: YrsDoc, _ flow: NoteFlow, _ json: String) -> Int? {
        guard let p = doc.stickyResolve(fragment: NoteEdits.frag, json: json) else { return nil }
        return offset(flow, path: p.path.map { Int($0) }, index: Int(p.index))
    }
}
