import Foundation
import YrsBridge

/// What the "Aa" panel turns a paragraph into (the web editor's blocks, D-063).
public enum NoteStyle: String, CaseIterable, Sendable {
    case heading1, heading2, heading3, body, code, bullets, numbered, checklist, quote, callout
}

/// Marks the editor switches on and off (Tiptap names).
public enum NoteMark: String, CaseIterable, Sendable {
    case bold, italic, underline, strike
}

/// Edits of the note document in the terms of the editor's flat text (`NoteFlow`), following the schema of the web
/// editor (D-064, D-076; Android: `NoteOps`). Every edit reads the current tree from the document first and changes
/// it through the Yrs bridge. Call it inside `HocuspocusSession.edit`, which holds the session's lock.
/// A refused edit returns nil (or throws `Refused`) and leaves the document as it was.
public struct NoteEdits {
    public struct Refused: Error {}

    static let frag = "default"
    let doc: YrsDoc

    public init(doc: YrsDoc) { self.doc = doc }

    public func tree() -> [XNode] { NoteSchema.parse(doc.fragmentJson(name: Self.frag)) }
    public func flow() -> NoteFlow { NoteFlow(tree()) }

    // MARK: - Text

    /// Replaces `length` characters at `location` with `text` (line breaks in it become new paragraphs) and returns
    /// where the caret goes. `marks` are the marks typed text takes; nil takes those at the position.
    @discardableResult
    public func replace(_ location: Int, _ length: Int, with text: String, marks: [String: JSONValue]? = nil) -> NoteCaret? {
        ensureBlock()
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
            .components(separatedBy: "\n")
        do {
            var caret: NoteCaret
            if length > 0 {
                caret = try delete(location, length)
            } else {
                caret = try self.caret(at: location)
            }
            for (i, line) in lines.enumerated() {
                if i > 0 { caret = try enter(caret) }
                if !line.isEmpty { caret = try insert(line, at: caret, marks: marks) }
            }
            return caret
        } catch {
            return nil
        }
    }

    /// Enter at `location`: splits the paragraph (a new list item in a list, a paragraph after a heading's end), ends a
    /// list on an empty item, adds a line in a code block.
    public func enter(at location: Int) -> NoteCaret? {
        ensureBlock()
        return try? enter(caret(at: location))
    }

    public func caret(at location: Int) throws -> NoteCaret {
        let f = flow()
        guard let (i, o) = f.locate(location) else { throw Refused() }
        return NoteCaret(path: f.paras[i].path, offset: o)
    }

    private func para(_ caret: NoteCaret) throws -> NotePara {
        guard let p = flow().paras.first(where: { $0.path == caret.path }) else { throw Refused() }
        return p
    }

