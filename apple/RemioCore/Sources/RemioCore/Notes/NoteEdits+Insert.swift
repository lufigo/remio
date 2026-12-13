import Foundation
import YrsBridge

extension NoteEdits {
    /// Puts an inline atom (`noteLink`, `mention`) at `location` in place of `length` characters, followed by a space
    /// as the web editor does; returns the caret after it. Not inside a code block.
    @discardableResult
    public func insertAtom(_ tag: String, _ attrs: [String: JSONValue], at location: Int, replacing length: Int = 0) -> NoteCaret? {
        ensureBlock()
        do {
            if length > 0 { _ = replace(location, length, with: "") }
            var caret = try caret(at: location)
            guard var p = flowPara(caret.path) else { throw Refused() }
            if !p.isText {
                // next to an image or a rule: into a new paragraph after it (before it at its start)
                let parent = Array(p.path.dropLast())
                let at = p.path.last! + (caret.offset == 0 ? 0 : 1)
                try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(at), tag: "paragraph", attrs: [])
                caret = NoteCaret(path: parent + [at], offset: 0)
                guard let np = flowPara(caret.path) else { throw Refused() }
                p = np
            }
            if p.block == .code { throw Refused() }
            let o = caret.offset
            let label = NoteSchema.atomLabel(XEl(tag: tag, attrs: attrs, children: [], path: []))
            let tail = items(p, from: o)
            try removeRange(p, from: o, to: p.length)
            guard let el = tree().at(p.path)?.element else { throw Refused() }
            try append(p.path, at: el.children.count, [.atom(tag, attrs), .text(" ", p.marks(at: o))] + tail)
            return NoteCaret(path: p.path, offset: o + (label as NSString).length + 1)
        } catch {
            return nil
        }
    }

    /// Puts a block without text (`image`, `attachment`) after the paragraph at `location`; an empty paragraph there
    /// is replaced. Returns the caret just after the block.
    @discardableResult
    public func insertBlock(_ tag: String, _ attrs: [String: JSONValue], at location: Int) -> NoteCaret? {
        ensureBlock()
        do {
            let caret = try caret(at: location)
            guard let p = flowPara(caret.path) else { throw Refused() }
            var parent = Array(p.path.dropLast())
            var at = p.path.last! + 1
            if p.block == .summary { parent = []; at = p.path[0] + 1 } // a details element holds only its summary and content
            try doc.insertElement(fragment: Self.frag, path: u(parent), index: UInt32(at), tag: tag, attrs: self.attrs(attrs))
            var blockPath = parent + [at]
            let replaceEmpty = p.block == .paragraph && p.length == 0 && p.marker == nil && p.path.dropLast() == parent
            if replaceEmpty {
                try doc.removeChildren(fragment: Self.frag, path: u(parent), index: UInt32(p.path.last!), len: 1)
                blockPath = parent + [at - 1]
            }
            return NoteCaret(path: blockPath, offset: 1)
        } catch {
            return nil
        }
    }
}
