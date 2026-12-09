import { t } from "./i18n.svelte";
import { api, ApiError } from "./api";
import { childrenOf, isInside, type NCollection, type NNode } from "./notes-tree";
import { store } from "./store.svelte";

export type TrashRow = { kind: "collection" | "folder" | "note"; id: string; name: string; where_: string | null; deleted_at: string };
export type Hit = { id: string; name: string; collection_id: string; parent_id: string | null; collection_name: string; snippet: string };
const OPEN_KEY = "remio:notes:open";

/** State of the notes module: the tree from the REST API (not /sync, see docs/NOTES.md), refreshed on the server's change hint. */
class NotesStore {
  collections = $state<NCollection[]>([]);
  nodes = $state<NNode[]>([]);
  trash = $state<TrashRow[]>([]);
  loaded = $state(false);
  open = $state<Set<string>>(new Set());
  renaming = $state<string | null>(null);

  constructor() {
    try { this.open = new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")); } catch { /* private mode or bad data: start collapsed */ }
  }

  async load() {
    try {
      const r = await api<{ collections: NCollection[]; nodes: NNode[] }>("/notes/tree");
      this.collections = r.collections; this.nodes = r.nodes; this.loaded = true;
      await this.loadTrash();
    } catch (e) { store.flash(t("errOffline")); }
  }
  async loadTrash() { this.trash = await api<TrashRow[]>("/notes/trash").catch(() => this.trash); }

  get current() { const v = store.view; return v.kind === "notes" && v.page === "note" ? (this.nodes.find((n) => n.id === v.id) ?? null) : null; }
  children = (collectionId: string, parentId: string | null) => childrenOf(this.nodes, collectionId, parentId);
  isOpen = (id: string) => this.open.has(id);
  toggle(id: string, on?: boolean) {
    const next = new Set(this.open);
    if (on ?? !next.has(id)) next.add(id); else next.delete(id);
    this.open = next;
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...next])); } catch { /* not persisted */ }
  }
  go(id: string | null) { store.go({ kind: "notes", page: "note", id }); }

  private fail(e: unknown) { store.flash(e instanceof ApiError && e.status === 404 ? t("n_gone") : t("errGeneric")); void this.load(); }

  async createCollection(name: string) {
    try { const r = await api<{ id: string }>("/notes/collections", { method: "POST", body: { name } }); await this.load(); this.toggle(r.id, true); return r.id; } catch (e) { this.fail(e); }
  }
  async createNode(collectionId: string, parentId: string | null, kind: "folder" | "note") {
    try {
      const r = await api<{ id: string }>("/notes/nodes", { method: "POST", body: { collection_id: collectionId, parent_id: parentId, kind, name: t(kind === "note" ? "n_newNote" : "n_newFolder") } });
      await this.load();
      if (parentId) this.toggle(parentId, true);
      this.toggle(collectionId, true);
      if (kind === "note") this.go(r.id); else this.renaming = r.id;
    } catch (e) { this.fail(e); }
  }
  async renameNode(id: string, name: string) {
    this.renaming = null;
    name = name.trim();
    const n = this.nodes.find((x) => x.id === id);
    if (!n || !name || name === n.name) return;
    n.name = name; // optimistic
    try { await api(`/notes/nodes/${id}`, { method: "PATCH", body: { name } }); } catch (e) { this.fail(e); }
  }
  async renameCollection(id: string, name: string) {
    this.renaming = null;
    name = name.trim();
    const c = this.collections.find((x) => x.id === id);
    if (!c || !name || name === c.name) return;
    c.name = name;
    try { await api(`/notes/collections/${id}`, { method: "PATCH", body: { name } }); } catch (e) { this.fail(e); }
  }
  /** Drop target: a folder (collection root when parentId is null). Never into itself or below. */
  async move(id: string, collectionId: string, parentId: string | null) {
    const n = this.nodes.find((x) => x.id === id);
    if (!n || (n.collection_id === collectionId && n.parent_id === parentId)) return;
    if (parentId && isInside(this.nodes, id, parentId)) return;
    try {
      await api(`/notes/nodes/${id}`, { method: "PATCH", body: { collection_id: collectionId, parent_id: parentId } });
      await this.load();
      this.toggle(parentId ?? collectionId, true);
    } catch (e) { this.fail(e); }
  }
  /** Deleting goes to the trash with an Undo, no confirmation (D-042). */
  async deleteNode(n: NNode) {
    const v = store.view;
    if (v.kind === "notes" && v.id && this.nodes.some((x) => x.id === v.id) && (v.id === n.id || isInside(this.nodes, n.id, v.id))) this.go(null);
    try {
      await api(`/notes/nodes/${n.id}`, { method: "DELETE" });
      await this.load();
      store.flash(t(n.kind === "note" ? "n_noteDeleted" : "n_folderDeleted", n.name), { label: t("undo"), run: () => void this.restore("node", n.id) });
    } catch (e) { this.fail(e); }
  }
  async deleteCollection(c: NCollection) {
    this.go(null);
    try {
      await api(`/notes/collections/${c.id}`, { method: "DELETE" });
      await this.load();
      store.flash(t("n_collectionDeleted", c.name), { label: t("undo"), run: () => void this.restore("collection", c.id) });
    } catch (e) { this.fail(e); }
  }
  async restore(kind: "collection" | "node", id: string) {
    try { await api(`/notes/trash/${kind}/${id}/restore`, { method: "POST" }); await this.load(); }
    catch (e) { store.flash(e instanceof ApiError && e.code === "collection_deleted" ? t("n_restoreCollectionFirst") : t("errGeneric")); }
  }
  search = (q: string) => api<Hit[]>(`/notes/search?q=${encodeURIComponent(q)}`);
}
export const notes = new NotesStore();
