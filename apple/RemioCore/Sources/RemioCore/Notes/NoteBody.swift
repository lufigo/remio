import Foundation

/// One line of a note as the read-only view draws it until the editor arrives (step 4): the text of a text block with
/// the list or quote it sits in.
public struct NoteLine: Equatable, Sendable, Identifiable {
    public enum Kind: Equatable, Sendable {
        case heading(Int)
        case paragraph
        case bullet
        case ordered(Int)
        case task(checked: Bool)
        case quote
        case code
        case rule
    }

    public var id: Int
    public var kind: Kind
    public var text: String
    /// List nesting, 0 outside lists.
    public var depth: Int
}

/// Flattens the note's fragment (`YrsDoc.fragmentJson`, the Tiptap schema of the web editor) into lines.
public enum NoteBody {
    public static func lines(_ fragmentJSON: String) -> [NoteLine] {
        guard let nodes = try? JSONSerialization.jsonObject(with: Data(fragmentJSON.utf8)) as? [[String: Any]] else { return [] }
        var out: [NoteLine] = []
        walk(nodes, context: nil, depth: 0, into: &out)
        return out
    }

    private enum Context { case bullet, ordered(start: Int), task, quote }

    private static func walk(_ nodes: [[String: Any]], context: Context?, depth: Int, into out: inout [NoteLine]) {
        var number = { if case .ordered(let s) = context { s } else { 1 } }()
        for n in nodes {
            let tag = n["tag"] as? String ?? ""
            let attrs = n["attrs"] as? [String: Any] ?? [:]
            let children = n["children"] as? [[String: Any]] ?? []
            func add(_ kind: NoteLine.Kind, _ d: Int = depth) { out.append(NoteLine(id: out.count, kind: kind, text: inline(children), depth: d)) }
            switch tag {
            case "heading": add(.heading(Self.int(attrs["level"]) ?? 1))
            case "codeBlock": add(.code)
            case "horizontalRule": out.append(NoteLine(id: out.count, kind: .rule, text: "", depth: depth))
            case "paragraph", "detailsSummary":
                switch context {
                case .quote: add(.quote)
                default: add(.paragraph)
                }
            case "bulletList": walk(children, context: .bullet, depth: depth + 1, into: &out)
            case "orderedList": walk(children, context: .ordered(start: Self.int(attrs["start"]) ?? 1), depth: depth + 1, into: &out)
            case "taskList": walk(children, context: .task, depth: depth + 1, into: &out)
            case "blockquote": walk(children, context: .quote, depth: depth, into: &out)
            case "listItem", "taskItem":
                let start = out.count
                walk(children, context: nil, depth: depth, into: &out)
                if start < out.count, out[start].kind == .paragraph {
                    switch context {
                    case .ordered: out[start].kind = .ordered(number); number += 1
                    case .task: out[start].kind = .task(checked: attrs["checked"] as? Bool ?? false)
                    default: out[start].kind = .bullet
                    }
                }
            default: walk(children, context: context, depth: depth, into: &out) // details, tables, unknown blocks
            }
        }
    }

    private static func int(_ v: Any?) -> Int? { (v as? Int) ?? (v as? Double).map(Int.init) ?? (v as? String).flatMap(Int.init) }

    /// The text of a text block: text runs, and what an inline atom shows (Android: `atomLabel`).
    private static func inline(_ children: [[String: Any]]) -> String {
        children.map { c in
            if c["t"] as? String == "text" {
                return (c["runs"] as? [[String: Any]] ?? []).map { $0["text"] as? String ?? "" }.joined()
            }
            let a = c["attrs"] as? [String: Any] ?? [:]
            switch c["tag"] as? String {
            case "noteLink": return (a["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "…"
            case "mention": return "@" + (a["name"] as? String ?? "")
            case "taskRef": return a["title"] as? String ?? ""
            case "emoji": return ":" + (a["name"] as? String ?? "") + ":"
            case "hardBreak": return "\n"
            default: return ""
            }
        }.joined()
    }
}
