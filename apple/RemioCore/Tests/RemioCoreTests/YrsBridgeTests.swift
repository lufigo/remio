import Foundation
import Testing
import YrsBridge

/// Smoke test of the Swift bindings against a document written by real Yjs (vector from yrs-bridge/tests, D-076).
struct YrsBridgeTests {
    private static let vector: [String: String] = {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().appendingPathComponent("../../../../yrs-bridge/tests/vector1.json").standardized
        let data = try! Data(contentsOf: url)
        let all = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
        return all.compactMapValues { $0 as? String }
    }()

    private func hex(_ key: String) -> Data {
        let s = Array(Self.vector[key]!.utf8)
        var out = Data(capacity: s.count / 2)
        var i = 0
        while i + 1 < s.count {
            out.append(UInt8(String(bytes: s[i...i + 1], encoding: .ascii)!, radix: 16)!)
            i += 2
        }
        return out
    }

    private func tree(_ d: YrsDoc) -> [[String: Any]] {
        try! JSONSerialization.jsonObject(with: Data(d.fragmentJson(name: "default").utf8)) as! [[String: Any]]
    }

    private func json(_ d: YrsDoc) -> String { d.fragmentJson(name: "default") }

    @Test func readsDocumentWrittenByYjs() throws {
        let d = YrsDoc()
        try d.applyUpdate(update: hex("update"))
        let t = tree(d)
        #expect(t[0]["tag"] as? String == "heading")
        let heading = (t[0]["children"] as! [[String: Any]])[0]
        #expect(((heading["runs"] as! [[String: Any]])[0]["text"] as? String) == "Title")
        let taskItem = (t[2]["children"] as! [[String: Any]])[0]["attrs"] as! [String: Any]
        #expect(taskItem["checked"] as? Bool == true)
    }

    private final class Collect: UpdateListener, @unchecked Sendable {
        private let lock = NSLock()
        private var items: [Data] = []
        func onUpdate(update: Data) { lock.withLock { items.append(update) } }
        var seen: [Data] { lock.withLock { items } }
    }

    @Test func localEditsReachListenerAndConverge() throws {
        let a = YrsDoc()
        try a.applyUpdate(update: hex("update"))
        let c = Collect()
        let sub = a.observeUpdates(listener: c)
        try a.textInsert(fragment: "default", path: [0, 0], offset: 5, text: "!", marks: [])
        try a.insertElement(fragment: "default", path: [], index: 1, tag: "paragraph", attrs: [AttrKv(key: "align", value: "\"left\"")])
        #expect(c.seen.count == 2)

        let b = YrsDoc()
        try b.applyUpdate(update: hex("update"))
        for u in c.seen { try b.applyUpdate(update: u) }
        #expect(json(a) == json(b))
        sub.cancel()
        try a.textInsert(fragment: "default", path: [0, 0], offset: 0, text: "x", marks: [])
        #expect(c.seen.count == 2)
    }

    /// Offsets are UTF-16 code units, the same as NSString and UITextView, so a caret after an emoji maps one to one.
    @Test func offsetsAreUtf16() throws {
        let d = YrsDoc()
        try d.applyUpdate(update: hex("update"))
        try d.textInsert(fragment: "default", path: [0, 0], offset: 0, text: "č😀", marks: [])
        try d.textInsert(fragment: "default", path: [0, 0], offset: 3, text: "|", marks: [])
        let heading = (tree(d)[0]["children"] as! [[String: Any]])[0]
        let text = (heading["runs"] as! [[String: Any]]).map { $0["text"] as! String }.joined()
        #expect(text == "č😀|Title")
    }

    @Test func badInputThrows() {
        let d = YrsDoc()
        #expect(throws: YrsError.self) { try d.applyUpdate(update: Data([1, 2, 3])) }
        #expect(throws: YrsError.self) { try d.textInsert(fragment: "default", path: [9, 9], offset: 0, text: "x", marks: []) }
    }
}
