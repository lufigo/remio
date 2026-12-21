package cz.remio.core

import cz.remio.core.sync.FractionalIndex
import cz.remio.core.sync.Field
import cz.remio.core.sync.Hlc
import cz.remio.core.sync.HlcClock
import cz.remio.core.sync.Rec
import cz.remio.core.model.isOwner
import cz.remio.core.model.trashItems
import cz.remio.core.model.memberships
import cz.remio.core.sync.Uuid7
import cz.remio.core.sync.mergeRec
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** vectors/sync.json, shared with the server and Apple (D-028, D-029). */
internal fun syncVectors(name: String): List<JsonObject> =
    Json.parseToJsonElement(File(System.getProperty("sync.vectors")).readText()).jsonObject[name]!!.jsonArray.map { it.jsonObject }

private fun JsonObject.str(k: String) = this[k]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content

class HlcTest {
    @Test fun sharedVectors() {
        for (c in syncVectors("hlc_parse")) {
            val expected = if (c["invalid"] != null) null else Hlc(c.str("wall")!!.toLong(), c.str("counter")!!.toInt(), c.str("tag")!!)
            assertEquals(c.str("in"), expected, Hlc.parse(c.str("in")!!))
        }
        for (c in syncVectors("hlc_compare")) {
            val a = c.str("a")!!; val b = c.str("b")!!; val cmp = c.str("cmp")!!.toInt()
            assertEquals("$a $b", cmp, Integer.signum(Hlc.compare(a, b)))
            assertEquals("$b $a", -cmp, Integer.signum(Hlc.compare(b, a)))
        }
    }

    @Test fun ordersByWallThenCounterThenTag() {
        assertTrue(Hlc.compare("100.0000.a", "200.0000.a") < 0)
        assertTrue(Hlc.compare("100.0002.a", "100.0001.z") > 0) // counter compared as a number
        assertTrue(Hlc.compare("100.0001.a", "100.0001.b") < 0)
        assertEquals(0, Hlc.compare("100.0001.a", "100.0001.a"))
    }

    @Test fun unparsableSortsLowest() {
        assertTrue(Hlc.compare("garbage", "1.0000.a") < 0)
    }

    @Test fun tickIsMonotonicWithinOneMillisecondAndObserveJumpsAhead() {
        var t = 1000L
        val c = HlcClock("dev", now = { t })
        assertEquals("1000.0000.dev", c.tick())
        assertEquals("1000.0001.dev", c.tick()) // same ms: the counter moves
        t = 999 // the wall clock went backwards
        assertEquals("1000.0002.dev", c.tick())
        c.observe("5000.0007.srv")
        assertEquals("5000.0008.dev", c.tick())
    }
}

class Uuid7Test {
    @Test fun hasVersionVariantAndTimestamp() {
        val id = Uuid7.generate(now = 0x018f_1234_5678L, rand = { ByteArray(it) { 0xff.toByte() } })
        assertEquals("018f1234-5678-7fff-bfff-ffffffffffff", id)
        assertTrue(Regex("^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$").matches(Uuid7.generate()))
    }

    @Test fun sortsByCreationTime() {
        assertTrue(Uuid7.generate(now = 1_000) < Uuid7.generate(now = 2_000))
        assertNotEquals(Uuid7.generate(), Uuid7.generate())
    }
}

/** Vectors from the `fractional-indexing` package tests, so Android and web order tasks identically. */
class FractionalIndexTest {
    private fun k(a: String?, b: String?) = FractionalIndex.between(a, b)

    @Test fun vectors() {
        for (c in syncVectors("fractional_between")) {
            val a = c.str("a"); val b = c.str("b")
            if (c["error"] != null) assertThrows("$a $b", IllegalArgumentException::class.java) { k(a, b) }
            else assertEquals("$a $b", c.str("key"), k(a, b))
        }
    }

    @Test fun keysStayOrderedWhenInsertedRepeatedly() {
        var hi = "a1"
        val keys = mutableListOf("a0", hi)
        repeat(40) { hi = k("a0", hi); keys.add(1, hi) } // always insert right after a0
        assertEquals(keys.sorted(), keys)
    }