    private func insert(_ s: String, at caret: NoteCaret, marks: [String: JSONValue]?) throws -> NoteCaret {
        let p = try para(caret)
        guard p.isText else {
            // typing next to a block without text (an image, a rule) starts a paragraph before or after it
            let parent = Array(p.path.dropLast())
            let at = p.path.last! + (caret.offset == 0 ? 0 : 1)
            try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(at), tag: "paragraph", attrs: [])
            return try insert(s, at: NoteCaret(path: parent + [at], offset: 0), marks: marks)
        }
        let o = caret.offset
        if p.parts.contains(where: { $0.atom != nil && o > $0.start && o < $0.end }) { throw Refused() }
        let code = p.block == .code
        let text = code ? s.replacingOccurrences(of: NoteFlow.lineBreak, with: "\n")
            : s.replacingOccurrences(of: NoteFlow.lineBreak, with: " ")
        let want = code ? [:] : (marks ?? p.marks(at: o))
        let target = p.parts.first { $0.atom == nil && $0.start < o && o <= $0.end }
            ?? p.parts.first { $0.atom == nil && $0.start == o && $0.end > $0.start }
            ?? p.parts.first { $0.atom == nil && $0.start == o }
        if let target {
            // keys the neighbouring text has and the typed text must not take are switched off
            var kv = want
            for r in target.runs { for k in r.marks.keys where kv[k] == nil { kv[k] = .null } }
            try doc.textInsert(fragment: Self.frag, path: u(p.path + [target.index]), offset: UInt32(o - target.start), text: text, marks: attrs(kv))
        } else {
            let idx = p.parts.last(where: { $0.end <= o }).map { $0.index + 1 } ?? 0
            try doc.insertTextNode(fragment: Self.frag, path: u(p.path), index: UInt32(idx))
            try doc.textInsert(fragment: Self.frag, path: u(p.path + [idx]), offset: 0, text: text, marks: attrs(want))
        }
        return NoteCaret(path: p.path, offset: o + (text as NSString).length)
    }

    private func enter(_ caret: NoteCaret) throws -> NoteCaret {
        let p = try para(caret)
        let o = caret.offset
        let parent = Array(p.path.dropLast())
        let idx = p.path.last!
        guard p.isText else {
            try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(idx + (o == 0 ? 0 : 1)), tag: "paragraph", attrs: [])
            // before the block: it moves down and the caret stays with it; after it: the caret goes to the new line
            return NoteCaret(path: parent + [idx + 1], offset: 0)
        }
        if p.parts.contains(where: { $0.atom != nil && o > $0.start && o < $0.end }) { throw Refused() }
        switch p.block {
        case .code:
            // a second Enter at the end of a code block leaves it
            if o == p.length, p.text.hasSuffix(NoteFlow.lineBreak), let last = p.parts.last, last.atom == nil, last.end == o {
                try doc.textRemove(fragment: Self.frag, path: u(p.path + [last.index]), offset: UInt32(o - 1 - last.start), len: 1)
                try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(idx + 1), tag: "paragraph", attrs: [])
                return NoteCaret(path: parent + [idx + 1], offset: 0)
            }
            return try insert("\n", at: caret, marks: [:])
        case .summary:
            throw Refused()
        default: break
        }
        let t = tree()
        if let item = p.item, p.path == item + [0], case .el(let it)? = t.at(item) {
            if p.text.isEmpty, it.children.count == 1 { return try lift(p) }
            let list = Array(item.dropLast())
            let itemIdx = item.last!
            let tail = items(p, from: o)
            let itemAttrs: [String: JSONValue] = it.tag == "taskItem" ? ["checked": .bool(false)] : [:]
            try doc.insertElement(fragment: Self.frag, path: u(list), index: UInt32(itemIdx + 1), tag: it.tag, attrs: attrs(itemAttrs))
            let newItem = list + [itemIdx + 1]
            try doc.insertElement(fragment: Self.frag, path: u(newItem), index: 0, tag: p.tag, attrs: attrs(p.attrs))
            try append(newItem + [0], at: 0, tail)
            try removeRange(p, from: o, to: p.length)
            return NoteCaret(path: newItem + [0], offset: 0)
        }
        let heading: Bool = if case .heading = p.block { true } else { false }
        let newTag = heading && o == p.length ? "paragraph" : p.tag
        let tail = items(p, from: o)
        try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(idx + 1), tag: newTag,
                              attrs: newTag == p.tag ? attrs(p.attrs) : [])
        try append(parent + [idx + 1], at: 0, tail)
        try removeRange(p, from: o, to: p.length)
        return NoteCaret(path: parent + [idx + 1], offset: 0)
    }

    /// Deletes `length` characters at `location`; across paragraphs the rest of the last one joins the first.
    /// Backspace at the start of a list item or a quote takes the paragraph out of it instead (as Apple Notes).
    private func delete(_ location: Int, _ length: Int) throws -> NoteCaret {
        let f = flow()
        guard let (a, oa) = f.locate(location), let (b0, ob0) = f.locate(location + length) else { throw Refused() }
        // an end right after a separator is the start of the next paragraph
        var b = b0, ob = ob0
        if b + 1 < f.paras.count, location + length == f.paras[b + 1].start { b += 1; ob = 0 }
        let pa = f.paras[a], pb = f.paras[b]
        if a == b {
            if pa.isText {
                try removeRange(pa, from: oa, to: ob)
            } else if oa == 0, ob >= 1 {
                try removeCascade(pa.path)
            }
            return try caretAfter(location)
        }
        // Backspace over the separator alone
        if b == a + 1, oa == pa.length, ob == 0 {
            if pb.isText, pb.item.map({ pb.path == $0 + [0] }) == true || firstInContainer(pb) {
                return try lift(pb)
            }
            if !pa.isText { try removeCascade(pa.path); return try caretAfter(max(0, location - 1)) }
            if !pb.isText {
                guard pa.text.isEmpty else { throw Refused() }
                try removeCascade(pa.path)
                return try caretAfter(location)
            }
        }
        if pa.isText, pa.parts.contains(where: { $0.atom != nil && oa > $0.start && oa < $0.end }) { throw Refused() }
        if pb.isText, pb.parts.contains(where: { $0.atom != nil && ob > $0.start && ob < $0.end }) { throw Refused() }
        let join = pa.isText && pb.isText
        let tail = join ? items(pb, from: ob) : []
        if join || (!pb.isText && ob >= 1) {
            try removeCascade(pb.path)
        } else if pb.isText {
            try removeRange(pb, from: 0, to: ob)
        }
        for m in f.paras[(a + 1)..<b].reversed() { try removeCascade(m.path) }
        if pa.isText {
            try removeRange(pa, from: oa, to: pa.length)
            if join, case .el(let e)? = tree().at(pa.path) {
                try append(pa.path, at: e.children.count, convert(tail, toCode: pa.block == .code))
            }
        } else if oa == 0 {
            try removeCascade(pa.path)
        }
        ensureBlock()
        return try caretAfter(location)
    }

    private func caretAfter(_ location: Int) throws -> NoteCaret { try caret(at: location) }

    private func firstInContainer(_ p: NotePara) -> Bool {
        guard p.path.last == 0, p.path.count > 1, case .el(let parent)? = tree().at(Array(p.path.dropLast())) else { return false }
        return parent.tag == "blockquote" || parent.tag == "callout"
    }

    /// Takes the paragraph out of its list item (the list splits around it) or out of the quote it starts.
    @discardableResult
    func lift(_ p: NotePara) throws -> NoteCaret {
        let t = tree()
        if let itemPath = p.item, p.path == itemPath + [0], case .el(let item)? = t.at(itemPath),
           case .el(let list)? = t.at(Array(itemPath.dropLast())) {
            let listPath = list.path
            let parent = Array(listPath.dropLast())
            let li = listPath.last!
            let i = itemPath.last!
            let after = Array(list.children[(i + 1)...])
            var at = li + 1
            for c in item.children { try insertNode(parent, at, c); at += 1 }
            if !after.isEmpty {
                try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(at), tag: list.tag, attrs: attrs(list.attrs))
                for (j, c) in after.enumerated() { try insertNode(parent + [at], j, c) }
            }
            try doc.removeChildren(fragment: Self.frag, path: u(listPath), index: UInt32(i), len: UInt32(list.children.count - i))
            if i == 0 {
                try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(li), len: 1)
                return NoteCaret(path: parent + [li], offset: 0)
            }
            return NoteCaret(path: parent + [li + 1], offset: 0)
        }
        let qPath = Array(p.path.dropLast())
        guard case .el(let q)? = t.at(qPath), q.tag == "blockquote" || q.tag == "callout", let node = t.at(p.path) else { throw Refused() }
        let parent = Array(qPath.dropLast())
        let qi = qPath.last!
        try insertNode(parent, qi, node)
        if q.children.count == 1 {
            try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(qi + 1), len: 1)
        } else {
            try doc.removeChildren(fragment: Self.frag, path: u(parent + [qi + 1]), index: UInt32(p.path.last!), len: 1)
        }
        return NoteCaret(path: parent + [qi], offset: 0)
    }

    // MARK: - Formatting

    /// Switches a mark on over the range, or off when all its text already has it. Code blocks have no marks.
    public func toggle(_ mark: NoteMark, _ location: Int, _ length: Int) {
        guard length > 0 else { return }
        let f = flow()
        var pieces: [(path: [Int], from: Int, len: Int, has: Bool)] = []
        for p in f.paras where p.isText && p.block != .code {
            let from = max(location - p.start, 0), to = min(location + length - p.start, p.length)
            guard from < to else { continue }
            for part in p.parts where part.atom == nil && part.start < to && part.end > from {
                var pos = part.start
                for r in part.runs {
                    let end = pos + (r.text as NSString).length
                    let s = max(pos, from), e = min(end, to)
                    if s < e { pieces.append((p.path + [part.index], s - part.start, e - s, r.marks[mark.rawValue] != nil)) }
                    pos = end
                }
            }
        }
        guard !pieces.isEmpty else { return }
        let value: JSONValue = pieces.allSatisfy(\.has) ? .null : .object([:])
        for piece in pieces {
            try? doc.textFormat(fragment: Self.frag, path: u(piece.path), offset: UInt32(piece.from), len: UInt32(piece.len),
                                marks: attrs([mark.rawValue: value]))
        }
    }

    /// Whether all text in the range (the text before the caret when empty) has the mark.
    public func has(_ mark: NoteMark, _ location: Int, _ length: Int) -> Bool {
        let f = flow()
        if length == 0 {
            guard let (i, o) = f.locate(location) else { return false }
            return f.paras[i].marks(at: o)[mark.rawValue] != nil
        }
        var any = false
        for p in f.paras where p.isText {
            let from = max(location - p.start, 0), to = min(location + length - p.start, p.length)
            guard from < to else { continue }
            for part in p.parts where part.atom == nil {
                var pos = part.start
                for r in part.runs {
                    let end = pos + (r.text as NSString).length
                    if max(pos, from) < min(end, to) {
                        any = true
                        if r.marks[mark.rawValue] == nil { return false }
                    }
                    pos = end
                }
            }
        }
        return any
    }

    /// The style of the paragraph at `location`, as the "Aa" panel marks it.
    public func style(at location: Int) -> NoteStyle? {
        let f = flow()
        guard let (i, _) = f.locate(location) else { return nil }
        let p = f.paras[i]
        if p.callout != nil { return .callout }
        if p.quote > 0 { return .quote }
        switch p.marker {
        case .bullet?: return .bullets
        case .ordered?: return .numbered
        case .task?: return .checklist
        case nil: break
        }
        switch p.block {
        case .heading(let l): return l == 1 ? .heading1 : l == 2 ? .heading2 : .heading3
        case .code: return .code
        case .paragraph: return .body
        default: return nil
        }
    }

    /// Turns the paragraphs in the range into `style`; a list, quote or callout style the paragraphs already have is
    /// switched off.
    public func setStyle(_ style: NoteStyle, _ location: Int, _ length: Int) {
        ensureBlock()
        // lines broken inside one paragraph (Shift+Enter, pasted HTML, a code block turned back) become paragraphs of
        // their own, so a style changes each line, as in Apple Notes; a break and a separator are one character each
        if style != .code { splitBreaks(location, length) }
        let f = flow()
        let affected = f.paras.filter { $0.isText && $0.start <= location + length && $0.start + $0.length >= location }
        guard !affected.isEmpty else { return }
        do {
            switch style {
            case .heading1, .heading2, .heading3, .body, .code:
                for p in affected.reversed() where p.block != .summary { try retag(p, style) }
                // a code block's lines came out as breaks: they too become paragraphs
                if style != .code { splitBreaks(location, length) }
            case .bullets, .numbered, .checklist:
                try setList(style == .bullets ? "bulletList" : style == .numbered ? "orderedList" : "taskList", affected)
            case .quote, .callout:
                try setContainer(style == .quote ? "blockquote" : "callout", affected)
            }
        } catch {}
    }

    public func setChecked(item: [Int], _ checked: Bool) {
        try? doc.setAttribute(fragment: Self.frag, path: u(item), key: "checked", jsonValue: checked ? "true" : "false")
    }

    /// Turns each line break inside the text paragraphs touching the range into a paragraph split.
    func splitBreaks(_ location: Int, _ length: Int) {
        let f = flow()
        let breaks = f.paras.filter { $0.isText && $0.block != .code && $0.start <= location + length && $0.start + $0.length >= location }
            .flatMap { p in p.parts.filter { $0.atom?.tag == "hardBreak" }.map { p.start + $0.start } }
        for at in breaks.reversed() {
            guard let caret = try? delete(at, 1) else { continue }
            _ = try? enter(caret)
        }
    }

    /// A new note has no block at all: it starts with an empty Heading 1, its title, as in Apple Notes (D-080).
    public func ensureBlock() {
        guard tree().isEmpty else { return }
        try? doc.insertElement(fragment: Self.frag, path: [], index: 0, tag: "heading", attrs: attrs(["level": .number(1)]))
    }

    private func retag(_ p: NotePara, _ style: NoteStyle) throws {
        let (tag, level): (String, Int?) = switch style {
        case .heading1: ("heading", 1)
        case .heading2: ("heading", 2)
        case .heading3: ("heading", 3)
        case .code: ("codeBlock", nil)
        default: ("paragraph", nil)
        }
        if case .heading(let l) = p.block, tag == "heading" {
            if l != level { try doc.setAttribute(fragment: Self.frag, path: u(p.path), key: "level", jsonValue: String(level!)) }
            return
        }
        if p.tag == tag { return }
        let parent = Array(p.path.dropLast()), idx = p.path.last!
        let newAttrs: [String: JSONValue] = level.map { ["level": .number(Double($0))] } ?? [:]
        try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(idx + 1), tag: tag, attrs: attrs(newAttrs))
        try append(parent + [idx + 1], at: 0, convert(items(p, from: 0), toCode: tag == "codeBlock"))
        try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(idx), len: 1)
    }

    private func setList(_ listTag: String, _ affected: [NotePara]) throws {
        let t = tree()
        func listOf(_ p: NotePara) -> XEl? {
            guard let item = p.item, p.path == item + [0] else { return nil }
            return t.at(Array(item.dropLast()))?.element
        }
        if affected.allSatisfy({ listOf($0)?.tag == listTag }) {
            for p in affected.reversed() { _ = try lift(flowPara(p.path) ?? p) }
            return
        }
        // lists of another kind change kind as a whole
        var converted: [[Int]] = []
        for p in affected { if let l = listOf(p), l.tag != listTag, !converted.contains(l.path) { converted.append(l.path) } }
        for path in converted.reversed() {
            guard case .el(let l)? = tree().at(path) else { continue }
            let parent = Array(path.dropLast()), idx = path.last!
            try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(idx + 1), tag: listTag, attrs: [])
            for (j, c) in l.children.enumerated() {
                guard case .el(var item) = c else { continue }
                item.tag = listTag == "taskList" ? "taskItem" : "listItem"
                item.attrs = listTag == "taskList" ? ["checked": item.attrs["checked"] ?? .bool(false)] : [:]
                try insertNode(parent + [idx + 1], j, .el(item))
            }
            try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(idx), len: 1)
        }
        // paragraphs outside lists get an item each, then neighbouring lists of the same kind join
        let loose = affected.filter { $0.item == nil && !$0.inItem }
        // a list item starts with a paragraph (the web schema): a heading or code line becomes plain text first
        for p in loose.reversed() where p.tag != "paragraph" { try retag(p, .body) }
        var parents: [[Int]] = []
        for p in loose.reversed() {
            guard let node = tree().at(p.path) else { continue }
            let parent = Array(p.path.dropLast()), idx = p.path.last!
            try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(idx), tag: listTag, attrs: [])
            let itemAttrs: [String: JSONValue] = listTag == "taskList" ? ["checked": .bool(false)] : [:]
            try doc.insertElement(fragment: Self.frag, path: u(p.path), index: 0, tag: listTag == "taskList" ? "taskItem" : "listItem", attrs: attrs(itemAttrs))
            try insertNode(p.path + [0], 0, node)
            try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(idx + 1), len: 1)
            if !parents.contains(parent) { parents.append(parent) }
        }
        for parent in parents { try joinLists(parent) }
    }

    func flowPara(_ path: [Int]) -> NotePara? { flow().paras.first { $0.path == path } }

    /// Neighbouring lists of the same kind under `parent` become one.
    private func joinLists(_ parent: [Int]) throws {
        var i = 0
        while true {
            let kids: [XNode] = parent.isEmpty ? tree() : (tree().at(parent)?.element?.children ?? [])
            guard i + 1 < kids.count else { return }
            if case .el(let a) = kids[i], case .el(let b) = kids[i + 1], a.tag == b.tag, NoteSchema.lists.contains(a.tag) {
                for (j, c) in b.children.enumerated() { try insertNode(a.path, a.children.count + j, c) }
                try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(i + 1), len: 1)
            } else {
                i += 1
            }
        }
    }

    private func setContainer(_ tag: String, _ affected: [NotePara]) throws {
        let t = tree()
        func container(_ p: NotePara) -> [Int]? {
            var path = p.path
            while !path.isEmpty {
                path.removeLast()
                if t.at(path)?.element?.tag == tag { return path }
            }
            return nil
        }
        let found = affected.map(container)
        if found.allSatisfy({ $0 != nil }) {
            var unwrap: [[Int]] = []
            for c in found { if let c, !unwrap.contains(c) { unwrap.append(c) } }
            for path in unwrap.reversed() {
                guard case .el(let q)? = tree().at(path) else { continue }
                let parent = Array(path.dropLast()), idx = path.last!
                for (j, c) in q.children.enumerated() { try insertNode(parent, idx + 1 + j, c) }
                try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(idx), len: 1)
            }
            return
        }
        let from = affected.first!.path[0], to = affected.last!.path[0]
        let nodes = Array(t[from...to])
        try doc.insertElement(fragment: Self.frag, path: [], index: UInt32(from), tag: tag,
                              attrs: tag == "callout" ? attrs(["kind": .string("info")]) : [])
        for (j, n) in nodes.enumerated() { try insertNode([from], j, n) }
        try doc.removeChildren(fragment: Self.frag, path: [], index: UInt32(from + 1), len: UInt32(nodes.count))
    }

    // MARK: - Pieces

    /// A piece of inline content to copy from one block to another.
    enum Item: Equatable {
        case text(String, [String: JSONValue])
        case atom(String, [String: JSONValue])
    }

    /// The inline content of a paragraph from `from` to its end.
    func items(_ p: NotePara, from: Int) -> [Item] {
        var out: [Item] = []
        for part in p.parts where part.end > from || (part.start == part.end && part.start >= from) {
            if let a = part.atom {
                if part.start >= from { out.append(.atom(a.tag, a.attrs)) }
                continue
            }
            var pos = part.start
            for r in part.runs {
                let ns = r.text as NSString
                let end = pos + ns.length
                if end > from { out.append(.text(ns.substring(from: max(from, pos) - pos), r.marks)) }
                pos = end
            }
        }
        return out
    }

    /// Content moved into a code block loses marks and atoms become their text; out of one, its lines become breaks.
    func convert(_ items: [Item], toCode: Bool) -> [Item] {
        if toCode {
            return items.map {
                switch $0 {
                case .text(let s, _): .text(s, [:])
                case .atom(let tag, let a): .text(tag == "hardBreak" ? "\n" : NoteSchema.atomLabel(XEl(tag: tag, attrs: a, children: [], path: [])), [:])
                }
            }
        }
        return items.flatMap { item -> [Item] in
            guard case .text(let s, let m) = item, s.contains("\n") else { return [item] }
            var out: [Item] = []
            for (i, line) in s.components(separatedBy: "\n").enumerated() {
                if i > 0 { out.append(.atom("hardBreak", [:])) }
                if !line.isEmpty { out.append(.text(line, m)) }
            }
            return out
        }
    }

    func removeRange(_ p: NotePara, from: Int, to: Int) throws {
        guard from < to else { return }
        if p.parts.contains(where: { $0.atom != nil && $0.start < to && $0.end > from && ($0.start < from || $0.end > to) }) { throw Refused() }
        for part in p.parts.reversed() where part.start < to && part.end > from || (part.start == part.end && part.start >= from && part.start < to) {
            if part.atom != nil {
                try doc.removeChildren(fragment: Self.frag, path: u(p.path), index: UInt32(part.index), len: 1)
            } else {
                let s = max(from, part.start) - part.start
                let e = min(to, part.end) - part.start
                if e > s { try doc.textRemove(fragment: Self.frag, path: u(p.path + [part.index]), offset: UInt32(s), len: UInt32(e - s)) }
            }
        }
    }

    /// Removes the node and every container around it that would be left empty (a list with its last item, ...).
    private func removeCascade(_ path: [Int]) throws {
        let t = tree()
        var target = path
        while target.count > 1 {
            let up = Array(target.dropLast())
            guard case .el(let parent)? = t.at(up), NoteSchema.containers.contains(parent.tag), parent.children.count == 1 else { break }
            target = up
        }
        try doc.removeChildren(fragment: Self.frag, path: u(Array(target.dropLast())), index: UInt32(target.last!), len: 1)
    }

    /// Appends copied items to the block at `path`, from its child number `index`.
    func append(_ path: [Int], at index: Int, _ items: [Item]) throws {
        var at = index
        var text: Int?
        var len = 0
        var last: [String: JSONValue] = [:]
        for item in items {
            switch item {
            case .atom(let tag, let a):
                try doc.insertElement(fragment: Self.frag, path: u(path), index: UInt32(at), tag: tag, attrs: attrs(a))
                at += 1
                text = nil
            case .text(let s, let marks):
                if text == nil {
                    try doc.insertTextNode(fragment: Self.frag, path: u(path), index: UInt32(at))
                    text = at; at += 1; len = 0; last = [:]
                }
                var kv = marks
                for k in last.keys where kv[k] == nil { kv[k] = .null }
                try doc.textInsert(fragment: Self.frag, path: u(path + [text!]), offset: UInt32(len), text: s, marks: attrs(kv))
                len += (s as NSString).length
                last = marks
            }
        }
    }

    /// Copies a whole subtree to child number `index` of `parent`.
    private func insertNode(_ parent: [Int], _ index: Int, _ node: XNode) throws {
        switch node {
        case .el(let e):
            try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(index), tag: e.tag, attrs: attrs(e.attrs))
            for (j, c) in e.children.enumerated() { try insertNode(parent + [index], j, c) }
        case .text(let t):
            try doc.insertTextNode(fragment: Self.frag, path: u(parent), index: UInt32(index))
            var len = 0
            var last: [String: JSONValue] = [:]
            for r in t.runs {
                var kv = r.marks
                for k in last.keys where kv[k] == nil { kv[k] = .null }
                try doc.textInsert(fragment: Self.frag, path: u(parent + [index]), offset: UInt32(len), text: r.text, marks: attrs(kv))
                len += (r.text as NSString).length
                last = r.marks
            }
        }
    }

    func u(_ p: [Int]) -> [UInt32] { p.map { UInt32($0) } }

    func attrs(_ m: [String: JSONValue]) -> [AttrKv] {
        m.sorted { $0.key < $1.key }.map { AttrKv(key: $0.key, value: Self.json($0.value)) }
    }

    static func json(_ v: JSONValue) -> String {
        (try? JSONEncoder().encode(v)).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }
}
