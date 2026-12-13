import Foundation
import Testing
import YrsBridge
@testable import RemioCore

/// Stage 2, step 6: task from text, comment threads, version text, exports and public links.
struct NotesSocialTests {
    func doc(_ text: String) -> (YrsDoc, NoteEdits) {
        let d = YrsDoc()
        let e = NoteEdits(doc: d)
        e.replace(0, 0, with: text)
        return (d, e)
    }

    @Test func aLineBecomesATaskReference() throws {
        let (_, e) = doc("Plan\nCall the printer\nEnd")
        let c = try #require(e.replaceLine(at: 8, expected: "Call the printer", with: "taskRef",
                                           ["taskId": .string("t1"), "title": .string("Call the printer")]))
        let f = e.flow()
        #expect(f.paras.map(\.text) == ["Plan", "Call the printer", "End"])
        #expect(f.paras[1].parts.compactMap(\.atom).map(\.tag) == ["taskRef"])
        #expect(c == NoteCaret(path: [1], offset: 16))
        #expect(NoteRefs(e.tree()).tasks == [NoteRefs.Ref(id: "t1", title: "Call the printer")])
    }

    @Test func aChangedLineKeepsItsTextAndGetsTheReferenceAtTheCaret() {
        let (_, e) = doc("Buy milk and bread")
        e.replaceLine(at: 8, expected: "Buy milk", with: "taskRef", ["taskId": .string("t2"), "title": .string("Buy milk")])
        let p = e.flow().paras[0]
        #expect(p.text.hasPrefix("Buy milkBuy milk "))
        #expect(p.parts.compactMap(\.atom).map(\.tag) == ["taskRef"])
    }

    @Test func aTaskItemKeepsItsCheckbox() {
        let (_, e) = doc("Water plants")
        e.setStyle(.checklist, 0, 0)
        e.replaceLine(at: 3, expected: "Water plants", with: "taskRef", ["taskId": .string("t3"), "title": .string("Water plants")])
        let p = e.flow().paras[0]
        #expect(p.tag == "paragraph")
        #expect(p.parts.compactMap(\.atom).first?.str("taskId") == "t3")
        #expect(e.flow().paras.count == 1)
    }

    @Test func threadsPutOpenOnesFirstWithRepliesInOrder() {
        let cs = [
            NoteComment(id: "a", body: "first", createdAt: "2026-12-13T08:00:00Z", resolvedAt: "2026-12-13T09:00:00Z"),
            NoteComment(id: "b", body: "second", createdAt: "2026-12-13T08:30:00Z"),
            NoteComment(id: "r2", parentId: "b", body: "late", createdAt: "2026-12-13T10:00:00Z"),
            NoteComment(id: "r1", parentId: "b", body: "early", createdAt: "2026-12-13T09:00:00Z"),
            NoteComment(id: "x", parentId: "gone", body: "orphan", createdAt: "2026-12-13T09:00:00Z"),
        ]
        let t = NoteThread.build(cs)
        #expect(t.map(\.id) == ["b", "a"])
        #expect(t[0].replies.map(\.id) == ["r1", "r2"])
    }

    @Test func commentsAndPeopleDecodeWhatTheServerSends() throws {
        let json = #"[{"id":"c","parent_id":null,"author_id":"u","author":"Jana","body":"Hi","quote":"plan","anchor":{"from":"AA==","to":"AA=="},"created_at":"2026-12-13T08:00:00.000Z","resolved_at":null}]"#
        let c = try JSONDecoder().decode([NoteComment].self, from: Data(json.utf8))
        #expect(c.first?.author == "Jana" && c.first?.quote == "plan" && c.first?.isResolved == false)
        let p = try JSONDecoder().decode([NotePerson].self, from: Data(#"[{"user_id":"u","display_name":"Jana","role":"editor"},{"user_id":"v","display_name":"X"}]"#.utf8))
        #expect(p.map(\.role) == [.editor, nil])
        let v = try JSONDecoder().decode([NoteVersion].self, from: Data(#"[{"id":"v","reason":"restore","created_at":"x","created_by":null},{"id":"w","reason":"later","created_at":"y"}]"#.utf8))
        #expect(v.map(\.reason) == [.restore, .auto])
    }

    @Test func aVersionReadsAsPlainText() throws {
        let json = #"""
        {"type":"doc","content":[
          {"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Plan"}]},
          {"type":"paragraph","content":[{"type":"text","text":"Ask "},{"type":"mention","attrs":{"userId":"u","name":"Jana"}},{"type":"text","text":" today"},{"type":"hardBreak"},{"type":"text","text":"or "},{"type":"noteLink","attrs":{"noteId":"n","title":"Other"}}]},
          {"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"one"}]}]}]},
          {"type":"taskList","content":[{"type":"taskItem","attrs":{"checked":true},"content":[{"type":"paragraph","content":[{"type":"taskRef","attrs":{"taskId":"t","title":"Done thing"}}]}]},
                                        {"type":"taskItem","attrs":{"checked":false},"content":[{"type":"paragraph","content":[{"type":"text","text":"open"}]}]}]},
          {"type":"horizontalRule"},
          {"type":"image","attrs":{"src":"/x","alt":"cat"}},
          {"type":"table","content":[{"type":"tableRow","content":[{"type":"tableCell","content":[{"type":"paragraph","content":[{"type":"text","text":"a"}]}]},{"type":"tableCell","content":[{"type":"paragraph","content":[{"type":"text","text":"b"}]}]}]}]}
        ]}
        """#
        let doc = try JSONDecoder().decode(JSONValue.self, from: Data(json.utf8))
        #expect(NoteVersionText.text(doc) == "Plan\nAsk @Jana today\nor Other\n• one\n[x] Done thing\n[ ] open\n---\n[cat]\na\tb")
    }

    @Test func exportsGetASafeFileName() {
        let zip = Data([0x50, 0x4B, 0x03, 0x04, 0])
        #expect(NoteExport.fileName("Plán: 1/2", data: Data("# x".utf8)) == "Plán  1 2.md")
        #expect(NoteExport.fileName("..", data: zip) == "note.zip")
        #expect(NoteExport.fileName("Projekty", data: zip) == "Projekty.zip")
    }

    @Test func publicLinksUseOnlyTheServersOwnPath() {
        let api = APIClient(server: URL(string: "https://notes.example/remio/")!, tokens: MemoryTokenStore())
        #expect(api.publicURL("/p/AbC-1_x")?.absoluteString == "https://notes.example/remio/p/AbC-1_x")
        #expect(api.publicURL("https://evil.example/p/x") == nil)
        #expect(api.publicURL("/p/../me") == nil)
        #expect(api.publicURL("/api/v1/me") == nil)
    }
}
