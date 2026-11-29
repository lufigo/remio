package cz.remio.core.model

/**
 * The Tabler icon set (D-046) as the app bundles it: one line per icon, `name<TAB>tags<TAB>path|path|...` (tools/gen-tabler.mjs).
 * List icons are stored by name, so any name the web picker can set is drawable here.
 */
class TablerIndex(text: String) {
    class Icon(val name: String, val tags: String, private val raw: String) {
        /** SVG path data of the strokes, drawn 24x24 with a 2 px round stroke. */
        val paths: List<String> by lazy(LazyThreadSafetyMode.NONE) { raw.split('|') }
    }

    val icons: List<Icon> = text.lineSequence().mapNotNull { line ->
        val p = line.split('\t')
        if (p.size == 3 && p[0].isNotBlank()) Icon(p[0], p[1], p[2]) else null
    }.toList()
    private val byName = icons.associateBy { it.name }

    operator fun get(name: String?): Icon? = name?.let(byName::get)

    /** Every word of the query must appear in the name or one of the tags. Exact names first, then names that start with the query. */
    fun search(query: String, limit: Int = 300): List<Icon> {
        val words = query.lowercase().split(' ', '-').filter { it.isNotBlank() }
        if (words.isEmpty()) return icons.take(limit)
        val q = query.trim().lowercase().replace(' ', '-')
        return icons.filter { i -> words.all { w -> i.name.contains(w) || i.tags.contains(w) } }
            .sortedWith(compareBy({ it.name != q }, { !it.name.startsWith(q) }, { it.name }))
            .take(limit)
    }
}