    @Test fun rejectsUnorderedOrInvalid() {
        assertThrows(IllegalArgumentException::class.java) { k("a1", "a0") }
        assertThrows(IllegalArgumentException::class.java) { k("a1", "a1") }
        assertThrows(IllegalArgumentException::class.java) { k("a10", null) } // trailing zero
    }
}

class MergeTest {
    private fun rec(vararg f: Pair<String, Pair<String, String>>, deleted: String? = null, restored: String? = null, seq: Long = 0) =
        Rec("task", "t1", "l1", seq, f.associate { (n, v) -> n to Field(JsonPrimitive(v.first), v.second) }, deleted, restored)

    @Test fun higherHlcWinsPerField() {
        val a = rec("title" to ("old" to "100.0000.a"), "notes" to ("n1" to "300.0000.a"))
        val b = rec("title" to ("new" to "200.0000.b"), "notes" to ("n0" to "100.0000.b"), seq = 5)
        val m = mergeRec(a, b)
        assertEquals(JsonPrimitive("new"), m.fields["title"]!!.v)
        assertEquals(JsonPrimitive("n1"), m.fields["notes"]!!.v)
        assertEquals(5, m.seq)
    }

    @Test fun busyFromTheServerDropsWhatWasReadable() {
        val read = rec("title" to ("Onkologie" to "100.0000.a"), "start" to ("2026-12-17T10:30:00" to "100.0000.a"), seq = 5)
        val busy = rec("start" to ("2026-12-17T10:30:00" to "100.0000.a"), seq = 9).copy(busy = true)
        val m = mergeRec(read, busy)
        assertTrue(m.busy)
        assertEquals(setOf("start"), m.fields.keys)
        // an older page that still says busy does not wipe a record already readable again
        val again = mergeRec(read.copy(seq = 12), busy)
        assertEquals(setOf("title", "start"), again.fields.keys)
        assertTrue(!again.busy)
    }

    @Test fun trashFollowsNewestOfDeleteAndRestore() {
        assertTrue(rec(deleted = "200.0000.a").isDeleted)
        assertTrue(!rec(deleted = "200.0000.a", restored = "300.0000.a").isDeleted)
        assertTrue(rec(deleted = "400.0000.a", restored = "300.0000.a").isDeleted)
        assertTrue(!rec().isDeleted)
        val m = mergeRec(rec(deleted = "200.0000.a"), rec(restored = "250.0000.b"))
        assertTrue(!m.isDeleted)
    }
}

class MembershipTest {
    private fun m(list: String, user: String, role: String, deleted: String? = null) =
        Rec("list_member", "m-$list-$user", list, 1, mapOf("user_id" to Field(JsonPrimitive(user), "1.0000.s"), "role" to Field(JsonPrimitive(role), "1.0000.s")), deleted)

    @Test fun groupsLiveMembersAndFindsTheOwner() {
        val ms = listOf(m("l1", "jana", "owner"), m("l1", "me", "member"), m("l1", "gone", "member", deleted = "2.0000.s"), m("l2", "me", "owner")).memberships()
        assertEquals(listOf("jana", "me"), ms["l1"]!!.map { it.userId })
        assertTrue(!ms.isOwner("l1", "me"))
        assertTrue(ms.isOwner("l1", "jana"))
        assertTrue(ms.isOwner("l2", "me"))
        assertTrue(!ms.isOwner("nope", "me"))
    }
}

class TrashTest {
    private val now = 100L * 86_400_000
    private fun task(id: String, list: String = "l1", deleted: String? = null, parent: String? = null, title: String = "T$id") = Rec(
        "task", id, list, 1,
        buildMap { put("title", Field(JsonPrimitive(title), "1.0000.s")); parent?.let { put("parent_id", Field(JsonPrimitive(it), "1.0000.s")) } }, deleted,
    )
    private val list = Rec("list", "l1", "l1", 1, mapOf("name" to Field(JsonPrimitive("Práce"), "1.0000.s")))

