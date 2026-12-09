import { api, AuthError } from "./api";
import { t, t as t_ } from "./i18n.svelte";
import { COLORS } from "./model";
import { bySibling, descendsFrom, positionAt, type Coll, type NNode, type LinkRow, type Person, type ShareTarget, type SharedNote } from "./notes-tree";
import { store } from "./store.svelte";
import { uuid7 } from "./uuid";

type Gone = { deleted_at: string };
const OPEN_KEY = "remio.notes.open";
const TITLE_DELAY = 500;
const readOpen = (): Record<string, true> => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}"); } catch { return {}; } };

class Notes {
  collections = $state<Coll[]>([]);
  nodes = $state<NNode[]>([]);
  shared = $state<SharedNote[]>([]);
  trash = $state<{ collections: (Coll & Gone)[]; nodes: (NNode & Gone)[] }>({ collections: [], nodes: [] });
  loaded = $state(false);
  open = $state<Record<string, true>>(readOpen());
  renaming = $state<string | null>(null);
  dragId = $state<string | null>(null);
  query = $state("");
  results = $state<{ id: string; title: string; collection_id: string; snippet: string }[] | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private searchSeq = 0;
  private drafts = new Map<string, { title: string; timer: ReturnType<typeof setTimeout> }>(); // titles typed but not yet saved

  sortedCollections = $derived([...this.collections].sort(bySibling));
  private byParent = $derived.by(() => {
    const m = new Map<string, NNode[]>();
    for (const n of this.nodes) { const k = `${n.collection_id}|${n.parent_id ?? ""}`; (m.get(k) ?? m.set(k, []).get(k)!).push(n); }
    for (const v of m.values()) v.sort(bySibling);
    return m;
  });
  kids = (collectionId: string, parentId: string | null) => this.byParent.get(`${collectionId}|${parentId ?? ""}`) ?? [];
  node = (id: string | null) => this.nodes.find((n) => n.id === id) ?? null;
  current = $derived(store.view.kind === "notes" ? this.node(store.view.id) : null);
  /** The open note when it reached the user as a single share (no collection, no tree around it). */
  currentShared = $derived.by(() => {
    const v = store.view;
    return v.kind === "notes" && !this.current ? (this.shared.find((s) => s.id === v.id) ?? null) : null;
  });
  /** What the user may do with the open note: edit its text, and change the tree around it (title, delete). */
  access = $derived.by(() => {
    if (this.current) { const r = this.collectionOf(this.current)?.role ?? "viewer"; return { edit: r !== "viewer", tree: r !== "viewer" }; }
    if (this.currentShared) return { edit: this.currentShared.role === "editor", tree: false };
    return { edit: false, tree: false };
  });
  collectionOf = (n: NNode) => this.collections.find((c) => c.id === n.collection_id) ?? null;

  // ---- loading ----
  async load() {
    try {
      const r = await api<{ collections: Coll[]; nodes: NNode[]; shared?: SharedNote[] }>("/notes/tree");
      this.collections = r.collections;
      this.shared = r.shared ?? [];
      this.nodes = r.nodes.map((n) => (this.drafts.has(n.id) ? { ...n, title: this.drafts.get(n.id)!.title } : n)); // what is being typed wins
      this.loaded = true;
      if (store.view.kind === "notes-trash") await this.loadTrash();
    } catch (e) { this.fail(e, false); }
  }
  async loadTrash() {
    try { this.trash = await api("/notes/trash"); } catch (e) { this.fail(e, false); }
  }
  ensure() { if (!this.loaded) void this.load(); }
  reset() { this.clearSearch(); this.shareTarget = null; this.collections = []; this.nodes = []; this.shared = []; this.trash = { collections: [], nodes: [] }; this.loaded = false; }

  /** A failed write: say so and fall back to the server's state. */
  private fail(e: unknown, reload = true) {
    if (e instanceof AuthError) { store.me = null; return; }
    store.flash(t("errGeneric"));
    if (reload) void this.load();
  }
  private send(method: string, path: string, body?: object) {
    return api(`/notes${path}`, { method, body }).catch((e) => this.fail(e));
  }

  isOpen = (id: string) => !!this.open[id];
  toggle(id: string, on = !this.open[id]) {
    if (on) this.open[id] = true; else delete this.open[id];
    localStorage.setItem(OPEN_KEY, JSON.stringify(this.open));
  }

