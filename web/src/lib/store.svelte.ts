import type { Page } from "./admin";
import { generateKeyBetween } from "fractional-indexing";
import { api, ApiError, AuthError, raw, refresh } from "./api";
import { dateStr } from "./dates";
import { Clock, parse as parseHlc } from "./hlc";
import { i18n, t } from "./i18n.svelte";
import { advance } from "./recurrence";
import { isDeleted, mergeRec, type Entity, type Rec } from "./merge";
import { DEFAULT_ALARMS, eventFromTask, shiftWall, taskFromEvent, taskItems, toCalendar, wallDiff, type CalendarT, type Invite, type InvitedAt, type Occ, type Response } from "./calendar";
import { loadCalCore } from "./calcore";
import { deleteOccurrence, editOccurrence, type CalChange, type Patch, type Scope } from "./series";
import { byPosition, inSmart, MAX_UPLOAD, SMART, toAttachment, toList, toTag, toTask, type AttachmentT, type ListT, type Member, type Smart, type TagT, type Task } from "./model";
import { uuid7 } from "./uuid";

export type Prefs = { locale: "cs" | "en"; all_day_time: string; notify_assigned: boolean; calendar_view?: CalMode; default_calendar_id?: string | null };
export type Me = {
  id: string; display_name: string; role: "admin" | "user"; device_id: string; prefs: Prefs; email: string | null; has_password: boolean; oidc: boolean;
};
export type AuthMode = "login" | "register" | "forgot" | "invite" | "reset" | "verify";
export type MenuItem = { label: string; icon: string; run: () => void; danger?: boolean; disabled?: boolean; kbd?: string } | "sep"
  /** Entries used rarely: they wait behind one "More" entry, so the menu has a few choices to read (Hick). */
  | { more: MenuItem[] };
export type Theme = "auto" | "light" | "dark";
export type CalMode = "day" | "week" | "month" | "year" | "agenda";
export const CAL_MODES: CalMode[] = ["agenda", "day", "week", "month", "year"];
export type BookingPage = "home" | "free" | "type" | "request";
export type View = { kind: "calendar"; mode: CalMode; date: string } | { kind: "bookings"; page: BookingPage; id: string | null } | { kind: "smart"; smart: Smart } | { kind: "list"; id: string } | { kind: "tag"; key: string } | { kind: "trash" } | { kind: "notes"; id: string | null } | { kind: "notes-trash" } | { kind: "notes-mentions" } | { kind: "admin"; page: Page } | { kind: "auth"; mode: AuthMode; token: string | null; error: string | null };
export type TrashItem = { kind: "task" | "list"; id: string; title: string; where: string; deletedAt: number; daysLeft: number; subtasks: number };
const TRASH_DAYS = 30; // D-015
type Change = { change_id: string; entity: Entity; id: string; list_id?: string; calendar_id?: string; fields: Rec["fields"]; deleted: string | null; restored?: string | null };
type Pull = {
  records: (Rec & { calendar_id?: string })[]; list_removed: { list_id: string; seq: number }[]; calendar_removed?: { calendar_id: string; seq: number }[];
  next_cursor: number; has_more: boolean; server_hlc: string;
};
const ENTITIES: Entity[] = ["list", "list_member", "tag", "task", "task_tag", "completion", "attachment", "calendar", "calendar_member", "event", "event_alarm", "event_attendee", "event_guest", "link"];
/** Entities whose container is a calendar: sent as calendar_id, kept locally as list_id like the rest (D-098). */
const CAL_ENTITIES = new Set<Entity>(["calendar", "calendar_member", "event", "event_alarm", "event_attendee", "event_guest"]);
export type CalRole = "write" | "read" | "busy";
export type CalMember = { user_id: string; display_name: string; role: CalRole | "owner" };
export type Attendees = { organizer: { user_id: string; display_name: string } | null; can_edit: boolean; attendees: { user_id: string; display_name: string; response: Response }[] };
/** A guest outside remio, invited by e-mail (D-107); the answer comes from their page. */
export type Guest = { id: string; email: string; name: string | null; response: Response };
export type Invitations = { enabled: boolean; guests_max: number; daily_max: number; used_today: number };
export type Subscription = { url: string | null; refresh_min: number; refresh_min_min: number; fetched_at: string | null; next_fetch_at: string | null; error: string | null };
export type CalDavRemote = { url: string; name: string; color: string | null; read_only: boolean; connected: boolean };
export type CalDavAccount = { id: string; url: string; host: string; username: string; error: string | null; calendars: { calendar_id: string; name: string; url: string; error: string | null; synced_at: string | null }[] };
export type CalDavState = { host: string; account_id: string | null; pending: number; error: string | null; synced_at: string | null; next_sync_at: string; refresh_min: number };
export type IcsFeed = { available: boolean; enabled: boolean; detail: "full" | "busy" | null; include_tasks: boolean; created_at: string | null; fetched_at: string | null };
export type ImportPreview = {
  calendar: { name: string | null; color: string | null }; counts: { new: number; changed: number; same: number };
  items: { uid: string; recurrence_id: string | null; title: string; start: string; start_tz: string | null; rrule: string | null; status: "new" | "changed" | "same"; changed?: string[] }[];
  truncated: boolean; warnings: { code: string; message: string; uid?: string }[];
};
const readJson = <T,>(key: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback; } catch { return fallback; } };
const emptyRecs = () => Object.fromEntries(ENTITIES.map((e) => [e, {}])) as Record<Entity, Record<string, Rec>>;

