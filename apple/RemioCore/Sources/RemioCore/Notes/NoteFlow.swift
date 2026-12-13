import Foundation

/// The whole note as one text, the way the editor's single `UITextView` holds it (D-076): every block that shows text
/// is one paragraph, paragraphs are separated by `\n`, a line break inside a block is U+2028 and a block without text
/// (rule, image, attachment, embed, table) is one U+FFFC. Offsets are UTF-16 units, as in `NSString` and in Yjs.
public struct NoteFlow: Equatable, Sendable {
    public static let lineBreak = "\u{2028}"
    public static let object = "\u{FFFC}"

    public var tree: [XNode]
    public var paras: [NotePara]
    public var text: String

    public init(_ tree: [XNode]) {
        self.tree = tree
        var paras: [NotePara] = []
        Self.walk(tree, Context(), into: &paras)
        var start = 0
        for i in paras.indices {
            paras[i].start = start
            start += paras[i].length + 1
        }
        self.paras = paras
        text = paras.map(\.text).joined(separator: "\n")
    }

    public init(fragmentJSON: String) { self.init(NoteSchema.parse(fragmentJSON)) }

    public var length: Int { (text as NSString).length }

    /// The paragraph that holds `offset` and the offset in it; an offset on a separator belongs to the paragraph before.
    public func locate(_ offset: Int) -> (index: Int, offset: Int)? {
        guard !paras.isEmpty else { return nil }
        for (i, p) in paras.enumerated() where offset <= p.start + p.length {
            return (i, max(0, offset - p.start))
        }
        let last = paras.count - 1
        return (last, paras[last].length)
    }

    /// The flat offset of a caret given by the block's path, nil when no paragraph has that path.
    public func offset(of caret: NoteCaret) -> Int? {
        guard let p = paras.first(where: { $0.path == caret.path }) else { return nil }
        return p.start + min(max(0, caret.offset), p.length)
    }