  // ---- sharing (D-061) ----
  shareTarget = $state<ShareTarget | null>(null);
  people = $state<Person[]>([]);
  private path = (t: ShareTarget) => (t.kind === "collection" ? `/collections/${t.id}/members` : `/nodes/${t.id}/shares`);
  links = $state<LinkRow[]>([]);
  /** The address of a link just made. The server keeps only a hash, so this is the one time it can be shown or copied. */
  freshLink = $state<string | null>(null);
  openShare(t: ShareTarget) { this.shareTarget = t; this.people = []; this.links = []; this.freshLink = null; void this.loadPeople(); void this.loadLinks(); }
  closeShare() { this.shareTarget = null; this.people = []; this.links = []; this.freshLink = null; }
  async loadLinks() {
    const t = this.shareTarget;
    if (!t || t.kind === "collection") return;
    try { const r = await api<LinkRow[]>(`/notes/nodes/${t.id}/links`); if (this.shareTarget?.id === t.id) this.links = r; }
    catch { /* a sharee has no right to links: the section is hidden for them */ }
  }
  async createLink(password: string, expiresAt: string) {
    const t = this.shareTarget;
    if (!t || t.kind === "collection") return;
    try {
      const r = await api<{ token: string }>(`/notes/nodes/${t.id}/links`, { method: "POST", body: { ...(password ? { password } : {}), ...(expiresAt ? { expires_at: new Date(`${expiresAt}T23:59:59`).toISOString() } : {}) } });
      this.freshLink = `${location.origin}/p/${r.token}`;
    } catch (e) { store.flash((e as { code?: string }).code === "links_disabled" ? t_("errLinksOff") : t_("errGeneric")); }
    await this.loadLinks();
  }
  async revokeLink(id: string) {
    try { await api(`/notes/links/${id}`, { method: "DELETE" }); } catch (e) { this.fail(e, false); }
    this.freshLink = null;
    await this.loadLinks();
  }
  async loadPeople() {
    const t = this.shareTarget;
    if (!t || t.kind === "folder") return;
    try {
      const r = await api<Person[]>(`/notes${this.path(t)}`);
      if (this.shareTarget?.id === t.id) this.people = r;
    } catch (e) { if ((e as { status?: number }).status === 404 || (e as { status?: number }).status === 403) this.closeShare(); else this.fail(e, false); }
  }
  /** Adds the person or changes the role; no confirmation from their side (D-061). */
  async setPerson(userId: string, role: "editor" | "viewer") {
    const tg = this.shareTarget;
    if (!tg) return;
    try { await api(`/notes${this.path(tg)}/${userId}`, { method: "PUT", body: { role } }); }
    catch (e) { store.flash((e as { code?: string }).code === "already_member" ? t("errAlreadyMember") : t("errGeneric")); }
    await this.loadPeople();
  }
  async removePerson(userId: string) {
    const t = this.shareTarget;
    if (!t) return;
    try { await api(`/notes${this.path(t)}/${userId}`, { method: "DELETE" }); } catch (e) { this.fail(e, false); }
    if (userId === store.me?.id) this.closeShare();
    await this.loadPeople();
    await this.load();
  }
  /** The sharee drops a note shared with them, or a member leaves a collection. */
  async leave(t: ShareTarget) {
    try { await api(`/notes${this.path(t)}/${store.me!.id}`, { method: "DELETE" }); } catch (e) { this.fail(e, false); }
    if (this.shareTarget?.id === t.id) this.closeShare();
    if (store.view.kind === "notes" && store.view.id && (t.kind === "note" ? store.view.id === t.id : this.node(store.view.id)?.collection_id === t.id)) store.go({ kind: "notes", id: null });
    await this.load();
  }

  // ---- search ----
  /** Debounced; a slow answer to an older query never replaces a newer one. */
  search(q: string) {
    this.query = q;
    clearTimeout(this.searchTimer);
    const seq = ++this.searchSeq;
    if (!q.trim()) { this.results = null; return; }
    this.searchTimer = setTimeout(async () => {
      try {
        const r = await api<NonNullable<typeof this.results>>(`/notes/search?q=${encodeURIComponent(q.trim())}`);
        if (seq === this.searchSeq) this.results = r;
      } catch (e) { if (seq === this.searchSeq) this.fail(e, false); }
    }, 250);
  }
  clearSearch() { this.search(""); }

  // ---- create ----
  createCollection() {
    const id = uuid7();
    const last = this.sortedCollections.at(-1);
    const c: Coll = { id, name: t("newCollection"), color: COLORS[this.collections.length % COLORS.length]!, icon: null, position: positionAt(last ? [last] : [], last ? 1 : 0), role: "owner" };
    this.collections.push(c);
    this.toggle(id, true);
    this.renaming = id;
    void this.send("POST", "/collections", { id, name: c.name, color: c.color, position: c.position });
  }
  createNode(collectionId: string, parentId: string | null, kind: NNode["kind"]) {
    const sib = this.kids(collectionId, parentId);
    const n: NNode = { id: uuid7(), collection_id: collectionId, parent_id: parentId, kind, title: kind === "folder" ? t("newFolder") : "", icon: null, position: positionAt(sib, sib.length) };
    this.nodes.push(n);
    this.toggle(collectionId, true);
    if (parentId) this.toggle(parentId, true);
    if (kind === "folder") this.renaming = n.id; else store.go({ kind: "notes", id: n.id });
    void this.send("POST", "/nodes", { id: n.id, collection_id: collectionId, parent_id: parentId, kind, title: n.title, position: n.position });
  }

