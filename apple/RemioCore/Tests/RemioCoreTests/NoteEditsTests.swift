import Foundation
import Testing
import YrsBridge
@testable import RemioCore

/// The editor's mapping between the note document and one text (D-076), against the vector written by real Yjs and
/// against documents built by the edits themselves.
struct NoteEditsTests {
    static func vectorDoc() throws -> YrsDoc {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().appendingPathComponent("../../../../yrs-bridge/tests/vector1.json").standardized
        let all = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! [String: String]
        let s = Array(all["update"]!.utf8)
        var bytes = Data()
        for i in stride(from: 0, to: s.count - 1, by: 2) { bytes.append(UInt8(String(bytes: s[i...i + 1], encoding: .ascii)!, radix: 16)!) }
        let d = YrsDoc()
        try d.applyUpdate(update: bytes)
        return d
    }

    /// A document typed line by line: "Title\nOne\nTwo".
    static func typed(_ text: String) -> (YrsDoc, NoteEdits) {
        let d = YrsDoc()
        let e = NoteEdits(doc: d)
        e.replace(0, 0, with: text)
        return (d, e)
    }

    func texts(_ e: NoteEdits) -> [String] { e.flow().paras.map(\.text) }
    func tags(_ e: NoteEdits) -> [String] { e.flow().tree.compactMap(\.element?.tag) }

    @Test func theVectorBecomesParagraphsOfOneText() throws {
        let f = NoteEdits(doc: try Self.vectorDoc()).flow()
        #expect(f.paras.map(\.text) == ["Title", "Hello bold and link", "Buy milk", "See Other"])
        #expect(f.text == "Title\nHello bold and link\nBuy milk\nSee Other")
        #expect(f.paras.map(\.block) == [.heading(2), .paragraph, .paragraph, .paragraph])
        #expect(f.paras[2].marker == .task(checked: true, item: [2, 0]))
        #expect(f.paras[2].listDepth == 1)
        #expect(f.paras.map(\.start) == [0, 6, 26, 35])
        #expect(f.paras[3].parts.last?.atom?.tag == "noteLink")
        #expect(f.paras[1].marks(at: 8)["bold"] == .object([:]))
        #expect(f.paras[1].marks(at: 19).isEmpty) // typing at the end of a link does not extend it
        #expect(f.title == "Title")
        #expect(f.locate(5)! == (0, 5))
        #expect(f.locate(6)! == (1, 0))
        #expect(f.offset(of: NoteCaret(path: [2, 0, 0], offset: 3)) == 29)
    }

    /// A new note starts with Heading 1, its title; Enter at its end goes on with plain text (D-080).
    @Test func aNewNoteStartsWithHeadingOne() throws {
        let (_, e) = Self.typed("Title\nBody")
        #expect(e.flow().paras.map(\.block) == [.heading(1), .paragraph])
        e.setStyle(.body, 0, 0)
        #expect(e.flow().paras.map(\.block) == [.paragraph, .paragraph])
    }

    /// A paragraph of lines broken by Shift+Enter is one title; a style splits the lines first, so each gets it.
    @Test func aStyleSplitsLinesBrokenInsideAParagraph() throws {
        let (_, e) = Self.typed("Title")
        e.insertAtom("hardBreak", [:], at: 5, replacing: 0)
        e.replace(6, 0, with: "One")
        e.insertAtom("hardBreak", [:], at: 9, replacing: 0)
        e.replace(10, 0, with: "Two")
        #expect(texts(e).count == 1)
        let n = e.flow().text.utf16.count
        e.setStyle(.heading2, 0, n)
        // insertAtom leaves a space after the break it puts in
        #expect(texts(e).map { $0.trimmingCharacters(in: .whitespaces) } == ["Title", "One", "Two"])
        #expect(e.flow().paras.map(\.block) == [.heading(2), .heading(2), .heading(2)])
        #expect(e.flow().text.utf16.count == n)

        // a code block of three lines turned into text is three paragraphs again
        let (_, c) = Self.typed("Code")
        c.setStyle(.code, 0, 0)
        _ = c.enter(at: 4)
        c.replace(5, 0, with: "More")
        #expect(texts(c).count == 1)
        c.setStyle(.body, 0, 9)
        #expect(texts(c) == ["Code", "More"])
        #expect(c.flow().paras.map(\.block) == [.paragraph, .paragraph])
    }

