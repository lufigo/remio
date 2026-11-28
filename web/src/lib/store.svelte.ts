import { generateKeyBetween } from "fractional-indexing";
import { api, ApiError, AuthError, refresh } from "./api";
import { dateStr } from "./dates";
import { Clock } from "./hlc";
import { i18n, t } from "./i18n.svelte";
import { mergeRec, type Entity, type Rec } from "./merge";
import { byPosition, inSmart, SMART, toList, toTask, type ListT, type Smart, type Task } from "./model";
import { uuid7 } from "./uuid";

export type Me = { id: string; display_name: string; role: "admin" | "user"; device_id: string; prefs: { locale: "cs" | "en" } };
export type View = { kind: "smart"; smart: Smart } | { kind: "list"; id: string };
type Change = { change_id: string; entity: Entity; id: string; list_id: string; fields: Rec["fields"]; deleted: string | null };
type Pull = { records: Rec[]; list_removed: { list_id: string; seq: number }[]; next_cursor: number; has_more: boolean; server_hlc: string };
const ENTITIES: Entity[] = ["list", "list_member", "tag", "task", "task_tag", "completion", "attachment"];
const emptyRecs = () => Object.fromEntries(ENTITIES.map((e) => [e, {}])) as Record<Entity, Record<string, Rec>>;

export function parseHash(h: string): View {
  const m = /^#\/(smart|list)\/([\w-]+)$/.exec(h);
  if (m?.[1] === "list") return { kind: "list", id: m[2]! };
  if (m?.[1] === "smart" && (SMART as string[]).includes(m[2]!)) return { kind: "smart", smart: m[2] as Smart };
  return { kind: "smart", smart: "today" };
}

class Store {
  started = $state(false);
  me = $state<Me | null>(null);
  syncState = $state<"idle" | "syncing" | "error">("idle");
  toast = $state<string | null>(null);
  view = $state<View>(parseHash(location.hash));
  selectedId = $state<string | null>(null);
  showDone = $state(false);
  today = $state(dateStr());
  recs = $state(emptyRecs());

  private clock = new Clock(crypto.randomUUID().slice(0, 8)); // unique per tab
  private cursor = 0;
  private syncing: Promise<void> | null = null;
  private again = false;
  private es: EventSource | null = null;
  private stopped = false;
  private timers: ReturnType<typeof setInterval>[] = [];

  lists = $derived.by(() => Object.values(this.recs.list).filter((r) => !r.deleted).map(toList).sort(byPosition));
  private liveLists = $derived(new Set(this.lists.map((l) => l.id)));
  tasks = $derived.by(() =>
    Object.values(this.recs.task).filter((r) => !r.deleted && this.liveLists.has(r.list_id)).map(toTask));
  selected = $derived(this.tasks.find((x) => x.id === this.selectedId) ?? null);
  currentList = $derived.by(() => {
    const v = this.view;
    return v.kind === "list" ? (this.lists.find((l) => l.id === v.id) ?? null) : null;
  });

  counts = $derived.by(() => {
    const c = { today: 0, scheduled: 0, all: 0, urgent: 0, done: 0 } as Record<Smart, number>;
    for (const x of this.tasks) for (const k of SMART) if (inSmart(x, k, this.today)) c[k]++;
    return c;
  });
  listCounts = $derived.by(() => {
    const c: Record<string, number> = {};
    for (const x of this.tasks) if (!x.completedAt) c[x.listId] = (c[x.listId] ?? 0) + 1;
    return c;
  });