    @Test fun listsDeletedTasksWithTheirSubtasksAndAge() {
        val d = "${now - 3L * 86_400_000}.0000.s"
        val items = trashItems(listOf(list, task("a", deleted = d), task("k", deleted = d, parent = "a"), task("old", deleted = "${now - 40L * 86_400_000}.0000.s"), task("live")), now)
        assertEquals(listOf("a"), items.map { it.id }) // the subtask hides under its parent, the 40-day-old one is gone for good
        assertEquals(1, items[0].subtasks)
        assertEquals(27, items[0].daysLeft)
        assertEquals("Práce", items[0].where)
    }

    @Test fun deletedListShowsItsLiveTaskCount() {
        val dl = list.copy(deleted = "${now - 86_400_000}.0000.s")
        val items = trashItems(listOf(dl, task("a"), task("b")), now)
        assertEquals("list", items[0].kind)
        assertEquals(2, items[0].subtasks)
    }

    @Test fun restoredIsNotInTheTrash() {
        val r = task("a", deleted = "${now - 86_400_000}.0000.s").copy(restored = "${now - 1000}.0000.s")
        assertTrue(trashItems(listOf(list, r), now).isEmpty())
    }
}

class SearchTest {
    private fun task(id: String, title: String, notes: String = "", done: Boolean = false, date: String? = null) =
        cz.remio.core.model.Task(id, "l", title, notes, date, null, false, false, 0, if (done) "2027-01-01T00:00:00Z" else null, "a0", null, false, null, null)

    @Test fun ignoresCaseAndDiacriticsAndSearchesNotesAndTags() {
        val ts = listOf(task("1", "Koupit Kávu"), task("2", "Zavolat", notes = "Ordinace zubaře"), task("3", "Faktura"), task("4", "Hotovo káva", done = true))
        val tags = mapOf("3" to listOf(cz.remio.core.model.Tag("g", "l", "Účetnictví", null)))
        fun ids(q: String, s: cz.remio.core.model.SearchScope = cz.remio.core.model.SearchScope.ALL) = cz.remio.core.model.searchTasks(ts, tags, q, s).map { it.id }
        assertEquals(listOf("1", "4"), ids("kav"))
        assertEquals(listOf("2"), ids("ZUBARE"))
        assertEquals(listOf("3"), ids("#ucetnictvi"))
        assertEquals(listOf("1"), ids("kav", cz.remio.core.model.SearchScope.OPEN))
        assertEquals(listOf("4"), ids("kav", cz.remio.core.model.SearchScope.DONE))
        assertTrue(ids("  ").isEmpty())
    }
}

class TablerIndexTest {
    private val idx = cz.remio.core.model.TablerIndex(
        "alarm\talarm,alarm-clock,clock,reminder\tM5 13a7 7 0 1 0 14 0|M12 10l0 3l2 0\n" +
            "briefcase\tbriefcase,work,job,business\tM3 7h18\n" +
            "clock\tclock,time,watch\tM3 12a9 9 0 1 0 18 0|M12 7v5l3 3\n" +
            "broken line without tabs\n",
    )

    @Test fun parsesIconsAndSplitsPaths() {
        assertEquals(3, idx.icons.size)
        assertEquals(listOf("M5 13a7 7 0 1 0 14 0", "M12 10l0 3l2 0"), idx["alarm"]!!.paths)
        assertNull(idx["nope"]); assertNull(idx[null])
    }

    @Test fun searchMatchesNamesAndTagsAndRanksExactNamesFirst() {
        assertEquals(listOf("briefcase"), idx.search("work").map { it.name })
        assertEquals(listOf("clock", "alarm"), idx.search("clock").map { it.name }) // exact name before a tag match
        assertEquals(listOf("alarm"), idx.search("alarm clock").map { it.name }) // every word must match
        assertEquals(3, idx.search("  ").size)
        assertEquals(1, idx.search("", limit = 1).size)
    }
}
