package cz.remio.core.notes

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

class PmTextTest {
    @Test fun flattensBlocksListsAndAtoms() {
        val doc = Json.parseToJsonElement("""{"type":"doc","content":[
            {"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Title"}]},
            {"type":"paragraph","content":[{"type":"text","text":"See "},{"type":"noteLink","attrs":{"noteId":"x","title":"Other"}},{"type":"text","text":" @ "},{"type":"mention","attrs":{"name":"Jana"}}]},
            {"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"one"}]}]}]},
            {"type":"taskList","content":[{"type":"taskItem","attrs":{"checked":true},"content":[{"type":"paragraph","content":[{"type":"text","text":"done"}]}]},{"type":"taskItem","attrs":{"checked":false},"content":[{"type":"paragraph","content":[{"type":"text","text":"todo"}]}]}]},
            {"type":"image","attrs":{"src":"/x","alt":"pic"}}]}""")
        assertEquals("Title\nSee Other @ @Jana\n• one\n[x] done\n[ ] todo\n[pic]", pmText(doc))
    }
}
