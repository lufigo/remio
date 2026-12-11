import Testing
@testable import RemioCore

struct ReorderTests {
    let p = ["a0", "a1", "a2", "a3"]

    private func order(after from: Int, _ pos: String?) -> [String] {
        var q = p
        q[from] = pos!
        return q.indices.sorted { q[$0] < q[$1] }.map { p[$0] }
    }

    @Test func dragDownLandsBetweenTheNewNeighbours() {
        #expect(order(after: 0, Reorder.position(from: 0, to: 3, in: p)) == ["a1", "a2", "a0", "a3"])
        #expect(order(after: 0, Reorder.position(from: 0, to: 4, in: p)) == ["a1", "a2", "a3", "a0"])
    }

    @Test func dragUpLandsBeforeTheTarget() {
        #expect(order(after: 3, Reorder.position(from: 3, to: 0, in: p)) == ["a3", "a0", "a1", "a2"])
        #expect(order(after: 2, Reorder.position(from: 2, to: 1, in: p)) == ["a0", "a2", "a1", "a3"])
    }

    @Test func droppingInPlaceChangesNothing() {
        #expect(Reorder.position(from: 1, to: 1, in: p) == nil)
        #expect(Reorder.position(from: 1, to: 2, in: p) == nil)
        #expect(Reorder.position(from: 5, to: 0, in: p) == nil)
    }

    @Test func nudgeMovesOneStepAndStopsAtTheEnds() {
        #expect(order(after: 1, Reorder.nudge(1, by: -1, in: p)) == ["a1", "a0", "a2", "a3"])
        #expect(order(after: 1, Reorder.nudge(1, by: 1, in: p)) == ["a0", "a2", "a1", "a3"])
        #expect(Reorder.nudge(0, by: -1, in: p) == nil)
        #expect(Reorder.nudge(3, by: 1, in: p) == nil)
    }

    @Test func moveEditsOnlyThePosition() {
        let t = Rec(entity: "task", id: "x", listId: "l", fields: ["title": Field(v: .string("x"), hlc: "1.0000.x")]).asTask
        let e = Edits.move(t, to: "a5")
        #expect(e.entity == Entities.task && e.fields == ["position": .string("a5")])
    }
}
