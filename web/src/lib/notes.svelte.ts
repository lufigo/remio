import { api, ApiError, AuthError, raw } from "./api";
import { t, t as t_ } from "./i18n.svelte";
import { COLORS } from "./model";
import { bySibling, descendsFrom, positionAt, type Coll, type NNode, type NoteComment, type LinkRow, type Person, type ShareTarget, type SharedNote } from "./notes-tree";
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
  /** Counts loads of the tree; panels of the open note reload their own data when it changes. */
  rev = $state(0);
  /** Notes that mention the user (D-062); a new one raises a message. */
  mentions = $state<{ id: string; title: string; updated_at: string }[]>([]);
  open = $state<Record<string, true>>(readOpen());
  renaming = $state<string | null>(null);
  dragId = $state<string | null>(null);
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
  /** Admin switch: may notes show other sites in a frame. */
  embeds = $state(true);
  async load() {
    try {
      const r = await api<{ collections: Coll[]; nodes: NNode[]; shared?: SharedNote[]; embeds?: boolean }>("/notes/tree");
      this.embeds = r.embeds !== false;
      this.collections = r.collections;
      this.shared = r.shared ?? [];
      this.nodes = r.nodes.map((n) => (this.drafts.has(n.id) ? { ...n, title: this.drafts.get(n.id)!.title } : n)); // what is being typed wins
      this.loaded = true;
      this.rev++;
      void this.loadMentions();
      await this.loadTrash();
    } catch (e) { this.fail(e, false); }
  }
  async loadMentions() {
    try {
      const was = new Set(this.mentions.map((m) => m.id)), first = !this.mentionsLoaded;
      const r = await api<typeof this.mentions>("/notes/mentions");
      this.mentions = r;
      this.mentionsLoaded = true;
      const fresh = r.find((m) => !was.has(m.id));
      if (!first && fresh) store.flash(t("mentionedIn", fresh.title || t("untitled")));
    } catch { /* the list is a convenience, the next load tries again */ }
  }
  private mentionsLoaded = false;
  async loadTrash() {
    try { this.trash = await api("/notes/trash"); } catch (e) { this.fail(e, false); }
  }
  get trashCount() { return this.trash.collections.length + this.trash.nodes.length; }
  ensure() { if (!this.loaded) void this.load(); }
  reset() { this.shareTarget = null; this.historyId = null; this.commentsId = null; this.comments = []; this.editor = null; this.collections = []; this.nodes = []; this.shared = []; this.mentions = []; this.mentionsLoaded = false; this.trash = { collections: [], nodes: [] }; this.loaded = false; }

  /**
   * A failed write: say so and fall back to the server's state. Tree changes show before the server answers (Doherty
   * threshold); `undo` takes a refused or undelivered one back first, so without a connection the old state returns.
   */
  private fail(e: unknown, reload = true) {
    if (e instanceof AuthError) { store.me = null; return; }
    store.flash(t("errGeneric"));
    if (reload) void this.load();
  }
  private send(method: string, path: string, body?: object, undo?: () => void) {
    return api(`/notes${path}`, { method, body }).catch((e) => { undo?.(); this.fail(e); });
  }
  /** Undo of a field change: puts the old values back on the entry with that id (a reload may have replaced the object). */
  private restoreFields<K extends keyof NNode>(id: string, keys: K[]) {
    const n = this.node(id); if (!n) return undefined;
    const old = Object.fromEntries(keys.map((k) => [k, n[k]])) as Pick<NNode, K>;
    return () => { const x = this.node(id); if (x) Object.assign(x, old); };
  }
  private restoreColl(id: string) {
    const c = this.collections.find((x) => x.id === id); if (!c) return undefined;
    const old = { name: c.name, color: c.color, icon: c.icon };
    return () => { const x = this.collections.find((y) => y.id === id); if (x) Object.assign(x, old); };
  }
  /** Undo of a removal: the entries come back unless they are already there. */
  private putBack(nodes: NNode[], coll?: Coll) {
    const ns = nodes.map((n) => ({ ...n })), c = coll && { ...coll };
    return () => {
      if (c && !this.collections.some((x) => x.id === c.id)) this.collections.push(c);
      const have = new Set(this.nodes.map((n) => n.id));
      this.nodes.push(...ns.filter((n) => !have.has(n.id)));
    };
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
  /** The note whose version history is open (the right-hand pane, in place of sharing). */
  historyId = $state<string | null>(null);
  /** Comments (D-062): the open note's, the pane that shows them, the thread highlighted by a click on the text, and the editor the pane reads the selection from. */
  comments = $state<NoteComment[]>([]);
  commentsId = $state<string | null>(null);
  activeThread = $state<string | null>(null);
  editor = $state.raw<import("@tiptap/core").Editor | null>(null);
  async loadComments(noteId: string) {
    try {
      const r = await api<NoteComment[]>(`/notes/nodes/${noteId}/comments`);
      if (store.view.kind === "notes" && store.view.id === noteId) this.comments = r;
    } catch { if (store.view.kind === "notes" && store.view.id === noteId) this.comments = []; }
  }
  openHistory(id: string) { this.shareTarget = null; this.commentsId = null; this.historyId = id; }
  openComments(id: string) { this.shareTarget = null; this.historyId = null; this.commentsId = id; }
  openShare(t: ShareTarget) { this.historyId = null; this.commentsId = null; this.shareTarget = t; this.people = []; this.links = []; this.freshLink = null; void this.loadPeople(); void this.loadLinks(); }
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
  /** Notes made in this session: their first open fills in the defaults of the properties. */
  fresh = new Set<string>();
  createNode(collectionId: string, parentId: string | null, kind: NNode["kind"], title = "") {
    const sib = this.kids(collectionId, parentId);
    const n: NNode = { id: uuid7(), collection_id: collectionId, parent_id: parentId, kind, title: title.slice(0, 500) || (kind === "folder" ? t("newFolder") : ""), icon: null, position: positionAt(sib, sib.length) };
    this.nodes.push(n);
    this.toggle(collectionId, true);
    if (parentId) this.toggle(parentId, true);
    if (kind === "folder") this.renaming = n.id; else { this.fresh.add(n.id); store.go({ kind: "notes", id: n.id }); }
    void this.send("POST", "/nodes", { id: n.id, collection_id: collectionId, parent_id: parentId, kind, title: n.title, position: n.position });
  }

  /** A copy next to the original (a folder with everything in it); opens the copy when it is a note. */
  async duplicate(n: NNode) {
    const at = this.kids(n.collection_id, n.parent_id).findIndex((x) => x.id === n.id);
    const sib = this.kids(n.collection_id, n.parent_id), id = uuid7();
    const position = positionAt(sib.filter((x) => x.id !== id), at + 1);
    try {
      await api(`/notes/nodes/${n.id}/duplicate`, { method: "POST", body: { id, position, title: t("copyOf", n.title || t("untitled")) } });
      await this.load();
      if (n.parent_id) this.toggle(n.parent_id, true);
      if (n.kind === "note") store.go({ kind: "notes", id });
    } catch (e) { this.fail(e, false); }
  }
  /** The "move to…" dialog works on this node. */
  moving = $state<string | null>(null);

  /** Marks a note as a template (a note that "new from template" copies), or takes the mark away. */
  setTemplate(n: NNode, on: boolean) {
    const undo = this.restoreFields(n.id, ["template"]);
    n.template = on;
    void this.send("PATCH", `/nodes/${n.id}`, { template: on }, undo);
  }
  /** Markdown of a note, folder or collection (a ZIP when there is more than one file); saved through a temporary link. */
  async exportMd(kind: "collection" | "node", id: string) {
    try {
      const r = await raw(`/notes/${kind === "collection" ? "collections" : "nodes"}/${id}/markdown`, {});
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "export");
      const a = document.createElement("a"), url = URL.createObjectURL(await r.blob());
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { this.fail(e, false); }
  }

  /** Asks for .md files or a ZIP (an Obsidian vault works) and imports it into a collection or under a folder. */
  importMd(collectionId: string, parentId: string | null) {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".md,.markdown,.zip"; input.multiple = true;
    input.onchange = async () => {
      let made = 0;
      try {
        for (const f of Array.from(input.files ?? [])) {
          const r = await raw(`/notes/collections/${collectionId}/import?name=${encodeURIComponent(f.name)}${parentId ? `&parent_id=${parentId}` : ""}`, { method: "POST", body: f, headers: { "content-type": "application/octet-stream" } });
          made += ((await r.json()) as { notes: number }).notes;
        }
        store.flash(t("importDone", String(made)));
      } catch (e) {
        const code = e instanceof ApiError ? e.status : 0;
        store.flash(code === 413 ? t("errTooLarge") : code === 422 ? t("importBad") : t("errGeneric"));
      }
      await this.load();
      this.toggle(collectionId, true);
    };
    input.click();
  }

  /** A new note with the content, values and files of a template; the server fills the placeholders. Opens it. */
  async fromTemplate(templateId: string, parentId: string | null) {
    const tpl = this.node(templateId);
    if (!tpl) return;
    const sib = this.kids(tpl.collection_id, parentId), id = uuid7(), position = positionAt(sib, sib.length);
    try {
      await api(`/notes/nodes/${templateId}/instantiate`, { method: "POST", body: { id, parent_id: parentId, position } });
      await this.load();
      this.toggle(tpl.collection_id, true);
      if (parentId) this.toggle(parentId, true);
      store.go({ kind: "notes", id });
    } catch (e) { this.fail(e, false); }
  }

  // ---- look of a collection (color and Tabler icon, owner only) ----
  styleId = $state<string | null>(null);
  setCollectionStyle(c: Coll, f: { color?: string; icon?: string | null }) {
    const undo = this.restoreColl(c.id);
    if (f.color !== undefined) c.color = f.color;
    if (f.icon !== undefined) c.icon = f.icon;
    void this.send("PATCH", `/collections/${c.id}`, f, undo);
  }

  setNodeStyle(n: NNode, f: { color?: string; icon?: string | null }) {
    const undo = this.restoreFields(n.id, ["color", "icon"]);
    if (f.color !== undefined) n.color = f.color;
    if (f.icon !== undefined) n.icon = f.icon;
    void this.send("PATCH", `/nodes/${n.id}`, f, undo);
  }

  // ---- rename ----
  renameCollection(id: string, name: string) {
    const c = this.collections.find((x) => x.id === id);
    name = name.trim();
    this.renaming = null;
    if (!c || !name || name === c.name) return;
    const undo = this.restoreColl(id);
    c.name = name;
    void this.send("PATCH", `/collections/${id}`, { name }, undo);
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
    const undo = this.putBack(this.nodes.filter((n) => n.collection_id === c.id), c);
    this.collections = this.collections.filter((x) => x.id !== c.id);
    this.nodes = this.nodes.filter((n) => n.collection_id !== c.id);
    void this.send("DELETE", `/collections/${c.id}`, undefined, undo);
    store.flash(t("notesDeleted", c.name), { label: t("undo"), run: () => void this.restore("collections", c.id) });
  }
  removeNode(n: NNode) {
    const gone = this.below(n.id);
    if (store.view.kind === "notes" && store.view.id && gone.has(store.view.id)) store.go({ kind: "notes", id: null });
    const undo = this.putBack(this.nodes.filter((x) => gone.has(x.id)));
    this.nodes = this.nodes.filter((x) => !gone.has(x.id));
    void this.send("DELETE", `/nodes/${n.id}`, undefined, undo);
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
    const back = [this.restoreFields(id, ["parent_id", "position", "collection_id"]), ...[...carried].map((x) => this.restoreFields(x, ["collection_id"]))];
    const undo = () => back.forEach((f) => f?.());
    for (const x of this.nodes) if (carried.has(x.id)) x.collection_id = collectionId;
    n.parent_id = parentId; n.position = position;
    if (parentId) this.toggle(parentId, true);
    void this.send("PATCH", `/nodes/${id}`, { position, parent_id: parentId, ...(carried.size ? { collection_id: collectionId } : {}) }, undo);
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
