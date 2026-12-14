import Foundation
import Testing
@testable import RemioCore

@Suite struct CollabTests {
    let hlcNow = "\(Int64(Date().timeIntervalSince1970 * 1000)).0000.dev"
    func rec(_ entity: String, _ id: String, list: String = "L", _ f: [String: JSONValue], deleted: String? = nil) -> Rec {
        Rec(entity: entity, id: id, listId: list, fields: f.mapValues { Field(v: $0, hlc: "1.0000.dev") }, deleted: deleted)
    }

    @Test func smartTaskReusesTagsByNameAndCreatesMissing() {
        let p = SmartEntry.parse("Dobít O2 zítra #Live #nový", today: Day("2026-11-28")!)
        var n = 0
        let r = Edits.smartTask(p, listId: "L", position: "a0", existingTags: [Tag(id: "T1", listId: "L", name: "live")], newId: { n += 1; return "id\(n)" })
        #expect(r.taskId == "id1")
        #expect(r.edits.map(\.entity) == ["task", "task_tag", "tag", "task_tag"])
        #expect(r.edits[0].fields["remind_date"] == .string("2026-11-29"))
        #expect(r.edits[1].fields["tag_id"] == .string("T1"))
        #expect(r.edits[2].fields["name"] == .string("nový"))
        #expect(r.edits[3].fields["tag_id"] == .string("id3"))
    }

    @Test func extrasCollectTagsMembersAttachmentsAndTrash() {
        let old = "\(Int64(Date().timeIntervalSince1970 * 1000) - 40 * 86_400_000).0000.dev"
        let recs = [
            rec("list", "L", ["name": .string("L")]),
            rec("list", "D", list: "D", ["name": .string("Gone")], deleted: hlcNow),
            rec("tag", "T", ["name": .string("x")]),
            rec("task_tag", "TT", ["task_id": .string("A"), "tag_id": .string("T")]),
            rec("list_member", "M1", ["user_id": .string("u1"), "role": .string("owner")]),
            rec("list_member", "M2", ["user_id": .string("u2"), "role": .string("member")]),
            rec("attachment", "F", ["task_id": .string("A"), "filename": .string("a.pdf"), "mime": .string("application/pdf"), "size_bytes": .number(3), "sha256": .string("00"), "status": .string("uploaded")]),
            rec("task", "P", ["title": .string("parent")], deleted: hlcNow),
            rec("task", "C", ["title": .string("child"), "parent_id": .string("P")], deleted: hlcNow),
            rec("task", "O", ["title": .string("too old")], deleted: old),
        ]
        let e = Extras(records: recs)
        #expect(e.tags(of: "A", in: "L").map(\.name) == ["x"])
        #expect(e.isShared("L") && e.owner(of: "L") == "u1")
        #expect(e.attachments["A"]?.first?.uploaded == true)
        #expect(Set(e.trash.map(\.id)) == ["D", "P"]) // the child returns with its parent, the old one is past 30 days
        #expect(e.trash.first { $0.id == "P" }?.daysLeft == 30)
    }

    @Test func searchIgnoresCaseAndDiacritics() {
        let recs = [
            rec("list", "L", ["name": .string("L")]),
            rec("task", "A", ["title": .string("Koupit Mléko"), "position": .string("a")]),
            rec("task", "B", ["title": .string("Chleba"), "notes": .string("celozrnný mléčný"), "position": .string("b")]),
        ]
        let lib = Library(records: recs, today: "2026-11-28")
        #expect(lib.search("mleko").map(\.id) == ["A"])
        #expect(lib.search("MLÉČ celo").map(\.id) == ["B"])
        #expect(lib.search("  ").isEmpty)
    }

    @Test func searchesListNames() {
        let recs = [rec("list", "L", ["name": .string("Přípravy svatby"), "position": .string("a")]), rec("list", "M", ["name": .string("Práce"), "position": .string("b")])]
        let lib = Library(records: recs, today: "2026-11-28")
        #expect(lib.searchLists("pripravy").map(\.id) == ["L"])
        #expect(lib.searchLists("PRACE").map(\.id) == ["M"])
        #expect(lib.searchLists("").isEmpty)
    }
}
