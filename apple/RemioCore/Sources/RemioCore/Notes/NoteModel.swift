import Foundation

/// A snapshot of the note's Yjs fragment (`default`, the Tiptap schema of the web editor) as Swift values
/// (Android: `XNode`). `path` is the list of child indices from the fragment root.
public enum XNode: Equatable, Sendable {
    case el(XEl)
    case text(XText)

    public var path: [Int] {
        switch self {
        case .el(let e): e.path
        case .text(let t): t.path
        }
    }

    public var element: XEl? { if case .el(let e) = self { e } else { nil } }
}

public struct XEl: Equatable, Sendable {
    public var tag: String
    public var attrs: [String: JSONValue]
    public var children: [XNode]
    public var path: [Int]

    public func str(_ key: String) -> String? {
        switch attrs[key] {
        case .string(let s): s
        case .number(let n): n.rounded() == n ? String(Int(n)) : String(n)
        case .bool(let b): String(b)
        default: nil
        }
    }

    public func int(_ key: String) -> Int? { str(key).flatMap { Int($0) } }
    public func bool(_ key: String) -> Bool { attrs[key] == .bool(true) || str(key) == "true" }
}

/// One run of equally formatted text; `marks` are the Tiptap marks (`bold` to `{}`, `link` to `{href}`).
public struct XRun: Equatable, Sendable {
    public var text: String
    public var marks: [String: JSONValue]
    public init(text: String, marks: [String: JSONValue] = [:]) { self.text = text; self.marks = marks }
}

public struct XText: Equatable, Sendable {
    public var runs: [XRun]
    public var path: [Int]
    public var text: String { runs.map(\.text).joined() }
}

public enum NoteSchema {
    /// Blocks whose children are inline content (text, marks and inline atoms).
    public static let textBlocks: Set<String> = ["paragraph", "heading", "codeBlock", "detailsSummary"]
    /// Inline elements: one atomic piece of the text of their block.
    public static let inlineAtoms: Set<String> = ["noteLink", "mention", "taskRef", "emoji", "hardBreak"]
    /// Blocks that hold other blocks and go away with their last child.
    public static let containers: Set<String> = [
        "bulletList", "orderedList", "taskList", "listItem", "taskItem", "blockquote", "callout", "details", "detailsContent",
    ]
    public static let lists: Set<String> = ["bulletList", "orderedList", "taskList"]

    /// What the user sees of an inline atom in the text of its block. A line break is U+2028: the editor keeps one
    /// paragraph of text per block and `\n` separates blocks.
    public static func atomLabel(_ e: XEl) -> String {
        switch e.tag {
        case "noteLink": (e.str("title") ?? "").isEmpty ? "…" : e.str("title")!
        case "mention": "@" + (e.str("name") ?? "")
        case "taskRef": e.str("title") ?? ""
        case "emoji": ":" + (e.str("name") ?? "") + ":"
        case "hardBreak": NoteFlow.lineBreak
        default: ""
        }
    }

    public static func parse(_ fragmentJSON: String) -> [XNode] {
        guard let raw = try? JSONDecoder().decode([Raw].self, from: Data(fragmentJSON.utf8)) else { return [] }
        return children(raw, [])
    }

    private static func children(_ raw: [Raw], _ parent: [Int]) -> [XNode] {
        raw.enumerated().map { i, r in node(r, parent + [i]) }
    }

    private static func node(_ r: Raw, _ path: [Int]) -> XNode {
        if r.t == "text" {
            return .text(XText(runs: (r.runs ?? []).map { XRun(text: $0.text?.string ?? "", marks: $0.attrs ?? [:]) }, path: path))
        }
        return .el(XEl(tag: r.tag ?? "frag", attrs: r.attrs ?? [:], children: children(r.children ?? [], path), path: path))
    }

    private struct Raw: Decodable {
        var t: String
        var tag: String?
        var attrs: [String: JSONValue]?
        var children: [Raw]?
        var runs: [RawRun]?
    }

    private struct RawRun: Decodable {
        var text: JSONValue?
        var attrs: [String: JSONValue]?
    }
}

extension Array where Element == XNode {
    public func at(_ path: [Int]) -> XNode? {
        var cur = self
        var node: XNode?
        for i in path {
            guard cur.indices.contains(i) else { return nil }
            node = cur[i]
            cur = node?.element?.children ?? []
        }
        return node
    }
}