    @Test func typingInsideBoldStaysBoldAndExplicitMarksWin() throws {
        let e = NoteEdits(doc: try Self.vectorDoc())
        #expect(e.replace(16, 0, with: "er") == NoteCaret(path: [1], offset: 12)) // "Hello bolder"
        var runs = e.flow().paras[1].parts[0].runs
        #expect(runs[1] == XRun(text: "bolder", marks: ["bold": .object([:])]))
        e.replace(18, 0, with: "!", marks: [:])
        runs = e.flow().paras[1].parts[0].runs
        #expect(runs.map(\.text) == ["Hello ", "bolder", "! and ", "link"])
        #expect(runs[2].marks.isEmpty)
        #expect(e.flow().paras[1].text == "Hello bolder! and link")
    }

    @Test func enterSplitsKeepsMarksAndEndsAHeading() throws {
        let e = NoteEdits(doc: try Self.vectorDoc())
        #expect(e.enter(at: 14) == NoteCaret(path: [2], offset: 0)) // "Hello bo|ld"
        #expect(texts(e).prefix(3) == ["Title", "Hello bo", "ld and link"])
        #expect(e.flow().paras[2].parts[0].runs.first == XRun(text: "ld", marks: ["bold": .object([:])]))
        #expect(e.enter(at: 5) == NoteCaret(path: [1], offset: 0))
        #expect(e.flow().paras[1].block == .paragraph && texts(e)[1] == "")
    }

    @Test func enterInATaskMakesAnUncheckedOneAndAnEmptyItemEndsTheList() throws {
        let e = NoteEdits(doc: try Self.vectorDoc())
        let end = e.flow().paras[2].start + 8
        #expect(e.enter(at: end) == NoteCaret(path: [2, 1, 0], offset: 0))
        e.replace(end + 1, 0, with: "Eggs")
        var f = e.flow()
        #expect(f.paras[3].marker == .task(checked: false, item: [2, 1]) && f.paras[3].text == "Eggs")
        let caret = e.enter(at: f.paras[3].start + 4)!
        #expect(caret == NoteCaret(path: [2, 2, 0], offset: 0))
        #expect(e.enter(at: e.flow().offset(of: caret)!) == NoteCaret(path: [3], offset: 0))
        f = e.flow()
        #expect(tags(e) == ["heading", "paragraph", "taskList", "paragraph", "paragraph"])
        #expect(f.paras[4].marker == nil && f.paras[4].text == "")
    }

    @Test func backspaceJoinsParagraphsAndTakesAnItemOutOfItsList() throws {
        let e = NoteEdits(doc: try Self.vectorDoc())
        // the start of "Buy milk": its separator goes, the item leaves the list
        #expect(e.replace(25, 1, with: "") == NoteCaret(path: [2], offset: 0))
        #expect(tags(e) == ["heading", "paragraph", "paragraph", "paragraph"])
        // now it joins the paragraph before, which keeps its marks
        e.replace(25, 1, with: "")
        #expect(texts(e) == ["Title", "Hello bold and linkBuy milk", "See Other"])
        // the joined text comes as a text node of its own after the link, without the link's mark
        let parts = e.flow().paras[1].parts
        #expect(parts.last?.runs == [XRun(text: "Buy milk")])
        #expect(parts.first?.runs.last?.marks["link"] != nil)
    }

    @Test func deletingAcrossParagraphsJoinsTheEnds() throws {
        let (_, e) = Self.typed("Title\nOne\nTwo\nThree")
        #expect(e.replace(7, 9, with: "X") == NoteCaret(path: [1], offset: 2))
        #expect(texts(e) == ["Title", "OXree"])
    }

    @Test func pastedLinesBecomeParagraphs() {
        let (_, e) = Self.typed("Title\nab")
        #expect(e.replace(7, 0, with: "1\n2\n3") == NoteCaret(path: [3], offset: 1))
        #expect(texts(e) == ["Title", "a1", "2", "3b"])
    }

    @Test func anAtomIsDeletedWholeOrNotAtAll() throws {
        let e = NoteEdits(doc: try Self.vectorDoc())
        let before = e.flow()
        #expect(e.replace(41, 1, with: "") == nil) // inside "Other"
        #expect(e.flow() == before)
        #expect(e.replace(39, 5, with: "") != nil)
        #expect(texts(e).last == "See ")
    }

