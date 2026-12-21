import Foundation
import Testing
@testable import RemioCore

/// vectors/sync.json, shared with the server and Android (D-028, D-029), read from the source tree like `swift test` sees it.
enum SyncVectors {
    static func cases(_ name: String) -> [[String: Any]] {
        var url = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        let data = try! Data(contentsOf: url.appending(path: "vectors/sync.json"))
        return (try! JSONSerialization.jsonObject(with: data) as! [String: Any])[name] as! [[String: Any]]
    }
}

struct HlcTests {
    @Test func sharedVectors() {
        for c in SyncVectors.cases("hlc_parse") {
            let input = c["in"] as! String
            let expected = c["invalid"] as? Bool == true ? nil
                : Hlc(wall: (c["wall"] as! NSNumber).int64Value, counter: c["counter"] as! Int, tag: c["tag"] as! String)
            #expect(Hlc.parse(input) == expected, "\(input)")
        }
        for c in SyncVectors.cases("hlc_compare") {
            let a = c["a"] as! String, b = c["b"] as! String, cmp = c["cmp"] as! Int
            #expect(Hlc.compare(a, b).signum() == cmp, "\(a) \(b)")
            #expect(Hlc.compare(b, a).signum() == -cmp, "\(b) \(a)")
        }
    }

    @Test func ordersByWallThenCounterThenTag() {
        #expect(Hlc.compare("100.0000.a", "200.0000.a") < 0)
        #expect(Hlc.compare("100.0002.a", "100.0001.z") > 0) // counter compared as a number
        #expect(Hlc.compare("100.0001.a", "100.0001.b") < 0)
        #expect(Hlc.compare("100.0001.a", "100.0001.a") == 0)
    }

    @Test func unparsableSortsLowest() {
        #expect(Hlc.compare("garbage", "1.0000.a") < 0)
        #expect(Hlc.parse("1.0000.a b") == nil)
        #expect(Hlc.parse("1796000000000.0003.0b7f") == Hlc(wall: 1_796_000_000_000, counter: 3, tag: "0b7f"))
    }

    @Test func tickIsMonotonicWithinOneMillisecondAndObserveJumpsAhead() {
        final class Clock: @unchecked Sendable { var t: Int64 = 1000 }
        let now = Clock()
        let c = HlcClock(tag: "dev", now: { now.t })
        #expect(c.tick() == "1000.0000.dev")
        #expect(c.tick() == "1000.0001.dev") // same ms: the counter moves
        now.t = 999 // the wall clock went backwards
        #expect(c.tick() == "1000.0002.dev")
        c.observe("5000.0007.srv")
        #expect(c.tick() == "5000.0008.dev")
    }
}

struct Uuid7Tests {
    @Test func hasVersionVariantAndTimestamp() throws {
        let id = Uuid7.generate(now: 0x018f_1234_5678, random: { [UInt8](repeating: 0xff, count: $0) })
        #expect(id == "018f1234-5678-7fff-bfff-ffffffffffff")
        let re = try Regex("^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
        #expect(Uuid7.generate().wholeMatch(of: re) != nil)
    }

    @Test func sortsByCreationTime() {
        #expect(Uuid7.generate(now: 1_000) < Uuid7.generate(now: 2_000))
        #expect(Uuid7.generate() != Uuid7.generate())
    }
}

/// Vectors from the `fractional-indexing` package tests, so web, Android and Apple order tasks identically.
struct FractionalIndexTests {
    private func k(_ a: String?, _ b: String?) throws -> String { try FractionalIndex.between(a, b) }

    @Test func vectors() throws {
        for c in SyncVectors.cases("fractional_between") {
            let a = c["a"] as? String, b = c["b"] as? String
            if c["error"] as? Bool == true {
                #expect(throws: FractionalIndex.Failure.self, "\(String(describing: a)) \(String(describing: b))") { try k(a, b) }
            } else {
                #expect(try k(a, b) == c["key"] as? String, "\(String(describing: a)) \(String(describing: b))")
            }
        }
    }

    @Test func keysStayOrderedWhenInsertedRepeatedly() throws {
        var hi = "a1"
        var keys = ["a0", hi]
        for _ in 0..<40 { hi = try k("a0", hi); keys.insert(hi, at: 1) } // always right after a0
        #expect(keys.sorted() == keys)
    }

    @Test func rejectsUnorderedOrInvalid() {
        #expect(throws: FractionalIndex.Failure.self) { try k("a1", "a0") }
        #expect(throws: FractionalIndex.Failure.self) { try k("a1", "a1") }
        #expect(throws: FractionalIndex.Failure.self) { try k("a10", nil) } // trailing zero
    }
}

struct RecordTests {
    @Test func trashFollowsNewestOfDeleteAndRestore() throws {
        let json = #"{"entity":"task","id":"t1","list_id":"l1","seq":7,"fields":{"title":{"v":"Dobít O2","hlc":"1.0000.a"},"urgent":{"v":true,"hlc":"1.0000.a"},"priority":{"v":2,"hlc":"1.0000.a"}},"deleted":"5.0000.a","restored":null}"#
        var r = try JSONDecoder().decode(Rec.self, from: Data(json.utf8))
        #expect(r.isDeleted)
        #expect(r.fields["title"]?.v.string == "Dobít O2")
        #expect(r.fields["urgent"]?.v.bool == true)
        #expect(r.fields["priority"]?.v.int == 2)
        r.restored = "6.0000.a"
        #expect(!r.isDeleted)
    }

    @Test func storesRecordsAndMetaAndErasesThem() throws {
        let db = try AppDatabase.inMemory()
        try db.put([Rec(entity: "list", id: "l1", listId: "l1", seq: 3, fields: ["name": Field(v: .string("Práce"), hlc: "1.0000.a")])])
        try db.setMeta("cursor", "3")
        #expect(try db.records(entity: "list").first?.fields["name"]?.v.string == "Práce")
        #expect(try db.meta("cursor") == "3")
        try db.eraseAll()
        #expect(try db.records().isEmpty)
        #expect(try db.meta("cursor") == nil)
    }
}