export function parseHash(h: string, calView: CalMode = "week"): View {
  // one-time links from emails and the administration, the token rides in the fragment (D-075)
  const lk = /^#\/(invite|reset|verify)\/([\w-]{20,100})$/.exec(h);
  if (lk) return { kind: "auth", mode: lk[1] as AuthMode, token: lk[2]!, error: null };
  const au = /^#\/(login|register|forgot)(?:\?error=(\w{1,40}))?$/.exec(h);
  if (au) return { kind: "auth", mode: au[1] as AuthMode, token: null, error: au[2] ?? null };
  if (h === "#/trash") return { kind: "trash" };
  // free time and booking pages (D-108) live in the calendar module
  const bk = /^#\/calendar\/bookings(?:\/(free|type|request)(?:\/([\w-]{1,40}))?)?$/.exec(h);
  if (bk) return { kind: "bookings", page: (bk[1] ?? "home") as BookingPage, id: bk[2] ?? null };
  const cal = /^#\/calendar(?:\/(day|week|month|year|agenda))?(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(h);
  if (cal) return { kind: "calendar", mode: (cal[1] as CalMode | undefined) ?? calView, date: cal[2] && !Number.isNaN(Date.parse(cal[2])) ? cal[2] : dateStr() };
  if (h === "#/notes/trash") return { kind: "notes-trash" };
  if (h === "#/notes/mentions") return { kind: "notes-mentions" };
  const nt = /^#\/notes(?:\/([\w-]+))?$/.exec(h);
  if (nt) return { kind: "notes", id: nt[1] ?? null };
  const ad = /^#\/admin(?:\/(overview|users|auth|calendar|devices|links|backup))?$/.exec(h);
  if (ad) return { kind: "admin", page: (ad[1] ?? "overview") as Page };
  const tg = /^#\/tag\/(.+)$/.exec(h);
  if (tg) { try { return { kind: "tag", key: decodeURIComponent(tg[1]!) }; } catch { /* fall through to the default view */ } }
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
  /** ⌘K palette: tasks and notes in one search. */
  globalSearch = $state(false);
  showDone = $state(false);
  today = $state(dateStr());
  recs = $state(emptyRecs());
  query = $state("");
  settingsOpen = $state(false);
  navOpen = $state(false);
  dragId = $state<string | null>(null);
  shareListId = $state<string | null>(null);
  styleListId = $state<string | null>(null);
  members = $state<Record<string, { sig: string; list: Member[] }>>({});
  theme = $state<Theme>((["light", "dark"] as string[]).includes(localStorage.getItem("remio.theme") ?? "") ? (localStorage.getItem("remio.theme") as Theme) : "auto");

  private clock = new Clock(crypto.randomUUID().slice(0, 8)); // unique per tab
  private cursor = 0;
  private syncing: Promise<void> | null = null;
  private again = false;
  private es: EventSource | null = null;
  private stopped = false;
  private timers: ReturnType<typeof setInterval>[] = [];

  lists = $derived.by(() => Object.values(this.recs.list).filter((r) => !isDeleted(r)).map(toList).sort(byPosition));
  private liveLists = $derived(new Set(this.lists.map((l) => l.id)));
  tasks = $derived.by(() =>
    Object.values(this.recs.task).filter((r) => !isDeleted(r) && this.liveLists.has(r.list_id)).map(toTask));
  tags = $derived.by(() => Object.values(this.recs.tag).filter((r) => !isDeleted(r) && this.liveLists.has(r.list_id)).map(toTag));
  /** Live tags of each task, sorted by name; a task_tag whose tag or task is gone is ignored. */
  tagsOf = $derived.by(() => {
    const byId = new Map(this.tags.map((g) => [g.id, g]));
    const m = new Map<string, TagT[]>();
    for (const r of Object.values(this.recs.task_tag)) {
      const g = isDeleted(r) ? undefined : byId.get(String(r.fields.tag_id?.v));
      if (g) { const k = String(r.fields.task_id?.v); m.set(k, [...(m.get(k) ?? []), g]); }
    }
    for (const a of m.values()) a.sort((x, y) => x.key.localeCompare(y.key));
    return m;
  });
  /** Tags with the same name in different lists count as one in the sidebar. */
  tagGroups = $derived.by(() => {
    const m = new Map<string, { key: string; name: string; color: string | null; count: number }>();
    for (const g of this.tags) if (!m.has(g.key) || (!m.get(g.key)!.color && g.color)) m.set(g.key, { key: g.key, name: g.name, color: g.color, count: 0 });
    for (const x of this.tasks) if (!x.completedAt) for (const g of this.tagsOf.get(x.id) ?? []) m.get(g.key)!.count++;
    return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
  });
  attachments = $derived.by(() => Object.values(this.recs.attachment).filter((r) => !isDeleted(r) && this.liveLists.has(r.list_id)).map(toAttachment));
  /** Live member user ids per list, straight from synced list_member records. */
  memberIds = $derived.by(() => {
    const m: Record<string, string[]> = {};
    for (const r of Object.values(this.recs.list_member)) if (!isDeleted(r)) (m[r.list_id] ??= []).push(String(r.fields.user_id?.v));
    for (const a of Object.values(m)) a.sort();
    return m;
  });
  sharedLists = $derived(new Set(Object.entries(this.memberIds).filter(([, ids]) => ids.length > 1).map(([id]) => id)));
  /** Deleted tasks and lists younger than 30 days (D-015, D-042). Subtasks deleted together with their parent show under it. */
  trash = $derived.by(() => {
    const out: TrashItem[] = [];
    const add = (kind: TrashItem["kind"], r: Rec, title: string, where: string, subtasks: number) => {
      const at = parseHlc(r.deleted ?? "")?.wall ?? 0, age = Math.floor((Date.now() - at) / 86_400_000);
      if (age < TRASH_DAYS) out.push({ kind, id: r.id, title, where, deletedAt: at, daysLeft: TRASH_DAYS - age, subtasks });
    };
    for (const r of Object.values(this.recs.list)) if (isDeleted(r)) {
      add("list", r, String(r.fields.name?.v ?? ""), "", Object.values(this.recs.task).filter((x) => !isDeleted(x) && x.list_id === r.id).length);
    }
    for (const r of Object.values(this.recs.task)) {
      if (!isDeleted(r) || !this.liveLists.has(r.list_id)) continue;
      const p = this.recs.task[String(r.fields.parent_id?.v)];
      if (p && isDeleted(p)) continue; // listed under its parent
      add("task", r, String(r.fields.title?.v ?? ""), this.lists.find((l) => l.id === r.list_id)?.name ?? "", this.deletedKids(r).length);
    }
    return out.sort((a, b) => b.deletedAt - a.deletedAt);
  });
  private deletedKids(parent: Rec) {
    const t0 = parseHlc(parent.deleted ?? "")?.wall ?? 0;
    return Object.values(this.recs.task).filter((k) => isDeleted(k) && k.fields.parent_id?.v === parent.id && Math.abs((parseHlc(k.deleted ?? "")?.wall ?? 0) - t0) <= 5000);
  }
  kidCounts = $derived.by(() => {
    const m = new Map<string, { done: number; total: number }>();
    for (const x of this.tasks) if (x.parentId) { const c = m.get(x.parentId) ?? { done: 0, total: 0 }; c.total++; if (x.completedAt) c.done++; m.set(x.parentId, c); }
    return m;
  });
  searchScope = $state<"all" | "open" | "done">("all");
  searching = $derived(this.query.trim() !== "");
  /** Everything except a plain list shows tasks from several lists, so rows name their list. */
  flat = $derived(this.searching || this.view.kind !== "list");
  selected = $derived(this.tasks.find((x) => x.id === this.selectedId) ?? null);
  currentList = $derived.by(() => {
    const v = this.view;
    return v.kind === "list" ? (this.lists.find((l) => l.id === v.id) ?? null) : null;
  });
  attachmentsOf(id: string): AttachmentT[] { return this.attachments.filter((a) => a.taskId === id); }
  membersOf(listId: string): Member[] { return this.members[listId]?.list ?? []; }
  nameOf(listId: string, userId: string | null) {
    return userId === this.me?.id ? this.me.display_name : (this.membersOf(listId).find((m) => m.user_id === userId)?.display_name ?? "");
  }
  subtasks(id: string) { return this.tasks.filter((x) => x.parentId === id).sort(byPosition); }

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
    if (v.kind === "trash" || v.kind === "admin" || v.kind === "notes" || v.kind === "notes-trash" || v.kind === "notes-mentions") return [];
    const q = this.query.trim().toLowerCase();
    if (q) {
      const hit = (x: Task) => x.title.toLowerCase().includes(q) || x.notes.toLowerCase().includes(q)
        || (this.tagsOf.get(x.id) ?? []).some((g) => g.key.includes(q));
      return this.tasks.filter((x) => hit(x) && (this.searchScope === "all" || (this.searchScope === "done") === !!x.completedAt)).sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt) || byPosition(a, b)).map((task) => ({ task, depth: 0 }));
    }
    if (v.kind === "tag") {
      return this.tasks.filter((x) => !x.completedAt && (this.tagsOf.get(x.id) ?? []).some((g) => g.key === v.key))
        .sort(byPosition).map((task) => ({ task, depth: 0 }));
    }
    if (v.kind === "smart") {
      const list = this.tasks.filter((x) => inSmart(x, v.smart, this.today));
      if (v.smart === "done") list.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")); else list.sort(byPosition);
      return list.map((task) => ({ task, depth: 0 }));
    }
    if (v.kind !== "list") return [];
    const mine = this.tasks.filter((x) => x.listId === v.id && (this.showDone || !x.completedAt));
    const kids = new Map<string, Task[]>();
    for (const x of mine) if (x.parentId) kids.set(x.parentId, [...(kids.get(x.parentId) ?? []), x]);
    return mine.filter((x) => !x.parentId).sort(byPosition)
      .flatMap((task) => [{ task, depth: 0 }, ...(kids.get(task.id) ?? []).sort(byPosition).map((k) => ({ task: k, depth: 1 }))]);
  });

  isOwner(listId: string) {
    return Object.values(this.recs.list_member).some((m) =>
      !isDeleted(m) && m.list_id === listId && m.fields.user_id?.v === this.me?.id && m.fields.role?.v === "owner");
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
      this.view = parseHash(location.hash, this.me.prefs.calendar_view);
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

  /** After a sign-in in this tab: the cookies are set, load the account from scratch. */
  async signedIn() {
    this.stop();
    this.clear();
    history.replaceState(null, "", "#/smart/today");
    this.view = parseHash(location.hash);
    await this.start();
  }

  async logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    this.stop();
    this.clear();
  }
  /** Set after `DELETE /me` (D-069): the sign-in screen says the account is gone until the user goes on. */
  accountDeleted = $state(false);
  /** Deletes the account; the server has already ended every session, this one included. Throws ApiError. */
  async deleteAccount(password: string | null) {
    await api("/me", { method: "DELETE", body: password !== null ? { password } : {} });
    this.stop();
    this.clear();
    this.settingsOpen = false;
    this.accountDeleted = true;
  }
  private clear() {
    this.me = null;
    this.recs = emptyRecs();
    this.members = {};
    this.cursor = 0;
    this.selectedId = null;
    this.shareListId = null;
  }

  get inCalendar() { return this.view.kind === "calendar" || this.view.kind === "bookings"; }
  get inNotes() { return this.view.kind === "notes" || this.view.kind === "notes-trash" || this.view.kind === "notes-mentions"; }
  /** Set by the notes store: the server says the notes tree changed (SSE `notes`). */
  onNotes: (() => void) | null = null;
  private lastHash = { tasks: "#/smart/today", notes: "#/notes", calendar: "#/calendar" };
  /** Switches between the modules of the suite, back to where the user was in the other one. */
  switchModule(to: "tasks" | "notes" | "calendar") { location.hash = this.lastHash[to]; }
  get module(): "tasks" | "notes" | "calendar" { return this.inCalendar ? "calendar" : this.inNotes ? "notes" : "tasks"; }

  /** The last calendar view, for the way back from the booking pages. */
  private lastCal = "#/calendar";
  backToCalendar() { location.hash = this.lastCal; }

  private onHash = () => {
    this.view = parseHash(location.hash, this.me?.prefs.calendar_view);
    if (this.view.kind === "calendar") this.lastCal = location.hash;
    if (this.view.kind !== "admin" && this.view.kind !== "auth" && location.hash) this.lastHash[this.module] = location.hash;
    if (!this.inCalendar) { this.calSel = null; this.calDraft = null; this.calShareId = null; this.calImport = null; this.calAdd = null; }
    this.selectedId = this.selectNext;
    this.selectNext = null;
    this.query = "";
  };
  private onVisible = () => { if (document.visibilityState === "visible" && this.me) void this.sync(); };

  /** A task to select once the new view is on screen (the hash change clears the selection). */
  private selectNext: string | null = null;
  go(v: View, select: string | null = null) {
    this.query = "";
    this.navOpen = false;
    const before = location.hash;
    this.selectNext = select;
    location.hash = v.kind === "calendar" ? `#/calendar/${v.mode}/${v.date}` : v.kind === "bookings" ? `#/calendar/bookings${v.page === "home" ? "" : `/${v.page}${v.id ? `/${v.id}` : ""}`}` : v.kind === "notes" ? (v.id ? `#/notes/${v.id}` : "#/notes") : v.kind === "notes-trash" ? "#/notes/trash" : v.kind === "notes-mentions" ? "#/notes/mentions" : v.kind === "smart" ? `#/smart/${v.smart}` : v.kind === "trash" ? "#/trash" : v.kind === "admin" ? `#/admin/${v.page}` : v.kind === "tag" ? `#/tag/${encodeURIComponent(v.key)}` : v.kind === "auth" ? `#/${v.mode}` : `#/list/${v.id}`;
    // the same view fires no hashchange
    if (select && location.hash === before) { this.selectedId = select; this.selectNext = null; }
  }

  toastAction = $state<{ label: string; run: () => void } | null>(null);
  /** A message that goes away by itself; with an action (Undo) it stays a little longer. */
  flash(msg: string, action: { label: string; run: () => void } | null = null) {
    this.toast = msg;
    this.toastAction = action;
    setTimeout(() => { if (this.toast === msg) { this.toast = null; this.toastAction = null; } }, action ? 8000 : 5000);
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
        const r = await api<Pull>(`/sync/pull?cursor=${this.cursor}&limit=500&modules=tasks,calendar,links`);
        this.apply(r);
        this.cursor = r.next_cursor;
        if (!r.has_more) break;
      }
      this.syncState = "idle";
      void this.refreshMembers();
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

  /** Names come from GET /lists/{id}/members, fetched only for shared lists whose membership changed. */
  private async refreshMembers() {
    for (const l of this.lists) {
      const ids = this.memberIds[l.id] ?? [];
      const sig = ids.join(",");
      if (this.members[l.id]?.sig === sig) continue;
      if (ids.length <= 1) { this.members[l.id] = { sig, list: [] }; continue; }
      try { this.members[l.id] = { sig, list: await api<Member[]>(`/lists/${l.id}/members`) }; } catch { /* retried after the next sync */ }
    }
  }

  private apply(r: Pull) {
    this.clock.observe(r.server_hlc);
    // records and removals interleave by seq: a re-added list must not be wiped by an older removal
    const items = [
      ...r.records.map((rec) => ({ seq: rec.seq, rec })),
      ...r.list_removed.map((x) => ({ seq: x.seq, removed: x.list_id, cal: false })),
      ...(r.calendar_removed ?? []).map((x) => ({ seq: x.seq, removed: x.calendar_id, cal: true })),
    ].sort((a, b) => a.seq - b.seq);
    for (const it of items) {
      if ("rec" in it) {
        const { calendar_id, ...rec } = it.rec;
        this.put({ ...rec, list_id: rec.list_id ?? calendar_id ?? rec.id });
      } else for (const e of ENTITIES) {
        if (CAL_ENTITIES.has(e) !== it.cal) continue;
        for (const [id, x] of Object.entries(this.recs[e])) if (x.list_id === it.removed) delete this.recs[e][id];
      }
    }
  }

  private put(rec: Rec) {
    if (!this.recs[rec.entity]) return; // an entity this version does not know yet (a newer server)
    this.recs[rec.entity][rec.id] = mergeRec(this.recs[rec.entity][rec.id], rec);
  }

  private connect() {
    if (this.stopped) return;
    const es = (this.es = new EventSource("/api/v1/sync/events"));
    es.addEventListener("seq", () => void this.sync());
    es.addEventListener("notes", () => this.onNotes?.());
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
    const imip = { imip_disabled: "errImipDisabled", mail_limit: "errMailLimit", too_many_guests: "errTooManyGuests", already_invited: "errAlreadyInvited" } as const;
    if (code && code in imip) return t(imip[code as keyof typeof imip]);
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
    const ch: Change = { change_id: uuid7(), entity, id, ...this.container(entity, listId), fields: f, deleted: deleted ? hlc : null };
    this.put({ entity, id, list_id: listId, seq: 0, fields: f, deleted: ch.deleted });
    return ch;
  }

  /** A link (D-101) has no container: the server checks the two records it joins. */
  private container(entity: Entity, id: string) { return entity === "link" ? {} : CAL_ENTITIES.has(entity) ? { calendar_id: id } : { list_id: id }; }

  private async send(changes: Change[]) {
    try {
      const res = await api<{ results: { status: string; error?: { code: string } }[]; server_hlc: string }>(
        "/sync/push", { method: "POST", body: { device_id: this.me!.device_id, changes } });
      this.clock.observe(res.server_hlc);
      // a duplicate completion means another device already recorded this occurrence: drop our copy, the next pull brings theirs
      changes.forEach((ch, i) => { if (ch.entity === "completion" && res.results[i]?.error?.code === "duplicate") delete this.recs.completion[ch.id]; });
      const bad = res.results.find((x) => x.status === "rejected" && x.error?.code !== "duplicate");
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
  setListStyle(l: ListT, f: { color?: string; icon?: string | null }) { void this.commit("list", l.id, l.id, f); }
  setTagColor(key: string, color: string) { void this.send(this.tags.filter((g) => g.key === key).map((g) => this.change("tag", g.id, g.listId, { color }))); }
  renameList(l: ListT, name: string) { if (name && name !== l.name) void this.commit("list", l.id, l.id, { name }); }
  /** Right-click menu, see components/ContextMenu.svelte. */
  menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  openMenu(e: MouseEvent, items: MenuItem[]) { e.preventDefault(); e.stopPropagation(); this.menu = { x: e.clientX, y: e.clientY, items }; }
  /** Completes every open task of the list; recurring ones move to their next occurrence like a single completion does. */
  completeAll(listId: string) {
    for (const x of this.tasks.filter((q) => q.listId === listId && !q.completedAt)) this.toggleDone(x);
  }
  /** Deleting goes to the trash (D-042), so there is no confirmation, just an Undo for a while (forgiveness instead of a dialog). */
  deleteList(l: ListT) {
    this.go({ kind: "smart", smart: "today" });
    void this.commit("list", l.id, l.id, {}, true);
    this.flash(t("listDeleted", l.name), { label: t("undo"), run: () => this.restoreList(l.id) });
  }

  addTask(listId: string, title: string, extra: Record<string, unknown> = {}) {
    const id = uuid7();
    void this.commit("task", id, listId, { title, position: this.after(listId, null), ...extra });
    return id;
  }
  /** Smart entry: the task and its tags go out in one batch, tags reuse the list's tag of the same name. */
  addParsed(listId: string, title: string, extra: Record<string, unknown>, tagNames: string[]) {
    const id = uuid7();
    const changes: Change[] = [this.change("task", id, listId, { title, position: this.after(listId, null), ...extra })];
    for (const name of tagNames) {
      let tagId = this.tags.find((g) => g.listId === listId && g.key === name.toLowerCase())?.id;
      if (!tagId) { tagId = uuid7(); changes.push(this.change("tag", tagId, listId, { name })); }
      changes.push(this.change("task_tag", uuid7(), listId, { task_id: id, tag_id: tagId }));
    }
    void this.send(changes);
  }
  setFields(x: Task, fields: Record<string, unknown>) { void this.commit("task", x.id, x.listId, fields); }
  toggleDone(x: Task) {
    if (x.recurring && !x.completedAt) { this.completeOccurrence(x); return; }
    this.setFields(x, x.completedAt ? { completed_at: null, completed_by: null }
      : { completed_at: new Date().toISOString(), completed_by: this.me!.id });
  }
  addSubtask(parent: Task, title: string) {
    if (parent.parentId) return; // one level only, the server rejects deeper nesting
    void this.commit("task", uuid7(), parent.listId, { title, parent_id: parent.id, position: this.after(parent.listId, parent.id) });
  }
  /** Reuses the list's tag of the same name (case-insensitive), otherwise creates it; both changes go out in one batch. */
  addTag(x: Task, raw: string) {
    const name = raw.trim().replace(/^#/, "").slice(0, 100);
    const key = name.toLowerCase();
    if (!name || this.tagsOf.get(x.id)?.some((g) => g.key === key)) return;
    const changes: Change[] = [];
    let tagId = this.tags.find((g) => g.listId === x.listId && g.key === key)?.id;
    if (!tagId) { tagId = uuid7(); changes.push(this.change("tag", tagId, x.listId, { name })); }
    changes.push(this.change("task_tag", uuid7(), x.listId, { task_id: x.id, tag_id: tagId }));
    void this.send(changes);
  }
  removeTag(x: Task, tagId: string) {
    const r = Object.values(this.recs.task_tag).find((q) => !isDeleted(q) && q.fields.task_id?.v === x.id && q.fields.tag_id?.v === tagId);
    if (r) void this.commit("task_tag", r.id, r.list_id, {}, true);
  }

  // ---- settings ----
  async exportData() {
    try {
      const url = URL.createObjectURL(await (await raw("/me/export", {})).blob());
      Object.assign(document.createElement("a"), { href: url, download: "remio-export.zip" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { this.fail(e); }
  }
  setTheme(v: Theme) {
    this.theme = v;
    if (v === "auto") localStorage.removeItem("remio.theme"); else localStorage.setItem("remio.theme", v);
  }
  async saveName(name: string) {
    try { this.me = await api<Me>("/me", { method: "PATCH", body: { display_name: name } }); return true; } catch (e) { this.fail(e); return false; }
  }
  async savePrefs(patch: Partial<Prefs>) {
    try {
      this.me = await api<Me>("/me", { method: "PATCH", body: patch });
      i18n.lang = this.me.prefs.locale;
    } catch (e) { this.fail(e); }
  }

  // ---- sharing (REST, not sync: the server stamps the records) ----
  /** Completed tasks older than the sync window (D-024), fetched on request and shown read-only; not part of recs, so never pushed. */
  archive = $state<Task[]>([]);
  archiveMore = $state(true);
  archiveBusy = false;
  async loadArchive() {
    if (this.archiveBusy || !this.archiveMore) return;
    this.archiveBusy = true;
    try {
      const last = this.archive.at(-1)?.completedAt;
      const r = await api<{ records: Rec[]; has_more: boolean }>(`/archive?limit=50${last ? `&before=${encodeURIComponent(last)}` : ""}`);
      const known = new Set(this.archive.map((x) => x.id));
      this.archive = [...this.archive, ...r.records.map(toTask).filter((x) => !known.has(x.id))];
      this.archiveMore = r.has_more;
    } catch (e) { this.fail(e); }
    finally { this.archiveBusy = false; }
  }
  async searchUsers(q: string) { return api<{ id: string; display_name: string }[]>(`/users/search?q=${encodeURIComponent(q)}`); }
  async addMember(listId: string, userId: string) {
    try { await api(`/lists/${listId}/members`, { method: "POST", body: { user_id: userId } }); await this.sync(); }
    catch (e) { this.fail(e); }
  }
  async removeMember(listId: string, userId: string) {
    try {
      await api(`/lists/${listId}/members/${userId}`, { method: "DELETE" });
      if (userId === this.me?.id) { this.shareListId = null; this.go({ kind: "smart", smart: "today" }); }
      await this.sync();
    } catch (e) { this.fail(e); }
  }

  // ---- calendar (D-089 to D-103) ----
  /** cal-core is loaded on the first visit to the calendar module (D-098). */
  calReady = $state(false);
  calError = $state(false);
  /** The occurrence open in the detail pane: the master's id, and for a series the recurrence id. */
  #calSel = $state<{ id: string; rid: string | null } | null>(null);
  get calSel() { return this.#calSel; }
  /** One pane at a time on the right: opening an event closes the calendar settings and a task. */
  set calSel(v) {
    if (v?.id !== this.#calSel?.id || v?.rid !== this.#calSel?.rid) this.calEditing = false;
    this.#calSel = v; if (v) { this.calShareId = null; this.selectedId = null; }
  }
  /** The open event is being edited; otherwise it is only shown. */
  calEditing = $state(false);
  /** The event takes the right pane when edited or beside the day view; elsewhere it floats by what was clicked. */
  get calPanel() { return !!this.calSel && this.inCalendar && (this.calEditing || (this.view.kind === "calendar" && this.view.mode === "day")); }
  /** A new event being drawn or typed: shown in the grid and in the quick popover. */
  calDraft = $state<{ start: string; end: string; allDay: boolean; calendarId: string; title: string; x?: number; xl?: number; y?: number } | null>(null);
  /** A pending change of a series that waits for the scope question (D-103: "Just this one" by default). */
  calAsk = $state<{ occ: Occ; kind: "edit" | "delete"; patch: Patch } | null>(null);

  async openCalendar() {
    if (this.calReady) return;
    try { await loadCalCore(); this.calReady = true; this.calError = false; } catch { this.calError = true; }
  }

  /** My membership rows, one per calendar. */
  private myCalMembers = $derived.by(() => {
    const m = new Map<string, Rec>();
    for (const r of Object.values(this.recs.calendar_member)) if (!isDeleted(r) && r.fields.user_id?.v === this.me?.id) m.set(r.list_id, r);
    return m;
  });
  private calMemberCount = $derived.by(() => {
    const c = new Map<string, number>();
    for (const r of Object.values(this.recs.calendar_member)) if (!isDeleted(r)) c.set(r.list_id, (c.get(r.list_id) ?? 0) + 1);
    return c;
  });
  calendars = $derived.by(() => {
    const out = Object.values(this.recs.calendar).filter((r) => !isDeleted(r)).map((r) => toCalendar(r, this.myCalMembers.get(r.id), this.calMemberCount.get(r.id) ?? 1));
    const pos = (c: CalendarT) => String(this.myCalMembers.get(c.id)?.fields.position?.v ?? c.position);
    return out.sort((a, b) => Number(a.role !== "owner") - Number(b.role !== "owner") || (pos(a) < pos(b) ? -1 : pos(a) > pos(b) ? 1 : a.id < b.id ? -1 : 1));
  });
  calMap = $derived(new Map(this.calendars.map((c) => [c.id, c])));
  /** Where a new event goes: the one chosen in settings, else the first visible calendar the user may write to. */
  defaultCalendar = $derived(this.calendars.find((c) => c.id === this.me?.prefs.default_calendar_id && !c.hidden && this.canEdit(c.id))
    ?? this.calendars.find((c) => !c.hidden && this.canEdit(c.id)) ?? this.calendars.find((c) => this.canEdit(c.id)) ?? null);
  /** Events of a subscription or of holidays come only from outside (D-093, D-104), whatever the role. */
  canEdit(calendarId: string) { const c = this.calMap.get(calendarId); return !!c && !c.readOnly && (c.role === "owner" || c.role === "write"); }
  /** An occurrence: as a member by the calendar, as an invited guest only when the organizer lets attendees edit (D-091). */
  canEditOcc(o: Occ) {
    if (o.ev.busy) return false;
    if (this.calMap.has(o.master.calendarId)) return this.canEdit(o.master.calendarId);
    return !!o.invite && o.master.attendeesEdit;
  }

  // ---- invitations (D-091) ----
  /** My invitations by event: the attendee rows with my user id. */
  invites = $derived.by(() => {
    const m = new Map<string, Invite>();
    for (const r of Object.values(this.recs.event_attendee)) {
      if (isDeleted(r) || r.fields.user_id?.v !== this.me?.id) continue;
      const resp = String(r.fields.response?.v ?? "needs_action");
      m.set(String(r.fields.event_id?.v), {
        id: r.id, eventId: String(r.fields.event_id?.v), calendarId: r.list_id,
        response: (["accepted", "tentative", "declined"].includes(resp) ? resp : "needs_action") as Response,
        displayCalendarId: typeof r.fields.display_calendar_id?.v === "string" ? (r.fields.display_calendar_id.v as string) : null,
      });
    }
    return m;
  });
  /**
   * Where each invited event shows: in the calendar the attendee chose, else the default one. `all` also has the
   * declined ones, which stay out of the views but open from the list of invitations.
   */
  private invitedAt(all: boolean) {
    const m = new Map<string, InvitedAt>();
    const fallback = this.defaultCalendar ?? this.calendars[0];
    for (const inv of this.invites.values()) {
      if (!all && inv.response === "declined") continue;
      const cal = (inv.displayCalendarId && this.calMap.get(inv.displayCalendarId)) || fallback;
      if (cal) m.set(inv.eventId, { cal, invite: inv });
    }
    return m;
  }
  invited = $derived(this.invitedAt(false));
  invitedAll = $derived(this.invitedAt(true));
  /** Invitations still waiting for an answer, nearest first. */
  pendingInvites = $derived([...this.invites.values()].filter((i) => i.response === "needs_action" && this.recs.event[i.eventId] && !isDeleted(this.recs.event[i.eventId]!)));
  respond(inv: Invite, f: { response?: Response; display_calendar_id?: string | null }) {
    void this.commit("event_attendee", inv.id, inv.calendarId, f);
  }
  /** Invites a user to an event (its series), or invites again after a removal. */
  inviteToEvent(o: Occ, userId: string) {
    const old = Object.values(this.recs.event_attendee).find((r) => r.fields.event_id?.v === o.master.id && r.fields.user_id?.v === userId);
    if (old && isDeleted(old)) void this.send([this.restoreChange(old)]);
    else if (old) return;
    else void this.commit("event_attendee", uuid7(), o.master.calendarId, { event_id: o.master.id, user_id: userId });
  }
  uninvite(o: Occ, userId: string) {
    const r = Object.values(this.recs.event_attendee).find((x) => !isDeleted(x) && x.fields.event_id?.v === o.master.id && x.fields.user_id?.v === userId);
    if (r) void this.commit("event_attendee", r.id, r.list_id, {}, true);
  }
  // ---- guests by e-mail (D-107) ----
  invitations = $state<Invitations | null>(null);
  async loadInvitations() { try { this.invitations = await api<Invitations>("/calendar/invitations"); } catch { this.invitations = null; } }
  guestsOf(masterId: string): Guest[] {
    return Object.values(this.recs.event_guest)
      .filter((r) => !isDeleted(r) && r.fields.event_id?.v === masterId)
      .map((r) => {
        const resp = String(r.fields.response?.v ?? "needs_action");
        return {
          id: r.id, email: String(r.fields.email?.v ?? ""), name: typeof r.fields.name?.v === "string" && r.fields.name.v ? r.fields.name.v : null,
          response: (["accepted", "tentative", "declined"].includes(resp) ? resp : "needs_action") as Response,
        };
      })
      .sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
  }
  /** Invites an address to the event's series; the server mails the invitation after a quiet minute. */
  inviteByEmail(o: Occ, email: string) {
    const e = email.trim().toLowerCase();
    const old = Object.values(this.recs.event_guest).find((r) => r.fields.event_id?.v === o.master.id && r.fields.email?.v === e);
    if (old && isDeleted(old)) void this.send([this.restoreChange(old)]);
    else if (!old) void this.commit("event_guest", uuid7(), o.master.calendarId, { event_id: o.master.id, email: e });
    if (this.invitations) this.invitations.used_today++;
  }
  removeGuest(g: Guest) {
    const r = this.recs.event_guest[g.id];
    if (r) void this.commit("event_guest", r.id, r.list_id, {}, true);
  }
  attendeesOf(o: Occ) { return api<Attendees>(`/calendars/${o.master.calendarId}/events/${o.master.id}/attendees`); }
  /** A copy of one occurrence in a calendar of mine (from a subscription, holidays or a calendar I only read). */
  copyOcc(o: Occ, calendarId: string) {
    const e = o.ev;
    const id = this.createEvent(calendarId, {
      uid: `${crypto.randomUUID()}@remio`, title: e.title, location: e.location, notes: e.notes, url: e.url, conference_url: e.conferenceUrl,
      start: o.start, start_tz: o.startTz, end: o.end, end_tz: o.endTz, rdates: [], exdates: [], status: e.status === "cancelled" ? "confirmed" : e.status,
      transparency: e.transparency, private: false,
    });
    this.flash(t("calCopied", this.calMap.get(calendarId)?.name ?? ""), { label: t("open"), run: () => { this.calSel = { id, rid: null }; } });
  }

  // ---- calendars from outside: subscriptions, holidays, CalDAV (D-093, D-104) ----
  /** The "add calendar" dialog. */
  calAdd = $state<"new" | "subscription" | "holidays" | "caldav" | "file" | null>(null);
  private async afterAdd(id: string) {
    await this.sync();
    this.calAdd = null;
    this.calSel = null; this.selectedId = null; this.calShareId = id;
  }
  /** Subscribes to an address; returns an error code for the dialog instead of a toast. */
  async subscribe(body: { url: string; name?: string; refresh_min?: number }): Promise<string | null> {
    try { const r = await api<{ calendar_id: string }>("/calendars/subscriptions", { method: "POST", body }); await this.afterAdd(r.calendar_id); return null; }
    catch (e) { return this.codeOf(e); }
  }
  subscription(id: string) { return api<Subscription>(`/calendars/${id}/subscription`); }
  async setSubscription(id: string, refresh_min: number) { try { return await api<Subscription>(`/calendars/${id}/subscription`, { method: "PATCH", body: { refresh_min } }); } catch (e) { this.fail(e); return null; } }
  async refreshSubscription(id: string) { try { const r = await api<Subscription>(`/calendars/${id}/subscription/refresh`, { method: "POST" }); await this.sync(); return r; } catch (e) { this.fail(e); return null; } }
  holidayRegions() { return api<{ code: string; name: string }[]>("/calendars/holidays/regions"); }
  async addHolidays(region: string): Promise<string | null> {
    try { const r = await api<{ calendar_id: string }>("/calendars/holidays", { method: "POST", body: { region } }); await this.afterAdd(r.calendar_id); return null; }
    catch (e) { return this.codeOf(e); }
  }
  caldavAccounts() { return api<CalDavAccount[]>("/calendars/caldav/accounts"); }
  async caldavSignIn(body: { url: string; username: string; password: string }): Promise<{ account: CalDavAccount & { remote: CalDavRemote[] } } | { error: string }> {
    try { return { account: await api<CalDavAccount & { remote: CalDavRemote[] }>("/calendars/caldav/accounts", { method: "POST", body }) }; }
    catch (e) { return { error: this.codeOf(e) }; }
  }
  caldavRemote(accountId: string) { return api<CalDavRemote[]>(`/calendars/caldav/accounts/${accountId}/remote`); }
  /** Connects the chosen calendars one by one; returns the first error code, if any. */
  async caldavConnect(accountId: string, remote: CalDavRemote[]): Promise<string | null> {
    let first: string | null = null, last: string | null = null;
    for (const r of remote) {
      try { last = (await api<{ calendar_id: string }>(`/calendars/caldav/accounts/${accountId}/calendars`, { method: "POST", body: { url: r.url, name: r.name, ...(r.color ? { color: r.color } : {}) } })).calendar_id; }
      catch (e) { first ??= this.codeOf(e); }
    }
    if (last) await this.afterAdd(last);
    return first;
  }
  async caldavPassword(accountId: string, password: string): Promise<string | null> {
    try { await api(`/calendars/caldav/accounts/${accountId}`, { method: "PATCH", body: { password } }); return null; } catch (e) { return this.codeOf(e); }
  }
  async caldavDisconnect(accountId: string) {
    try { await api(`/calendars/caldav/accounts/${accountId}`, { method: "DELETE" }); this.calShareId = null; await this.sync(); return true; } catch (e) { this.fail(e); return false; }
  }
  caldavState(id: string) { return api<CalDavState>(`/calendars/${id}/caldav`); }
  async caldavSync(id: string) { try { await api(`/calendars/${id}/caldav/sync`, { method: "POST" }); await this.sync(); return true; } catch (e) { this.fail(e); return false; } }
  private codeOf(e: unknown) {
    if (e instanceof AuthError) { this.me = null; return "auth"; }
    return e instanceof ApiError ? (e.code ?? "error") : "offline";
  }
  alarmsOf(eventId: string) {
    return Object.values(this.recs.event_alarm).filter((r) => !isDeleted(r) && r.fields.event_id?.v === eventId)
      .map((r) => ({ id: r.id, calendarId: r.list_id, offset: typeof r.fields.offset_min?.v === "number" ? (r.fields.offset_min.v as number) : null, at: (r.fields.at?.v as string | null) ?? null, urgent: r.fields.urgent?.v === true }))
      .sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0));
  }

  /** A new calendar; the defaults for new events go onto the membership row, which the server adds (D-092). */
  async createCalendar(name: string, color: string, alarms?: typeof DEFAULT_ALARMS) {
    const last = this.calendars.filter((c) => c.role === "owner").at(-1)?.position ?? null;
    let position: string;
    try { position = generateKeyBetween(last, null); } catch { position = `${last ?? "a"}V`; }
    const id = uuid7();
    await this.commit("calendar", id, id, { name, color, position });
    const c = this.calMap.get(id);
    if (c && alarms) this.setCalendarPersonal(c, { default_alarms: alarms });
    return id;
  }
  updateCalendar(c: CalendarT, f: { name?: string; color?: string; icon?: string | null }) { void this.commit("calendar", c.id, c.id, f); }
  /** Personal settings of a calendar live on the member's own row (D-091, D-092). */
  setCalendarPersonal(c: CalendarT, f: { hidden?: boolean; color?: string | null; notify_changes?: boolean; default_alarms?: typeof DEFAULT_ALARMS }) {
    if (c.memberId) void this.commit("calendar_member", c.memberId, c.id, f);
  }
  deleteCalendar(c: CalendarT) {
    void this.commit("calendar", c.id, c.id, {}, true);
    this.flash(t("calDeleted", c.name), { label: t("undo"), run: () => { const r = this.recs.calendar[c.id]; if (r) void this.send([this.restoreChange(r)]); } });
  }

  /** A new event with the member's default alarms for its calendar (D-092); returns its id. */
  createEvent(calendarId: string, fields: Record<string, unknown>) {
    const id = uuid7();
    const allDay = String(fields.start).length === 10;
    const cal = this.calMap.get(calendarId);
    const offsets = cal ? (allDay ? cal.defaultAlarms.all_day : cal.defaultAlarms.timed) : [];
    void this.send([
      this.change("event", id, calendarId, fields),
      ...offsets.map((o) => this.change("event_alarm", uuid7(), calendarId, { event_id: id, offset_min: o, urgent: false })),
    ]);
    return id;
  }
  /** Changes of the calendar module in one batch, in order (an override after its master). */
  applyCal(changes: CalChange[]) {
    if (changes.length) void this.send(changes.map((c) => this.change(c.entity, c.id, c.calendarId, c.fields, !!c.deleted)));
  }
  /** Edit an occurrence; a series asks first which occurrences the change is for. */
  editOcc(o: Occ, patch: Patch, scope?: Scope) {
    if (o.recurring && !scope) { this.calAsk = { occ: o, kind: "edit", patch }; return; }
    const changes = editOccurrence(this.recs.event, o, scope ?? "this", patch);
    this.applyCal(changes);
    // keep the edited occurrence open: a split moves it to the new series, a moved series moves its recurrence id
    if (this.calSel?.id !== o.master.id || !o.recurring) return;
    const split = changes.find((c) => c.fields.split_from === o.master.id);
    const d = typeof patch.start === "string" ? wallDiff(o.start, patch.start) : 0;
    if (split) this.calSel = { id: split.id, rid: String(split.fields.start) };
    else if (scope === "all" && d && o.recurrenceId) this.calSel = { id: o.master.id, rid: shiftWall(o.recurrenceId, d) };
  }
  /** Delete to the trash with Undo (D-042); for a series the scope is asked first. */
  deleteOcc(o: Occ, scope?: Scope) {
    if (o.recurring && !scope) { this.calAsk = { occ: o, kind: "delete", patch: {} }; return; }
    const changes = deleteOccurrence(this.recs.event, o, scope ?? "this");
    const before = changes.map((c) => ({ c, old: this.recs.event[c.id] ? structuredClone($state.snapshot(this.recs.event[c.id]!)) : null }));
    this.calSel = null;
    this.applyCal(changes);
    this.flash(t("eventDeleted"), { label: t("undo"), run: () => {
      const undo: Change[] = [];
      for (const { c, old } of before) {
        if (!old) continue;
        if (c.deleted) { const r = this.recs.event[c.id]; if (r) undo.push(this.restoreChange(r)); }
        else undo.push(this.change("event", c.id, c.calendarId, Object.fromEntries(Object.keys(c.fields).map((k) => [k, old.fields[k]?.v ?? null]))));
      }
      void this.send(undo);
    } });
  }
  setAlarm(eventId: string, calendarId: string, alarmId: string | null, f: { offset_min?: number | null; urgent?: boolean }, remove = false) {
    void this.commit("event_alarm", alarmId ?? uuid7(), calendarId, alarmId ? f : { event_id: eventId, urgent: false, ...f }, remove);
  }
  /** Moves an event to another calendar: a copy there and the old one to the trash, since the container cannot change. */
  moveEvent(o: Occ, calendarId: string) {
    const r = this.recs.event[o.master.id];
    if (!r || calendarId === r.list_id) return;
    const ids = [r.id, ...Object.values(this.recs.event).filter((x) => !isDeleted(x) && x.fields.series_id?.v === r.id).map((x) => x.id)];
    const map = new Map(ids.map((id) => [id, uuid7()]));
    const changes: Change[] = [];
    for (const id of ids) {
      const src = this.recs.event[id]!;
      const f = Object.fromEntries(Object.entries(src.fields).map(([k, x]) => [k, k === "series_id" ? map.get(String(x.v)) : x.v]));
      changes.push(this.change("event", map.get(id)!, calendarId, f));
    }
    for (const a of Object.values(this.recs.event_alarm)) if (!isDeleted(a) && map.has(String(a.fields.event_id?.v))) {
      changes.push(this.change("event_alarm", uuid7(), calendarId, { event_id: map.get(String(a.fields.event_id!.v)), offset_min: a.fields.offset_min?.v ?? null, at: a.fields.at?.v ?? null, urgent: a.fields.urgent?.v === true }));
    }
    for (const id of [...ids].reverse()) changes.push(this.change("event", id, r.list_id, {}, true));
    void this.send(changes);
    if (this.calSel?.id === r.id) this.calSel = { id: map.get(r.id)!, rid: this.calSel.rid };
  }

  // ---- tasks as a layer (D-094) ----
  /** Lists whose tasks are left out of the calendar; every list is in by default. Kept on this device. */
  calTasksOff = $state<Set<string>>(new Set(readJson<string[]>("remio.cal.tasksOff", [])));
  toggleTaskLayer(listId: string) {
    const next = new Set(this.calTasksOff);
    if (!next.delete(listId)) next.add(listId);
    this.calTasksOff = next;
    localStorage.setItem("remio.cal.tasksOff", JSON.stringify([...next]));
  }
  taskLayer(from: string, to: string) { return taskItems(this.tasks, this.lists, this.calTasksOff, from, to); }
  /** Dragging a task in the calendar changes its date and time; floating time like everywhere else (D-009). */
  moveTask(x: Task, date: string, time: string | null) {
    if (x.remindDate === date && (x.remindTime?.slice(0, 5) ?? null) === time) return;
    this.setFields(x, { remind_date: date, remind_time: time });
  }

  // ---- sharing a calendar, its ICS link and import (D-091, D-093) ----
  /** The calendar whose sharing and settings pane is open. */
  calShareId = $state<string | null>(null);
  calMembers(id: string) { return api<CalMember[]>(`/calendars/${id}/members`); }
  async addCalMember(id: string, userId: string, role: CalRole) {
    try { await api(`/calendars/${id}/members`, { method: "POST", body: { user_id: userId, role } }); await this.sync(); return true; } catch (e) { this.fail(e); return false; }
  }
  async setCalRole(id: string, userId: string, role: CalRole) {
    try { await api(`/calendars/${id}/members/${userId}`, { method: "PATCH", body: { role } }); return true; } catch (e) { this.fail(e); return false; }
  }
  /** Removes a member, or leaves the calendar when it is the user. */
  async removeCalMember(id: string, userId: string) {
    try {
      await api(`/calendars/${id}/members/${userId}`, { method: "DELETE" });
      if (userId === this.me?.id) { this.calShareId = null; this.calSel = null; }
      await this.sync();
      return true;
    } catch (e) { this.fail(e); return false; }
  }
  /** The secret ICS link of a calendar, or the personal one with `null` (D-093): the address only comes back when issued. */
  icsFeed(id: string | null) { return api<IcsFeed>(id ? `/calendars/${id}/ics` : "/me/ics"); }
  async issueIcs(id: string | null, body: { detail: "full" | "busy"; include_tasks?: boolean }) {
    try { return await api<IcsFeed & { url: string; webcal_url: string }>(id ? `/calendars/${id}/ics` : "/me/ics", { method: "POST", body: id ? { detail: body.detail } : body }); }
    catch (e) { this.fail(e); return null; }
  }
  async patchIcs(id: string | null, body: { detail?: "full" | "busy"; include_tasks?: boolean }) {
    try { return await api<IcsFeed>(id ? `/calendars/${id}/ics` : "/me/ics", { method: "PATCH", body }); } catch (e) { this.fail(e); return null; }
  }
  async deleteIcs(id: string | null) {
    try { await api(id ? `/calendars/${id}/ics` : "/me/ics", { method: "DELETE" }); return true; } catch (e) { this.fail(e); return false; }
  }
  /** A file dropped on the calendar or picked in the menu, waiting for the import preview. */
  calImport = $state<{ name: string; ics: string; calendarId: string } | null>(null);
  importPreview(id: string, ics: string) { return api<ImportPreview>(`/calendars/${id}/import/preview`, { method: "POST", body: { ics } }); }
  /** Imports, then offers Undo: what the import created goes to the trash, updated events stay (D-093). */
  async importIcs(id: string, ics: string) {
    try {
      const r = await api<{ import_id: string | null; counts: ImportPreview["counts"] }>(`/calendars/${id}/import`, { method: "POST", body: { ics } });
      await this.sync();
      const n = r.counts.new + r.counts.changed;
      this.flash(t("calImported", String(n)), r.import_id ? { label: t("undo"), run: () => void api(`/calendars/${id}/import/${r.import_id}/undo`, { method: "POST" }).then(() => this.sync(), (e) => this.fail(e)) } : null);
      return true;
    } catch (e) { this.fail(e); return false; }
  }

  // ---- links between modules and converting (D-095, D-101) ----
  /** Live records joined to this one, either way round; a link to a record the user cannot see stays hidden. */
  linksOf(type: "task" | "event" | "note", id: string) {
    const out: { linkId: string; type: string; id: string; kind: string }[] = [];
    for (const r of Object.values(this.recs.link)) {
      if (isDeleted(r)) continue;
      const f = (n: string) => String(r.fields[n]?.v ?? "");
      if (f("source_type") === type && f("source_id") === id) out.push({ linkId: r.id, type: f("target_type"), id: f("target_id"), kind: f("kind") });
      else if (f("target_type") === type && f("target_id") === id) out.push({ linkId: r.id, type: f("source_type"), id: f("source_id"), kind: f("kind") });
    }
    return out.filter((l) => (l.type === "task" ? !!this.tasks.find((x) => x.id === l.id) : l.type === "event" ? !!this.recs.event[l.id] && !isDeleted(this.recs.event[l.id]!) : true));
  }
  private linkChange(a: ["task" | "event", string], b: ["task" | "event", string]) {
    const id = uuid7();
    return this.change("link", id, id, { source_type: a[0], source_id: a[1], target_type: b[0], target_id: b[1], kind: "converted" });
  }
  /** A task becomes an event too (D-095): the task stays, the event is linked to it and opens in the calendar. */
  convertTaskToEvent(x: Task) {
    const cal = this.defaultCalendar;
    if (!cal) { this.flash(t("calNoWritable")); return; }
    const id = uuid7();
    const fields = eventFromTask(x, this.today);
    const allDay = String(fields.start).length === 10;
    const offsets = allDay ? cal.defaultAlarms.all_day : cal.defaultAlarms.timed;
    void this.send([
      this.change("event", id, cal.id, fields),
      ...offsets.map((o) => this.change("event_alarm", uuid7(), cal.id, { event_id: id, offset_min: o, urgent: false })),
      this.linkChange(["task", x.id], ["event", id]),
    ]);
    this.selectedId = null;
    this.go({ kind: "calendar", mode: "week", date: String(fields.start).slice(0, 10) });
    this.calSel = { id, rid: null };
  }
  /** An occurrence becomes a task too, in the given list; the event stays and the two are linked. */
  convertEventToTask(o: Occ, listId: string) {
    const id = uuid7();
    void this.send([
      this.change("task", id, listId, { ...taskFromEvent(o), position: this.after(listId, null) }),
      this.linkChange(["event", o.master.id], ["task", id]),
    ]);
    this.flash(t("calTaskCreated", this.lists.find((l) => l.id === listId)?.name ?? ""), { label: t("open"), run: () => { this.calSel = null; this.go({ kind: "list", id: listId }, id); } });
  }

  // ---- attachments: metadata through sync, the file through PUT (SYNC.md) ----
  async upload(x: Task, file: File) {
    if (file.size === 0) { this.flash(t("errFileEmpty")); return; }
    if (file.size > MAX_UPLOAD) { this.flash(t("errTooLarge")); return; }
    const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const id = uuid7();
    await this.send([this.change("attachment", id, x.listId, {
      task_id: x.id, filename: file.name.slice(0, 255) || "file", mime: (file.type || "application/octet-stream").slice(0, 127), size_bytes: file.size, sha256,
    })]);
    if (!this.recs.attachment[id]) return; // rejected and rolled back
    try {
      await raw(`/attachments/${id}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: file });
    } catch (e) {
      void this.commit("attachment", id, x.listId, {}, true); // do not leave a pending record without a file
      if (e instanceof ApiError) this.flash(e.status === 413 ? t("errTooLarge") : e.status === 507 ? t("errStorage") : t("errGeneric")); else this.fail(e);
      return;
    }
    await this.sync();
  }
  async download(a: AttachmentT) {
    try {
      const url = URL.createObjectURL(await (await raw(`/attachments/${a.id}`, {})).blob());
      const el = Object.assign(document.createElement("a"), { href: url, download: a.filename });
      el.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { this.fail(e); }
  }
  removeAttachment(a: AttachmentT) {
    const r = this.recs.attachment[a.id];
    if (r) void this.commit("attachment", a.id, r.list_id, {}, true);
  }

  /** New position for x between its siblings (same list and parent), before or after `target`; the pure move keeps other positions. */
  move(x: Task, target: Task, where: "before" | "after") {
    if (x.id === target.id || x.listId !== target.listId || x.parentId !== target.parentId) return;
    const sib = this.tasks.filter((q) => q.listId === x.listId && q.parentId === x.parentId && q.id !== x.id).sort(byPosition);
    const i = sib.findIndex((q) => q.id === target.id);
    const a = where === "before" ? sib[i - 1]?.position ?? null : target.position;
    const b = where === "before" ? target.position : sib[i + 1]?.position ?? null;
    let position: string;
    try { position = generateKeyBetween(a, b); } catch { return; }
    this.setFields(x, { position });
  }
  nudge(x: Task, dir: -1 | 1) {
    const sib = this.tasks.filter((q) => q.listId === x.listId && q.parentId === x.parentId).sort(byPosition);
    const n = sib[sib.findIndex((q) => q.id === x.id) + dir];
    if (n) this.move(x, n, dir < 0 ? "before" : "after");
  }

  /** SYNC.md: a completion record for the occurrence plus the move to the next date, in one batch; the last occurrence completes the task. */
  private completeOccurrence(x: Task) {
    if (!x.rule) { this.flash(t("errRecurring")); return; } // a rule this client cannot read
    const now = new Date().toISOString();
    const done = { completed_at: now, completed_by: this.me!.id };
    const next = advance(x.rule, x.remindDate, this.today);
    void this.send([
      this.change("completion", uuid7(), x.listId, { task_id: x.id, occurrence_date: x.remindDate ?? this.today, ...done }),
      this.change("task", x.id, x.listId, next ? { remind_date: next.date, repeat_rule: next.rule } : done),
    ]);
  }

  renameTag(key: string, raw: string) {
    const name = raw.trim().slice(0, 100), nk = name.toLowerCase();
    const mine = this.tags.filter((g) => g.key === key);
    if (!name || name === mine[0]?.name) return;
    if (nk !== key && this.tags.some((g) => g.key === nk && mine.some((m) => m.listId === g.listId))) { this.flash(t("errTagExists")); return; }
    void this.send(mine.map((g) => this.change("tag", g.id, g.listId, { name }))).then(() => this.go({ kind: "tag", key: nk }));
  }
  deleteTag(key: string) {
    this.go({ kind: "smart", smart: "today" });
    void this.send(this.tags.filter((g) => g.key === key).map((g) => this.change("tag", g.id, g.listId, {}, true)));
  }

  // ---- trash: a restore brings the same record back, so attachments, tags, members and subtasks come with it ----
  private restoreChange(r: Rec): Change {
    const restored = this.clock.tick();
    this.put({ entity: r.entity, id: r.id, list_id: r.list_id, seq: 0, fields: {}, deleted: null, restored });
    return { change_id: uuid7(), entity: r.entity, id: r.id, ...this.container(r.entity, r.list_id), fields: {}, deleted: null, restored };
  }
  restoreTask(id: string) {
    const r = this.recs.task[id];
    if (!r || !isDeleted(r) || !this.liveLists.has(r.list_id)) return;
    void this.send([r, ...this.deletedKids(r)].map((x) => this.restoreChange(x))); // the parent first, the server checks it
  }
  restoreList(id: string) {
    const r = this.recs.list[id];
    if (!r || !isDeleted(r)) return;
    void this.send([this.restoreChange(r)]).then(() => this.go({ kind: "list", id }));
  }

  deleteTask(x: Task) {
    if (this.selectedId === x.id) this.selectedId = null;
    const kids = this.tasks.filter((k) => k.parentId === x.id);
    void this.send([x, ...kids].map((k) => this.change("task", k.id, k.listId, {}, true)));
    this.flash(t("taskDeleted"), { label: t("undo"), run: () => this.restoreTask(x.id) });
  }
}

export const store = new Store();
