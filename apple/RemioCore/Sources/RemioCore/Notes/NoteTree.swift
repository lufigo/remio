import Foundation

/// What a note list shows (D-065): a whole collection, a folder with everything under it, or the notes shared one by one.
public enum NoteScope: Hashable, Sendable {
    case collection(String)
    case folder(String)
    case shared
    /// Notes that mention the user; they come from the store (`NotesStore.mentions`), not from the tree.
    case mentions
}

/// A row of a note list: the note, and where it lives when that is not the scope itself (artifact IpadPoznamky).
public struct NoteListItem: Hashable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public var preview: String
    public var changedAt: Date?
    public var location: String?
    /// Where the note is, always: its folder, or the collection for a note at its top (the Mac's list, MacPoznamky).
    public var place: String?
    public var sharedBy: String?
    public var template = false
}

/// The notes tree as the user sees it: collections with folders and notes in fractional-index order (the same rule as
/// web and Android: position, then id).
public struct NoteTree: Sendable, Equatable {
    public let data: NotesTreeData
    public let collections: [NoteCollection]
    private let byParent: [ParentKey: [NoteNode]]
    private let byId: [String: NoteNode]

    private struct ParentKey: Hashable { var collection: String; var parent: String? }

    public init(_ data: NotesTreeData) {
        self.data = data
        collections = data.collections.sorted { ($0.position, $0.id) < ($1.position, $1.id) }
        byParent = Dictionary(grouping: data.nodes) { ParentKey(collection: $0.collectionId, parent: $0.parentId) }
            .mapValues { $0.sorted { ($0.position, $0.id) < ($1.position, $1.id) } }
        byId = Dictionary(data.nodes.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    }

    public static func == (a: NoteTree, b: NoteTree) -> Bool { a.data == b.data }

    /// The tree with one node changed, as the user expects it before the server answers (optimistic UI).
    public func updating(_ id: String, _ change: (inout NoteNode) -> Void) -> NoteTree {
        var d = data
        guard let i = d.nodes.firstIndex(where: { $0.id == id }) else { return self }
        change(&d.nodes[i])
        return NoteTree(d)
    }

    /// The tree without a node and everything under it, as a delete leaves it.
    public func removing(_ id: String) -> NoteTree {
        var d = data
        var gone: Set<String> = [id]
        var grew = true
        while grew {
            let more = Set(d.nodes.filter { $0.parentId.map(gone.contains) == true }.map(\.id)).subtracting(gone)
            grew = !more.isEmpty
            gone.formUnion(more)
        }
        d.nodes.removeAll { gone.contains($0.id) }
        return NoteTree(d)
    }

    public func kids(_ collectionId: String, _ parentId: String?) -> [NoteNode] {
        byParent[ParentKey(collection: collectionId, parent: parentId)] ?? []
    }
    public func folders(_ collectionId: String, _ parentId: String?) -> [NoteNode] { kids(collectionId, parentId).filter { !$0.isNote } }
    public func node(_ id: String?) -> NoteNode? { id.flatMap { byId[$0] } }
    public func collection(_ id: String?) -> NoteCollection? { collections.first { $0.id == id } }
    public func shared(_ id: String) -> SharedNote? { data.shared.first { $0.id == id } }

    /// The node and its ancestors, from the node up.
    public func ancestry(_ id: String) -> [NoteNode] {
        var out: [NoteNode] = []
        var cur = node(id)
        while let n = cur, out.count < 1000 { out.append(n); cur = node(n.parentId) }
        return out
    }

    public func descends(_ id: String, from ancestor: String) -> Bool { ancestry(id).contains { $0.id == ancestor } }

    /// The user's role for a node: from its collection, or from a share of the note itself.
    public func role(of nodeId: String) -> NoteRole? {
        if let n = node(nodeId) { return collection(n.collectionId)?.role }
        return shared(nodeId)?.role
    }

    public func canEdit(_ nodeId: String) -> Bool { (role(of: nodeId) ?? .viewer) != .viewer }

    /// Number of notes in a folder and everything under it, or in a whole collection.
    public func noteCount(_ scope: NoteScope) -> Int { notes(in: scope).count }

    /// Notes of a scope, the most recently changed first (Apple Notes order, D-065).
    public func notes(in scope: NoteScope) -> [NoteListItem] {
        switch scope {
        case .shared:
            return data.shared.map {
                NoteListItem(id: $0.id, title: $0.title, preview: Self.body($0.preview, $0.title), changedAt: NoteDates.parse($0.changedAt), location: nil, place: nil, sharedBy: $0.sharedBy)
            }.sorted(by: Self.newestFirst)
        case .mentions:
            return []
        case .collection(let cid):
            return data.nodes.filter { $0.isNote && $0.collectionId == cid }.map { item($0, scopeParent: nil) }.sorted(by: Self.newestFirst)
        case .folder(let fid):
            guard let folder = node(fid) else { return [] }
            return data.nodes.filter { $0.isNote && $0.collectionId == folder.collectionId && $0.id != fid && descends($0.id, from: fid) }
                .map { item($0, scopeParent: fid) }.sorted(by: Self.newestFirst)
        }
    }

    /// A row for a mention: the note as the tree knows it (preview, where it lives), else just its title.
    public func item(for m: NoteMention) -> NoteListItem {
        if let n = node(m.id), n.isNote { return item(n, scopeParent: nil) }
        if let s = shared(m.id) {
            return NoteListItem(id: s.id, title: s.title, preview: Self.body(s.preview, s.title), changedAt: NoteDates.parse(s.changedAt), location: nil, place: nil, sharedBy: s.sharedBy)
        }
        return NoteListItem(id: m.id, title: m.title, preview: "", changedAt: NoteDates.parse(m.updatedAt), location: nil, place: nil, sharedBy: nil)
    }

    private func item(_ n: NoteNode, scopeParent: String?) -> NoteListItem {
        let location = n.parentId == scopeParent ? nil : node(n.parentId)?.title
        let place = node(n.parentId)?.title ?? collection(n.collectionId)?.name
        return NoteListItem(id: n.id, title: n.title, preview: Self.body(n.preview, n.title), changedAt: NoteDates.parse(n.changedAt), location: location,
                            place: place, sharedBy: nil, template: n.template)
    }

    /// Notes this device knows whose title or preview contains every word of `query`, ignoring case and accents: the
    /// instant part of Search Everywhere (Mac ⌘K), before the server's full-text answer. Title matches first, then the
    /// most recently changed; templates are left out, shared notes are in.
    public func searchNotes(_ query: String) -> [NoteListItem] {
        let needles = SearchText.words(query)
        guard !needles.isEmpty else { return [] }
        let own = data.nodes.filter { $0.isNote && !$0.template }.map { item($0, scopeParent: nil) }
        let shared = data.shared.map {
            NoteListItem(id: $0.id, title: $0.title, preview: Self.body($0.preview, $0.title), changedAt: NoteDates.parse($0.changedAt), location: nil, place: nil, sharedBy: $0.sharedBy)
        }
        let hits = (own + shared).filter { SearchText.matches(needles, $0.title + "\n" + $0.preview) }
        let inTitle = { (i: NoteListItem) in SearchText.matches(needles, i.title) }
        return hits.sorted { a, b in
            let ta = inTitle(a), tb = inTitle(b)
            if ta != tb { return ta }
            return Self.newestFirst(a, b)
        }
    }

    /// Folders whose name contains every word of `query`, for Search Everywhere.
    public func searchFolders(_ query: String) -> [NoteNode] {
        let needles = SearchText.words(query)
        guard !needles.isEmpty else { return [] }
        return data.nodes.filter { !$0.isNote && SearchText.matches(needles, $0.title) }
            .sorted { ($0.title.lowercased(), $0.id) < ($1.title.lowercased(), $1.id) }
    }

    /// The preview without the title: the server's starts with the first line, which is the title (MacPoznamky shows
    /// only what follows it).
    static func body(_ preview: String?, _ title: String) -> String {
        guard let p = preview else { return "" }
        let t = title.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty, p.hasPrefix(t) else { return p }
        let rest = p.dropFirst(t.count)
        guard rest.first.map({ $0.isWhitespace }) ?? true else { return p } // "Planet" is not "Plan" and more
        return rest.trimmingCharacters(in: .whitespaces)
    }

    private static func newestFirst(_ a: NoteListItem, _ b: NoteListItem) -> Bool {
        switch (a.changedAt, b.changedAt) {
        case let (x?, y?) where x != y: x > y
        case (_?, nil): true
        case (nil, _?): false
        default: a.id > b.id
        }
    }

    // MARK: order keys

    /// Order key after the last sibling.
    public func positionLast(_ collectionId: String, _ parentId: String?) -> String {
        (try? FractionalIndex.between(kids(collectionId, parentId).last?.position, nil)) ?? "a0"
    }

    /// Order key right after `n`, for a copy.
    public func positionAfter(_ n: NoteNode) -> String {
        let sibs = kids(n.collectionId, n.parentId)
        let next = sibs.firstIndex { $0.id == n.id }.flatMap { $0 + 1 < sibs.count ? sibs[$0 + 1].position : nil }
        return (try? FractionalIndex.between(n.position, next)) ?? positionLast(n.collectionId, n.parentId)
    }

    public func collectionPositionLast() -> String {
        (try? FractionalIndex.between(collections.last?.position, nil)) ?? "a0"
    }

    // MARK: moving

    /// A place a node can be moved to: the top of a collection or a folder in it. `current` is where it is now
    /// (listed for orientation, not choosable).
    public struct MoveTarget: Hashable, Sendable, Identifiable {
        public var collectionId: String
        public var folderId: String?
        public var title: String
        public var depth: Int
        public var current: Bool
        public var id: String { folderId ?? "c:" + collectionId }
    }

    /// Where `n` may go, in tree order: never into itself or below itself, only into collections the user may write,
    /// and to another collection only from one the user owns (the server's rules, 409 `cycle` and 403 otherwise).
    public func moveTargets(for n: NoteNode) -> [MoveTarget] {
        guard let from = collection(n.collectionId), from.canEdit else { return [] }
        var out: [MoveTarget] = []
        func walk(_ c: NoteCollection, _ parent: String?, _ depth: Int) {
            for f in folders(c.id, parent) where f.id != n.id {
                out.append(MoveTarget(collectionId: c.id, folderId: f.id, title: f.title, depth: depth, current: f.id == n.parentId))
                walk(c, f.id, depth + 1)
            }
        }
        for c in collections where c.canEdit && (c.id == n.collectionId || from.isOwner) {
            out.append(MoveTarget(collectionId: c.id, folderId: nil, title: c.name, depth: 0, current: c.id == n.collectionId && n.parentId == nil))
            walk(c, nil, 1)
        }
        return out
    }
}

/// Timestamps from the server (`toISOString`, with milliseconds).
public enum NoteDates {
    public static func parse(_ s: String?) -> Date? {
        guard let s else { return nil }
        return (try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(s)) ?? (try? Date.ISO8601FormatStyle().parse(s))
    }
}

/// The date sections of a note list (artifact IphonePoznamky, IpadPoznamky: Dnes, Posledních 7 dní, Listopad).
public enum NoteDateGroup: Hashable, Sendable {
    case today, previous7Days
    case month(year: Int, month: Int)
    case year(Int)
    case undated

    public static func of(_ date: Date?, now: Date, calendar: Calendar) -> NoteDateGroup {
        guard let date else { return .undated }
        let start = calendar.startOfDay(for: now)
        if date >= start { return .today }
        let day = calendar.startOfDay(for: date)
        let days = calendar.dateComponents([.day], from: day, to: start).day ?? 0
        if days <= 7 { return .previous7Days }
        let y = calendar.component(.year, from: date)
        if y == calendar.component(.year, from: now) { return .month(year: y, month: calendar.component(.month, from: date)) }
        return .year(y)
    }

    /// Consecutive runs of the same group; the items must already be newest first.
    public static func sections(_ items: [NoteListItem], now: Date, calendar: Calendar) -> [(NoteDateGroup, [NoteListItem])] {
        var out: [(NoteDateGroup, [NoteListItem])] = []
        for item in items {
            let g = of(item.changedAt, now: now, calendar: calendar)
            if let last = out.last, last.0 == g { out[out.count - 1].1.append(item) } else { out.append((g, [item])) }
        }
        return out
    }
}