    /// The first line, which is also the note's title (D-065: the note is not renamed apart from its text).
    public var title: String {
        guard let p = paras.first(where: \.isText) else { return "" }
        return p.text.replacingOccurrences(of: Self.lineBreak, with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    struct Context {
        var listDepth = 0
        var quote = 0
        var callout: String?
        var indent = 0
        var list: String?
        var number = 1
    }

    private static func walk(_ nodes: [XNode], _ ctx: Context, into out: inout [NotePara]) {
        var ctx = ctx
        for n in nodes {
            guard case .el(let e) = n else { continue } // text outside a text block does not happen in the schema
            switch e.tag {
            case _ where NoteSchema.textBlocks.contains(e.tag):
                out.append(NotePara(text: e, ctx))
            case "bulletList", "orderedList", "taskList":
                var inner = ctx
                inner.listDepth += 1
                inner.list = e.tag
                inner.number = e.tag == "orderedList" ? (e.int("start") ?? 1) : 1
                for item in e.children {
                    guard case .el(let it) = item else { continue }
                    let first = out.count
                    var itemCtx = inner
                    itemCtx.list = nil
                    walk(it.children, itemCtx, into: &out)
                    if first < out.count {
                        out[first].marker = switch e.tag {
                        case "orderedList": .ordered(inner.number)
                        case "taskList": .task(checked: it.bool("checked"), item: it.path)
                        default: .bullet
                        }
                        out[first].item = it.path
                        for i in first..<out.count where out[i].listDepth == inner.listDepth { out[i].inItem = true }
                    } else {
                        // an item without text: show its marker on an empty line so it can be seen and removed
                        var p = NotePara(leaf: it, ctx: inner)
                        p.block = .other(it.tag)
                        out.append(p)
                    }
                    inner.number += 1
                }
            case "blockquote":
                var inner = ctx
                inner.quote += 1
                walk(e.children, inner, into: &out)
            case "callout":
                var inner = ctx
                inner.callout = e.str("kind") ?? "info"
                walk(e.children, inner, into: &out)
            case "detailsContent":
                var inner = ctx
                inner.indent += 1
                walk(e.children, inner, into: &out)
            case "horizontalRule", "image", "attachment", "embed", "table":
                out.append(NotePara(leaf: e, ctx: ctx))
            default:
                if e.children.isEmpty { out.append(NotePara(leaf: e, ctx: ctx)) } else { walk(e.children, ctx, into: &out) }
            }
        }
    }
}

/// Where the caret goes after an edit: the block's path and the UTF-16 offset in its text.
public struct NoteCaret: Equatable, Sendable {
    public var path: [Int]
    public var offset: Int
    public init(path: [Int], offset: Int) { self.path = path; self.offset = offset }
}

/// One paragraph of the editor's text.
public struct NotePara: Equatable, Sendable {
    public enum Block: Equatable, Sendable {
        case paragraph
        case heading(Int)
        case code
        case summary
        case rule
        case image(alt: String, src: String)
        case attachment(name: String)
        case embed(url: String)
        case table(rows: [[String]])
        case other(String)
    }

    public enum Marker: Hashable, Sendable {
        case bullet
        case ordered(Int)
        case task(checked: Bool, item: [Int])
    }

    /// A child of a text block as a range of the paragraph's text; atoms (mention, link to a note, ...) are not text.
    public struct Part: Equatable, Sendable {
        public var index: Int
        public var start: Int
        public var end: Int
        public var atom: XEl?
        public var runs: [XRun]
    }

    public var path: [Int]
    public var block: Block
    public var attrs: [String: JSONValue]
    public var marker: Marker?
    /// The path of the list item this paragraph starts (only with a marker).
    public var item: [Int]?
    /// Inside a list item (also its later blocks, which have no marker but keep the indent).
    public var inItem = false
    public var listDepth: Int
    public var quote: Int
    public var callout: String?
    public var indent: Int
    public var parts: [Part]
    public var text: String
    public var start = 0

    public var length: Int { (text as NSString).length }
    public var isText: Bool { block.isText }
    public var tag: String {
        switch block {
        case .paragraph: "paragraph"
        case .heading: "heading"
        case .code: "codeBlock"
        case .summary: "detailsSummary"
        case .rule: "horizontalRule"
        case .image: "image"
        case .attachment: "attachment"
        case .embed: "embed"
        case .table: "table"
        case .other(let t): t
        }
    }

    init(text e: XEl, _ ctx: NoteFlow.Context) {
        path = e.path
        attrs = e.attrs
        block = switch e.tag {
        case "heading": .heading(min(max(e.int("level") ?? 1, 1), 6))
        case "codeBlock": .code
        case "detailsSummary": .summary
        default: .paragraph
        }
        listDepth = ctx.listDepth
        quote = ctx.quote
        callout = ctx.callout
        indent = ctx.indent
        var s = ""
        var len = 0
        var parts: [Part] = []
        for (i, c) in e.children.enumerated() {
            let start = len
            switch c {
            case .text(let t):
                let shown = t.text.replacingOccurrences(of: "\n", with: NoteFlow.lineBreak)
                s += shown
                len += (shown as NSString).length
                parts.append(Part(index: i, start: start, end: len, atom: nil, runs: t.runs))
            case .el(let a):
                let label = NoteSchema.atomLabel(a)
                s += label
                len += (label as NSString).length
                parts.append(Part(index: i, start: start, end: len, atom: a, runs: []))
            }
        }
        self.parts = parts
        text = s
    }

    init(leaf e: XEl, ctx: NoteFlow.Context) {
        path = e.path
        attrs = e.attrs
        block = switch e.tag {
        case "horizontalRule": .rule
        case "image": .image(alt: e.str("alt") ?? "", src: e.str("src") ?? "")
        case "attachment": .attachment(name: e.str("name") ?? "")
        case "embed": .embed(url: e.str("url") ?? "")
        case "table": .table(rows: Self.rows(e))
        default: .other(e.tag)
        }
        listDepth = ctx.listDepth
        quote = ctx.quote
        callout = ctx.callout
        indent = ctx.indent
        parts = []
        text = NoteFlow.object
    }

    private static func rows(_ table: XEl) -> [[String]] {
        table.children.compactMap(\.element).map { row in
            row.children.compactMap(\.element).map { cell in NoteFlow(cell.children).text.replacingOccurrences(of: "\n", with: " ") }
        }
    }

    /// The marks of the text just before `offset` (just after at the start): what typed text there takes. A link does
    /// not grow when typing at its end, as in the web editor.
    public func marks(at offset: Int) -> [String: JSONValue] {
        var before: [String: JSONValue]?
        var after: [String: JSONValue]?
        for p in parts where p.atom == nil {
            var pos = p.start
            for r in p.runs {
                let end = pos + (r.text as NSString).length
                if pos < offset, offset <= end { before = r.marks }
                if after == nil, pos <= offset, offset < end { after = r.marks }
                pos = end
            }
        }
        var m = before ?? after ?? [:]
        m["link"] = nil
        return m
    }
}

extension NotePara.Block {
    public var isText: Bool {
        switch self {
        case .paragraph, .heading, .code, .summary: true
        default: false
        }
    }
}