  /** Rows for the current view. Lists show top-level tasks with their subtasks underneath, smart lists show matching tasks flat. */
  rows = $derived.by(() => {
    const v = this.view;
    if (v.kind === "smart") {
      return this.tasks.filter((x) => inSmart(x, v.smart, this.today)).sort(byPosition).map((task) => ({ task, depth: 0 }));
    }
    const mine = this.tasks.filter((x) => x.listId === v.id && (this.showDone || !x.completedAt));
    const kids = new Map<string, Task[]>();
    for (const x of mine) if (x.parentId) kids.set(x.parentId, [...(kids.get(x.parentId) ?? []), x]);
    return mine.filter((x) => !x.parentId).sort(byPosition)
      .flatMap((task) => [{ task, depth: 0 }, ...(kids.get(task.id) ?? []).sort(byPosition).map((k) => ({ task: k, depth: 1 }))]);
  });

  isOwner(listId: string) {
    return Object.values(this.recs.list_member).some((m) =>
      !m.deleted && m.list_id === listId && m.fields.user_id?.v === this.me?.id && m.fields.role?.v === "owner");
  }

  // ---- lifecycle ----
  async start() {
    this.stopped = false;
    addEventListener("hashchange", this.onHash);
    document.addEventListener("visibilitychange", this.onVisible);
    this.timers.push(setInterval(() => { this.today = dateStr(); }, 60_000));
    try {
      this.me = await api<Me>("/me");
      i18n.lang = this.me.prefs.locale;
      await this.sync();
      this.connect();
    } catch (e) {
      if (!(e instanceof AuthError)) this.flash(t("errOffline"));
    }
    this.started = true;
  }

  stop() {
    this.stopped = true;
    this.es?.close();
    removeEventListener("hashchange", this.onHash);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  async logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    this.stop();
    this.me = null;
    this.recs = emptyRecs();
    this.cursor = 0;
    this.selectedId = null;
  }

  private onHash = () => { this.view = parseHash(location.hash); this.selectedId = null; };
  private onVisible = () => { if (document.visibilityState === "visible" && this.me) void this.sync(); };

  go(v: View) {
    location.hash = v.kind === "smart" ? `#/smart/${v.smart}` : `#/list/${v.id}`;
  }

  flash(msg: string) {
    this.toast = msg;
    setTimeout(() => { if (this.toast === msg) this.toast = null; }, 5000);
  }

  // ---- sync ----
  sync(): Promise<void> {
    if (this.syncing) { this.again = true; return this.syncing; }
    this.syncing = (async () => {
      do { this.again = false; await this.pullAll(); } while (this.again);
    })().finally(() => { this.syncing = null; });
    return this.syncing;
  }

