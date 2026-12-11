import Foundation
import Testing
@testable import RemioCore

/// The same cases as Android `CoreTest.kt`, so all clients agree (D-028, D-029).
struct HlcTests {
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
        #expect(try k(nil, nil) == "a0")
        #expect(try k("a0", nil) == "a1")
        #expect(try k("a1", nil) == "a2")
        #expect(try k(nil, "a0") == "Zz")
        #expect(try k("a0", "a1") == "a0V")
        #expect(try k("a0V", "a1") == "a0l")
        #expect(try k("Zz", "a0") == "ZzV")
        #expect(try k("Zz", "a1") == "a0")
        #expect(try k("az", nil) == "b00")
        #expect(try k(nil, "a0V") == "a0")
        #expect(try k(nil, "b99") == "b98")
        #expect(try k("a0", "a0V") == "a0G")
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
