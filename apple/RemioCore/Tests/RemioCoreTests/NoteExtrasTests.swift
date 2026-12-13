import Foundation
import Testing
import YrsBridge
@testable import RemioCore

/// Stage 2, step 5: properties, inserted atoms and blocks, references, colours and carets.
struct NoteExtrasTests {
    func doc(_ text: String) -> (YrsDoc, NoteEdits) {
        let d = YrsDoc()
        let e = NoteEdits(doc: d)
        e.replace(0, 0, with: text)
        return (d, e)
    }

    @Test func propsStoreEmptyAsNullAndDefaultsOnlyFillMissingKeys() {
        let (d, _) = doc("x")
        let p = NoteProps(doc: d)
        p.set("a", .string("hi"))
        p.set("b", .string(""))
        p.set("c", .array([]))
        #expect(p.values() == ["a": .string("hi"), "b": .null, "c": .null])
        let defs = [PropDef(id: "a", name: "A", type: "text", defaultValue: .string("no")),
                    PropDef(id: "d", name: "D", type: "date", defaultValue: .string("@today")),
                    PropDef(id: "u", name: "U", type: "user", defaultValue: .string("@author")),
                    PropDef(id: "n", name: "N", type: "number")]
        p.applyDefaults(defs, me: "me-id", today: "2026-12-13")
        #expect(p.values() == ["a": .string("hi"), "b": .null, "c": .null, "d": .string("2026-12-13"), "u": .string("me-id")])
        p.drop("b")
        #expect(p.values()["b"] == nil)
        #expect(NoteProps.multi(.array([.string("x"), .number(1)])) == ["x"])
        #expect(NoteProps.number(.string("3")) == nil && NoteProps.number(.number(3)) == 3)
        #expect(NoteProps.checked(.bool(true)) && !NoteProps.checked(.string("true")))
        #expect(NoteProps.text(.number(2)) == "")
    }

    @Test func propDefDecodesWhatTheServerSends() throws {
        let json = #"[{"id":"p1","name":"Stav","type":"select","options":[{"name":"Hotovo","color":"green"}],"colored":true,"is_global":false,"default_value":null,"position":"a1","mine":true}]"#
        let defs = try JSONDecoder().decode([PropDef].self, from: Data(json.utf8))
        #expect(defs == [PropDef(id: "p1", name: "Stav", type: "select", options: [PropOption(name: "Hotovo", color: "green")], colored: true, position: "a1")])
        let info = try JSONDecoder().decode(NoteInfo.self, from: Data(#"{"created_at":"x","updated_at":"y","created_by":"Jana","path":null,"words":3,"properties":[],"backlinks":[{"id":"b","title":"B"}]}"#.utf8))
        #expect(info.words == 3 && info.backlinks == [Backlink(id: "b", title: "B")] && info.createdBy == "Jana")
    }

    @Test func aMentionGoesInMidTextWithASpaceAfterIt() {
        let (_, e) = doc("Ask about it")
        let c = e.insertAtom("mention", ["userId": .string("u1"), "name": .string("Jana")], at: 4)
        let p = e.flow().paras[0]
        #expect(p.text == "Ask @Jana about it")
        #expect(c == NoteCaret(path: [0], offset: 10))
        #expect(p.parts.compactMap(\.atom).map(\.tag) == ["mention"])
        #expect(p.parts.compactMap(\.atom).first?.str("userId") == "u1")
        // typing goes on after the space
        e.replace(10, 0, with: "now ")
        #expect(e.flow().paras[0].text == "Ask @Jana now about it")
    }

    @Test func aNoteLinkReplacesTheSelectionAndIsRefusedInCode() {
        let (_, e) = doc("See this")
        e.insertAtom("noteLink", ["noteId": .string("n1"), "title": .string("Other")], at: 4, replacing: 4)
        #expect(e.flow().paras[0].text == "See Other ")
        #expect(NoteRefs(e.tree()).notes == [NoteRefs.Ref(id: "n1", title: "Other")])
        e.setStyle(.code, 0, 0)
        #expect(e.insertAtom("mention", ["userId": .string("u"), "name": .string("X")], at: 1) == nil)
    }

    @Test func blocksGoAfterTheParagraphAndReplaceAnEmptyOne() {
        let (_, e) = doc("Title\n")
        // the caret is on the empty second paragraph: the image takes its place
        let c = e.insertBlock("image", ["src": .string(NoteFiles.src("0193e3a0-0000-7000-8000-000000000001")), "alt": .string("cat.png")], at: 6)
        var f = e.flow()
        #expect(f.paras.map(\.tag) == ["paragraph", "image"])
        #expect(c == NoteCaret(path: [1], offset: 1))
        e.insertBlock("attachment", ["id": .string("f1"), "name": .string("a.pdf"), "size": .number(10)], at: 2)
        f = e.flow()
        #expect(f.paras.map(\.tag) == ["paragraph", "attachment", "image"])
        // typing after a block starts a paragraph after it
        e.replace(f.paras[2].start + 1, 0, with: "below")
        #expect(e.flow().paras.map(\.text).last == "below")
    }

    @Test func onlyFilesOfTheServerAreFetched() {
        let id = "0193e3a0-0000-7000-8000-000000000001"
        #expect(NoteFiles.id(fromSrc: "/api/v1/notes/files/\(id)") == id)
        #expect(NoteFiles.id(fromSrc: "https://evil.example/api/v1/notes/files/\(id)") == nil)
        #expect(NoteFiles.id(fromSrc: "/api/v1/notes/files/../../me") == nil)
        #expect(NoteFiles.id(fromSrc: "/api/v1/notes/files/\(id)?x=1") == nil)
    }

    @Test func refsAreCollectedOnceAndColoursAreStable() {
        let (_, e) = doc("a")
        e.insertAtom("noteLink", ["noteId": .string("n1"), "title": .string("One")], at: 1)
        e.insertAtom("noteLink", ["noteId": .string("n1"), "title": .string("One")], at: 0)
        e.insertAtom("taskRef", ["taskId": .string("t1"), "title": .string("Buy")], at: 0)
        let r = NoteRefs(e.tree())
        #expect(r.notes.count == 1 && r.tasks == [NoteRefs.Ref(id: "t1", title: "Buy")])
        // Java's "abc".hashCode() is 96354; 96354 mod 6 = 0
        #expect(NotePalette.color(for: "abc") == NotePalette.colors[0])
        #expect(NotePalette.color(for: "0193e3a0-0000-7000-8000-000000000001") == NotePalette.color(for: "0193e3a0-0000-7000-8000-000000000001"))
    }

    @Test func caretsMapBothWaysAcrossBlocksAtomsAndEmptyLines() {
        let (d, e) = doc("Title\n\nEnd")
        e.insertAtom("mention", ["userId": .string("u"), "name": .string("Jo")], at: 7)
        let f = e.flow() // "Title\n\n@Jo End"
        #expect(f.text == "Title\n\n@Jo End")
        for o in [0, 3, 5, 6, 7, 10, 11, 14] {
            let s = NoteCursors.sticky(d, f, offset: o)
            #expect(s != nil)
            #expect(NoteCursors.resolve(d, f, s!) == o, "offset \(o)")
        }
    }
}