  private async pullAll(): Promise<void> {
    this.syncState = "syncing";
    try {
      for (;;) {
        const r = await api<Pull>(`/sync/pull?cursor=${this.cursor}&limit=500`);
        this.apply(r);
        this.cursor = r.next_cursor;
        if (!r.has_more) break;
      }
      this.syncState = "idle";
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) { // cursor_expired: full resync (D-037)
        this.recs = emptyRecs();
        this.cursor = 0;
        return this.pullAll();
      }
      this.syncState = "error";
      this.fail(e);
    }
  }

  private apply(r: Pull) {
    this.clock.observe(r.server_hlc);
    // records and removals interleave by seq: a re-added list must not be wiped by an older removal
    const items = [
      ...r.records.map((rec) => ({ seq: rec.seq, rec })),
      ...r.list_removed.map((x) => ({ seq: x.seq, removed: x.list_id })),
    ].sort((a, b) => a.seq - b.seq);
    for (const it of items) {
      if ("rec" in it) this.put(it.rec);
      else for (const e of ENTITIES) for (const [id, x] of Object.entries(this.recs[e])) if (x.list_id === it.removed) delete this.recs[e][id];
    }
  }

  private put(rec: Rec) {
    this.recs[rec.entity][rec.id] = mergeRec(this.recs[rec.entity][rec.id], rec);
  }

  private connect() {
    if (this.stopped) return;
    const es = (this.es = new EventSource("/api/v1/sync/events"));
    es.addEventListener("seq", () => void this.sync());
    es.onerror = async () => { // the server ends the stream when the access token expires; the browser does not retry on its own after an error status
      es.close();
      if (this.stopped) return;
      if (!(await refresh())) { this.me = null; return; }
      setTimeout(() => this.connect(), 2000);
    };
  }

  private fail(e: unknown) {
    if (e instanceof AuthError) { this.me = null; return; }
    this.flash(e instanceof ApiError ? this.errText(e.code) : t("errOffline"));
  }

  private errText(code?: string) {
    return code === "hlc_too_far_ahead" ? t("errClock") : code === "forbidden" ? t("errForbidden") : t("errGeneric");
  }

  // ---- writes: optimistic locally, pushed at once (D-016: no persistent queue on the web) ----
  private async commit(entity: Entity, id: string, listId: string, fields: Record<string, unknown>, deleted = false) {
    await this.send([this.change(entity, id, listId, fields, deleted)]);
  }

  private change(entity: Entity, id: string, listId: string, fields: Record<string, unknown>, deleted = false): Change {
    const hlc = this.clock.tick();
    const f: Rec["fields"] = {};
    for (const [k, v] of Object.entries(fields)) f[k] = { v, hlc };
    const ch: Change = { change_id: uuid7(), entity, id, list_id: listId, fields: f, deleted: deleted ? hlc : null };
    this.put({ entity, id, list_id: listId, seq: 0, fields: f, deleted: ch.deleted });
    return ch;
  }

  private async send(changes: Change[]) {
    try {
      const res = await api<{ results: { status: string; error?: { code: string } }[]; server_hlc: string }>(
        "/sync/push", { method: "POST", body: { device_id: this.me!.device_id, changes } });
      this.clock.observe(res.server_hlc);
      const bad = res.results.find((x) => x.status === "rejected");
      if (bad) {
        this.flash(this.errText(bad.error?.code));
        this.recs = emptyRecs(); this.cursor = 0; // roll back the optimistic change by reloading
      }
    } catch (e) {
      this.fail(e);
      this.recs = emptyRecs(); this.cursor = 0;
    }
    await this.sync(); // also fetches what the server added itself (owner membership, seq)
  }

  private after(listId: string, parentId: string | null) {
    const sib = this.tasks.filter((x) => x.listId === listId && x.parentId === parentId).sort(byPosition).at(-1)?.position ?? null;
    try { return generateKeyBetween(sib, null); } catch { return `${sib ?? "a"}V`; }
  }

  createList(name: string, color: string) {
    const last = this.lists.at(-1)?.position ?? null;
    let position: string;
    try { position = generateKeyBetween(last, null); } catch { position = `${last ?? "a"}V`; }
    const id = uuid7();
    void this.commit("list", id, id, { name, color, position }).then(() => this.go({ kind: "list", id }));
  }
  renameList(l: ListT, name: string) { if (name && name !== l.name) void this.commit("list", l.id, l.id, { name }); }
  deleteList(l: ListT) { this.go({ kind: "smart", smart: "today" }); void this.commit("list", l.id, l.id, {}, true); }

  addTask(listId: string, title: string, extra: Record<string, unknown> = {}) {
    void this.commit("task", uuid7(), listId, { title, position: this.after(listId, null), ...extra });
  }
  setFields(x: Task, fields: Record<string, unknown>) { void this.commit("task", x.id, x.listId, fields); }
  toggleDone(x: Task) {
    if (x.recurring) { this.flash(t("errRecurring")); return; } // repeat rules are not handled on the web yet
    this.setFields(x, x.completedAt ? { completed_at: null, completed_by: null }
      : { completed_at: new Date().toISOString(), completed_by: this.me!.id });
  }
  deleteTask(x: Task) {
    if (this.selectedId === x.id) this.selectedId = null;
    const kids = this.tasks.filter((k) => k.parentId === x.id);
    void this.send([x, ...kids].map((k) => this.change("task", k.id, k.listId, {}, true)));
  }
}

export const store = new Store();
