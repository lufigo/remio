package cz.remio.core.notes

import cz.remio.core.sync.FractionalIndex

/** The notes tree as the user sees it: collections with folders and notes, ordered by fractional index (same order rule as the web). */
class NoteTree(val data: NotesTree) {
    private val byParent: Map<Pair<String, String?>, List<NNode>> =
        data.nodes.groupBy { it.collectionId to it.parentId }.mapValues { (_, v) -> v.sortedWith(compareBy({ it.position }, { it.id })) }
    private val byId = data.nodes.associateBy { it.id }
    val collections: List<NColl> = data.collections.sortedWith(compareBy({ it.position }, { it.id }))

    fun kids(collectionId: String, parentId: String?): List<NNode> = byParent[collectionId to parentId].orEmpty()
    fun node(id: String?): NNode? = id?.let(byId::get)
    fun collection(id: String?): NColl? = collections.firstOrNull { it.id == id }
    fun shared(id: String): SharedNote? = data.shared.firstOrNull { it.id == id }

    /** Titles from the collection down to the node, for breadcrumbs. */
    fun path(id: String): List<String> = generateSequence(node(id)) { node(it.parentId) }.map { it.title }.toList().reversed()

    fun descendsFrom(id: String, ancestor: String): Boolean = generateSequence(node(id)) { node(it.parentId) }.any { it.id == ancestor }

    /** Role in the collection of the node (editing text and the tree needs more than viewer). */
    fun roleOf(nodeId: String): String? = node(nodeId)?.let { collection(it.collectionId)?.role } ?: shared(nodeId)?.role

    /** Order key for a new item after the last sibling. */
    fun positionLast(collectionId: String, parentId: String?): String = FractionalIndex.between(kids(collectionId, parentId).lastOrNull()?.position, null)

    /** Order key for a copy placed right after `n`. */
    fun positionAfter(n: NNode): String {
        val sibs = kids(n.collectionId, n.parentId)
        val next = sibs.getOrNull(sibs.indexOfFirst { it.id == n.id } + 1)?.position
        return FractionalIndex.between(n.position, next)
    }

    /** Order key to drop an item at `index` among the siblings (without `moving` itself). */
    fun positionAt(collectionId: String, parentId: String?, index: Int, moving: String? = null): String {
        val sibs = kids(collectionId, parentId).filter { it.id != moving }
        return FractionalIndex.between(sibs.getOrNull(index - 1)?.position, sibs.getOrNull(index)?.position)
    }

    fun collectionPositionLast(): String = FractionalIndex.between(collections.lastOrNull()?.position, null)
}