    @Test func marksToggleOverParagraphs() {
        let (_, e) = Self.typed("Title\nOne\nTwo")
        e.toggle(.bold, 7, 5) // "ne\nTw"
        var f = e.flow()
        #expect(f.paras[1].parts[0].runs == [XRun(text: "O"), XRun(text: "ne", marks: ["bold": .object([:])])])
        #expect(f.paras[2].parts[0].runs.first == XRun(text: "Tw", marks: ["bold": .object([:])]))
        #expect(e.has(.bold, 7, 5) && !e.has(.bold, 6, 6))
        e.toggle(.bold, 7, 5)
        f = e.flow()
        #expect(f.paras[1].parts[0].runs == [XRun(text: "One")])
        e.toggle(.strike, 6, 3)
        #expect(e.flow().paras[1].parts[0].runs == [XRun(text: "One", marks: ["strike": .object([:])])])
    }

    @Test func stylesChangeBlocks() {
        let (_, e) = Self.typed("Title\nOne\nTwo\nThree")
        e.toggle(.italic, 6, 3)
        e.setStyle(.heading1, 0, 0)
        #expect(e.style(at: 0) == .heading1)
        e.setStyle(.heading3, 2, 0)
        #expect(e.flow().paras[0].block == .heading(3))
        e.setStyle(.code, 6, 0)
        #expect(e.flow().paras[1].block == .code && e.flow().paras[1].parts[0].runs == [XRun(text: "One")])
        e.setStyle(.body, 6, 0)
        #expect(e.style(at: 6) == .body)
        #expect(texts(e) == ["Title", "One", "Two", "Three"])
    }

    @Test func listsWrapJoinChangeKindAndUnwrap() {
        let (_, e) = Self.typed("Title\nOne\nTwo\nThree")
        e.setStyle(.bullets, 6, 0)
        e.setStyle(.bullets, 10, 0) // the list after joins the one before
        #expect(tags(e) == ["heading", "bulletList", "paragraph"])
        #expect(e.flow().paras[1...2].map(\.marker) == [.bullet, .bullet])
        e.setStyle(.checklist, 6, 5)
        #expect(tags(e) == ["heading", "taskList", "paragraph"])
        #expect(e.flow().paras[2].marker == .task(checked: false, item: [1, 1]))
        e.setChecked(item: [1, 1], true)
        #expect(e.flow().paras[2].marker == .task(checked: true, item: [1, 1]))
        e.setStyle(.checklist, 6, 5)
        #expect(tags(e) == ["heading", "paragraph", "paragraph", "paragraph"])
        #expect(texts(e) == ["Title", "One", "Two", "Three"])
        e.setStyle(.numbered, 14, 0)
        #expect(e.flow().paras[3].marker == .ordered(1))
    }

    @Test func quotesAndCalloutsWrapAndUnwrap() {
        let (_, e) = Self.typed("Title\nOne\nTwo")
        e.setStyle(.quote, 6, 5)
        #expect(tags(e) == ["heading", "blockquote"])
        #expect(e.flow().paras[1...2].map(\.quote) == [1, 1])
        #expect(e.style(at: 7) == .quote)
        // backspace at the start of the quote takes its first paragraph out
        e.replace(5, 1, with: "")
        #expect(tags(e) == ["heading", "paragraph", "blockquote"])
        e.setStyle(.quote, 10, 0)
        #expect(tags(e) == ["heading", "paragraph", "paragraph"])
        e.setStyle(.callout, 6, 0)
        #expect(e.flow().paras[1].callout == "info")
    }

    @Test func blocksWithoutTextTakeOnePlace() throws {
        let d = YrsDoc()
        let e = NoteEdits(doc: d)
        e.replace(0, 0, with: "Title\nAfter")
        try d.insertElement(fragment: "default", path: [], index: 1, tag: "horizontalRule", attrs: [])
        #expect(e.flow().text == "Title\n\u{FFFC}\nAfter")
        // typing before the rule starts a paragraph there
        #expect(e.replace(6, 0, with: "x") == NoteCaret(path: [1], offset: 1))
        #expect(tags(e) == ["heading", "paragraph", "horizontalRule", "paragraph"])
        // backspace at the start of the next paragraph removes the rule
        e.replace(9, 1, with: "")
        #expect(tags(e) == ["heading", "paragraph", "paragraph"])
        #expect(texts(e) == ["Title", "x", "After"])
    }

    @Test func anEmptyNoteGetsAParagraphAndEditsConvergeElsewhere() throws {
        let (d, e) = Self.typed("Nákup 😀\nmléko")
        #expect(e.flow().title == "Nákup 😀")
        #expect(e.flow().paras[1].start == 9) // the emoji is two UTF-16 units
        e.toggle(.bold, 9, 5)
        let other = YrsDoc()
        try other.applyUpdate(update: d.encodeState())
        #expect(other.fragmentJson(name: "default") == d.fragmentJson(name: "default"))
    }
}