  // ---- look of a collection (color and Tabler icon, owner only) ----
  styleId = $state<string | null>(null);
  setCollectionStyle(c: Coll, f: { color?: string; icon?: string | null }) {
    if (f.color !== undefined) c.color = f.color;
    if (f.icon !== undefined) c.icon = f.icon;
    void this.send("PATCH", `/collections/${c.id}`, f);
  }

  // ---- rename ----
  renameCollection(id: string, name: string) {
    const c = this.collections.find((x) => x.id === id);
    name = name.trim();
    this.renaming = null;
    if (!c || !name || name === c.name) return;
    c.name = name;
    void this.send("PATCH", `/collections/${id}`, { name });
  }
  renameNode(id: string, title: string) {
    this.renaming = null;
    this.setTitle(id, title.trim(), 0);
  }
  /** Titles are typed continuously: saved after a pause, and on the way out. */
  setTitle(id: string, title: string, delay = TITLE_DELAY) {
    const n = this.node(id);
    if (!n) return;
    n.title = title;
    clearTimeout(this.drafts.get(id)?.timer);
    const timer = setTimeout(() => {
      this.drafts.delete(id);
      void this.send("PATCH", `/nodes/${id}`, { title });
    }, delay);
    this.drafts.set(id, { title, timer });
  }

  // ---- delete and restore (D-042: no confirmation, Undo instead) ----
  private below(id: string) {
    const out = new Set([id]);
    for (let grew = true; grew;) { grew = false; for (const n of this.nodes) if (n.parent_id && out.has(n.parent_id) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  }
  removeCollection(c: Coll) {
    if (store.view.kind === "notes" && this.current?.collection_id === c.id) store.go({ kind: "notes", id: null });
    this.collections = this.collections.filter((x) => x.id !== c.id);
    this.nodes = this.nodes.filter((n) => n.collection_id !== c.id);
    void this.send("DELETE", `/collections/${c.id}`);
    store.flash(t("notesDeleted", c.name), { label: t("undo"), run: () => void this.restore("collections", c.id) });
  }
  removeNode(n: NNode) {
    const gone = this.below(n.id);
    if (store.view.kind === "notes" && store.view.id && gone.has(store.view.id)) store.go({ kind: "notes", id: null });
    this.nodes = this.nodes.filter((x) => !gone.has(x.id));
    void this.send("DELETE", `/nodes/${n.id}`);
    store.flash(t("notesDeleted", n.title || t("untitled")), { label: t("undo"), run: () => void this.restore("nodes", n.id) });
  }
  async restore(kind: "collections" | "nodes", id: string) {
    try { await api(`/notes/${kind}/${id}/restore`, { method: "POST" }); }
    catch (e) { if ((e as { status?: number }).status === 409) store.flash(t("errParentTrashed")); else this.fail(e, false); }
    await this.load();
    await this.loadTrash();
  }

  // ---- move ----
  /** Puts `id` at `index` among the children of `parentId` (a collection's top level when null). */
  move(id: string, collectionId: string, parentId: string | null, index: number) {
    const n = this.node(id);
    if (!n || descendsFrom(this.nodes, parentId, id)) return;
    const position = positionAt(this.kids(collectionId, parentId).filter((x) => x.id !== id), index);
    const carried = collectionId !== n.collection_id ? this.below(id) : new Set<string>();
    for (const x of this.nodes) if (carried.has(x.id)) x.collection_id = collectionId;
    n.parent_id = parentId; n.position = position;
    if (parentId) this.toggle(parentId, true);
    void this.send("PATCH", `/nodes/${id}`, { position, parent_id: parentId, ...(carried.size ? { collection_id: collectionId } : {}) });
  }
  /** Keyboard alternative to dragging: one step up or down among the siblings. */
  nudge(n: NNode, dir: -1 | 1) {
    const sib = this.kids(n.collection_id, n.parent_id);
    const at = sib.findIndex((x) => x.id === n.id), to = at + dir;
    if (to < 0 || to >= sib.length) return;
    this.move(n.id, n.collection_id, n.parent_id, to);
  }
}

export const notes = new Notes();
store.onNotes = () => { if (notes.loaded) void notes.load(); };
