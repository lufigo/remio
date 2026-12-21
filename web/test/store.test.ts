import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Rec } from "../src/lib/merge";

const h = "1000.0000.aaaa";
const rec = (entity: Rec["entity"], id: string, list_id: string, f: Record<string, unknown>, deleted: string | null = null): Rec =>
  ({ entity, id, list_id, seq: 1, deleted, fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { v, hlc: h }])) });

let mod: typeof import("../src/lib/store.svelte");
const pushed: any[] = [];
let dupNext = false;
const memberCalls: string[] = [];
const calls: { url: string; method: string; body?: unknown }[] = [];

beforeAll(async () => {
  const mem = new Map<string, string>();
  vi.stubGlobal("location", { hash: "" });
  vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
  vi.stubGlobal("navigator", { language: "en" });
  vi.stubGlobal("fetch", async (url: string, init?: { body?: any; method?: string }) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/members")) memberCalls.push(url);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body });
    if (url.endsWith("/lists/L2/members")) return ok([{ user_id: "u1", display_name: "U", role: "owner" }, { user_id: "u2", display_name: "Bea", role: "member" }]);
    if (url.includes("/sync/push")) {
      const body = JSON.parse(init!.body!);
      pushed.push(body.changes);
      const dup = dupNext; dupNext = false;
      return ok({ results: body.changes.map((c: any) => (dup && c.entity === "completion" ? { status: "rejected", error: { code: "duplicate" } } : { status: "applied" })), server_hlc: "2000.0000.srv" });
    }
    return ok({ records: [], list_removed: [], next_cursor: 0, has_more: false, server_hlc: "2000.0000.srv" });
  });
  mod = await import("../src/lib/store.svelte");
  const s = mod.store;
  s.me = { id: "u1", display_name: "U", role: "user", device_id: "d1", prefs: { locale: "en", all_day_time: "09:00", notify_assigned: true }, email: null, has_password: false, oidc: true };
  s.recs.list.L1 = rec("list", "L1", "L1", { name: "Home", position: "a" });
  s.recs.list.L2 = rec("list", "L2", "L2", { name: "Work", position: "b" });
  s.recs.task.T1 = rec("task", "T1", "L1", { title: "Buy milk", notes: "organic", position: "a" });
  s.recs.task.T2 = rec("task", "T2", "L2", { title: "Report", position: "a" });
  s.recs.task.T3 = rec("task", "T3", "L1", { title: "Done thing", position: "b", completed_at: "2026-01-01T00:00:00Z" });
  s.recs.tag.G1 = rec("tag", "G1", "L1", { name: "Errands" });
  s.recs.tag.G2 = rec("tag", "G2", "L2", { name: "errands" });
  s.recs.task_tag.X1 = rec("task_tag", "X1", "L1", { task_id: "T1", tag_id: "G1" });
  s.recs.task_tag.X2 = rec("task_tag", "X2", "L2", { task_id: "T2", tag_id: "G2" });
  s.recs.list_member.M1 = rec("list_member", "M1", "L2", { user_id: "u1", role: "owner" });
  s.recs.list_member.M2 = rec("list_member", "M2", "L2", { user_id: "u2", role: "member" });
  s.recs.list_member.M3 = rec("list_member", "M3", "L1", { user_id: "u1", role: "owner" });
  s.recs.task_tag.X3 = rec("task_tag", "X3", "L1", { task_id: "T3", tag_id: "G1" }, "9.0000.a"); // removed tag link
});

describe("hash routes", () => {
  it("parses tag views and falls back on junk", () => {
    expect(mod.parseHash("#/tag/er%20rands")).toEqual({ kind: "tag", key: "er rands" });
    expect(mod.parseHash("#/tag/%E0%A4%A")).toEqual({ kind: "smart", smart: "today" });
    expect(mod.parseHash("#/list/abc-1")).toEqual({ kind: "list", id: "abc-1" });
    // the default view applies only when the address names none
    expect(mod.parseHash("#/calendar", "month")).toMatchObject({ kind: "calendar", mode: "month" });
    expect(mod.parseHash("#/calendar/day/2026-01-02", "month")).toMatchObject({ mode: "day", date: "2026-01-02" });
  });
});

describe("tags, search and subtasks in the store", () => {
  it("groups same-named tags across lists and ignores removed links", () => {
    const s = mod.store;
    expect(s.tagGroups).toEqual([{ key: "errands", name: "Errands", color: null, count: 2 }]);
    expect(s.tagsOf.get("T3")).toBeUndefined();
  });
  it("tag view lists open tasks of every list", () => {
    const s = mod.store;
    s.view = { kind: "tag", key: "errands" };
    expect(s.rows.map((r) => r.task.id).sort()).toEqual(["T1", "T2"]);
  });
  it("search matches title, notes and tags, completed last", () => {
    const s = mod.store;
    s.query = "ORGANIC";
    expect(s.rows.map((r) => r.task.id)).toEqual(["T1"]);
    s.query = "e";
    expect(s.rows.at(-1)!.task.id).toBe("T3");
    s.query = "";
  });
  it("addTag reuses the list's tag case-insensitively, creates a missing one in the same batch", () => {
    const s = mod.store;
    pushed.length = 0;
    s.addTag(s.tasks.find((x) => x.id === "T1")!, "#new tag");
    s.addTag(s.tasks.find((x) => x.id === "T2")!, "ERRANDS"); // T2 already has it: no-op
    expect(pushed).toHaveLength(1);
    expect(pushed[0].map((c: any) => c.entity)).toEqual(["tag", "task_tag"]);
    expect(pushed[0][1].fields.tag_id.v).toBe(pushed[0][0].id);
    pushed.length = 0;
    s.addTag(s.tasks.find((x) => x.id === "T3")!, "errands"); // reuse G1
    expect(pushed[0].map((c: any) => c.entity)).toEqual(["task_tag"]);
    expect(pushed[0][0].fields.tag_id.v).toBe("G1");
  });
  it("subtasks only one level deep", () => {
    const s = mod.store;
    pushed.length = 0;
    s.addSubtask(s.tasks.find((x) => x.id === "T1")!, "child");
    expect(pushed[0][0].fields.parent_id.v).toBe("T1");
    const child = s.tasks.find((x) => x.parentId === "T1")!;
    pushed.length = 0;
    s.addSubtask(child, "grandchild");
    expect(pushed).toHaveLength(0);
  });
});

describe("sharing and attachments in the store", () => {
  it("knows which lists are shared and fetches names only for those", async () => {
    const s = mod.store;
    expect([...s.sharedLists]).toEqual(["L2"]);
    await s.sync();
    await vi.waitFor(() => expect(s.nameOf("L2", "u2")).toBe("Bea"));
    expect([...new Set(memberCalls)]).toEqual(["/api/v1/lists/L2/members"]); // the solo list L1 is never fetched
    expect(s.nameOf("L2", "u1")).toBe("U");
  });
  it("uploads: metadata with the SHA-256 first, then the file, empty and oversize files are refused", async () => {
    const s = mod.store;
    const task = s.tasks.find((x) => x.id === "T1")!;
    pushed.length = 0; calls.length = 0;
    await s.upload(task, new File(["hello"], "a.txt", { type: "text/plain" }));
    const ch = pushed[0][0];
    expect(ch.entity).toBe("attachment");
    expect(ch.fields.sha256.v).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    expect(ch.fields).toMatchObject({ filename: { v: "a.txt" }, size_bytes: { v: 5 }, task_id: { v: "T1" } });
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe(`/api/v1/attachments/${ch.id}`);
    expect(s.attachmentsOf("T1")[0]).toMatchObject({ filename: "a.txt", size: 5, uploaded: false });
    pushed.length = 0;
    await s.upload(task, new File([], "empty"));
    await s.upload(task, { size: 26 * 1024 * 1024 } as File);
    expect(pushed).toHaveLength(0);
  });
});

const at = (msAgo: number, c = 0) => `${Date.now() - msAgo}.${String(c).padStart(4, "0")}.zzzz`;
const rule = (o: object) => ({ freq: "day", interval: 1, mode: "schedule", end: { type: "never" }, ...o });

describe("recurring tasks", () => {
  it("completing moves the date and records the occurrence in one batch, the last one completes for real", () => {
    const s = mod.store;
    s.recs.task.R1 = rec("task", "R1", "L1", { title: "Water plants", position: "z", remind_date: s.today, repeat_rule: rule({ end: { type: "count", count: 2 } }) });
    pushed.length = 0;
    s.toggleDone(s.tasks.find((x) => x.id === "R1")!);
    const [comp, move] = pushed[0];
    expect(comp.entity).toBe("completion");
    expect(comp.fields).toMatchObject({ task_id: { v: "R1" }, occurrence_date: { v: s.today }, completed_by: { v: "u1" } });
    expect(move.fields.remind_date.v > s.today).toBe(true);
    expect(move.fields.repeat_rule.v.end).toEqual({ type: "count", count: 1 });
    expect(move.fields.completed_at).toBeUndefined();
    pushed.length = 0;
    s.toggleDone(s.tasks.find((x) => x.id === "R1")!);
    expect(pushed[0][1].fields.completed_at.v).toBeTruthy();
    expect(pushed[0][1].fields.remind_date).toBeUndefined();
    expect(s.tasks.find((x) => x.id === "R1")!.completedAt).toBeTruthy();
  });
  it("drops its own completion copy when another device already recorded the occurrence", async () => {
    const s = mod.store;
    s.recs.task.R2 = rec("task", "R2", "L1", { title: "Daily", position: "y", remind_date: s.today, repeat_rule: rule({}) });
    s.toast = null; // left over from earlier tests
    const before = Object.keys(s.recs.completion).length; // R1's two from the test above
    dupNext = true;
    pushed.length = 0;
    s.toggleDone(s.tasks.find((x) => x.id === "R2")!);
    await vi.waitFor(() => expect(Object.keys(s.recs.completion)).toHaveLength(before));
    expect(s.toast).toBeNull();
  });
  it("refuses a rule it cannot read instead of completing it", () => {
    const s = mod.store;
    s.recs.task.R3 = rec("task", "R3", "L1", { title: "Odd", position: "x", repeat_rule: { freq: "hour" } });
    pushed.length = 0;
    s.toggleDone(s.tasks.find((x) => x.id === "R3")!);
    expect(pushed).toHaveLength(0);
    expect(s.toast).toBeTruthy();
  });
});

describe("tag management", () => {
  it("renames a tag in every list at once and refuses a clash", () => {
    const s = mod.store;
    s.toast = null;
    pushed.length = 0;
    s.renameTag("errands", "Chores");
    expect(pushed[0].map((c: any) => [c.id, c.fields.name.v]).sort()).toEqual([["G1", "Chores"], ["G2", "Chores"]]);
    s.recs.tag.G9 = rec("tag", "G9", "L1", { name: "Other" });
    pushed.length = 0;
    s.renameTag("chores", "other"); // L1 already has "Other"
    expect(pushed).toHaveLength(0);
    expect(s.toast).toBeTruthy();
  });
  it("deleting removes the tag everywhere", () => {
    const s = mod.store;
    pushed.length = 0;
    s.deleteTag("chores");
    expect(pushed[0].map((c: any) => c.id).sort()).toEqual(["G1", "G2"]);
    expect(pushed[0].every((c: any) => c.deleted)).toBe(true);
  });
});

describe("trash", () => {
  it("lists recent deletions, hides subtasks, expired and restored ones", () => {
    const s = mod.store;
    s.recs.task.D1 = rec("task", "D1", "L1", { title: "Gone", position: "a", notes: "n", urgent: true }, at(2 * 86_400_000));
    s.recs.task.D2 = rec("task", "D2", "L1", { title: "Gone kid", position: "a", parent_id: "D1" }, at(2 * 86_400_000 - 300, 1));
    s.recs.task.D3 = rec("task", "D3", "L1", { title: "Ancient", position: "a" }, at(40 * 86_400_000));
    s.recs.task.D4 = { ...rec("task", "D4", "L1", { title: "Back again", position: "a" }, at(3 * 86_400_000)), restored: at(86_400_000) };
    s.recs.list.DL = rec("list", "DL", "DL", { name: "Old list", position: "q" }, at(86_400_000));
    s.recs.task.DT = rec("task", "DT", "DL", { title: "In old list", position: "a" });
    expect(s.trash.map((x) => `${x.kind}:${x.title}:${x.subtasks}:${x.daysLeft}`)).toEqual(["list:Old list:1:29", "task:Gone:1:28"]);
    expect(s.tasks.some((x) => x.id === "D4")).toBe(true); // restored after it was deleted: live
  });
  it("restoring sends restore changes for the same ids, the parent first, and the task is live at once", () => {
    const s = mod.store;
    pushed.length = 0;
    expect(s.tasks.some((x) => x.id === "D1")).toBe(false);
    s.restoreTask("D1");
    expect(pushed[0].map((c: any) => [c.id, c.deleted, !!c.restored])).toEqual([["D1", null, true], ["D2", null, true]]);
    expect(pushed[0][0].fields).toEqual({});
    expect(s.tasks.find((x) => x.id === "D1")).toMatchObject({ title: "Gone", notes: "n", urgent: true });
    expect(s.trash.some((x) => x.id === "D1")).toBe(false);
  });
  it("deleting again after a restore puts it back in the trash", () => {
    const s = mod.store;
    s.deleteTask(s.tasks.find((x) => x.id === "D1")!);
    expect(s.trash.some((x) => x.id === "D1")).toBe(true);
  });
  it("restores a list", async () => {
    const s = mod.store;
    pushed.length = 0;
    s.restoreList("DL");
    expect(pushed[0].map((c: any) => [c.entity, c.id, !!c.restored])).toEqual([["list", "DL", true]]);
    expect(s.lists.some((l) => l.id === "DL")).toBe(true);
    expect(s.tasks.some((x) => x.id === "DT")).toBe(true);
    expect(s.trash.some((x) => x.id === "DL")).toBe(false);
  });
});

describe("list and tag looks, search scope, subtask counts", () => {
  it("setListStyle and setTagColor push the right fields to every affected record", () => {
    const s = mod.store;
    pushed.length = 0;
    s.setListStyle(s.lists.find((l) => l.id === "L1")!, { color: "#34c759", icon: "🏠" });
    expect(pushed[0][0]).toMatchObject({ entity: "list", id: "L1", fields: { color: { v: "#34c759" }, icon: { v: "🏠" } } });
    expect(s.lists.find((l) => l.id === "L1")).toMatchObject({ color: "#34c759", icon: "🏠" });
    s.recs.tag.C1 = rec("tag", "C1", "L1", { name: "Paint" });
    s.recs.tag.C2 = rec("tag", "C2", "L2", { name: "paint" });
    pushed.length = 0;
    s.setTagColor("paint", "#ff375f");
    expect(pushed[0].map((c: any) => [c.id, c.fields.color.v]).sort()).toEqual([["C1", "#ff375f"], ["C2", "#ff375f"]]);
    expect(s.tagGroups.find((g) => g.key === "paint")?.color).toBe("#ff375f");
  });
  it("search scope narrows to open or completed tasks", () => {
    const s = mod.store;
    s.query = "e";
    s.searchScope = "done";
    expect(s.rows.every((r) => !!r.task.completedAt)).toBe(true);
    s.searchScope = "open";
    expect(s.rows.every((r) => !r.task.completedAt)).toBe(true);
    s.searchScope = "all"; s.query = "";
  });
  it("counts subtasks per parent", () => {
    const s = mod.store;
    s.recs.task.P1 = rec("task", "P1", "L1", { title: "Parent", position: "p" });
    s.recs.task.P2 = rec("task", "P2", "L1", { title: "Kid a", position: "a", parent_id: "P1" });
    s.recs.task.P3 = rec("task", "P3", "L1", { title: "Kid b", position: "b", parent_id: "P1", completed_at: "2026-01-01T00:00:00Z" });
    expect(s.kidCounts.get("P1")).toEqual({ done: 1, total: 2 });
  });
});

describe("reordering", () => {
  it("move places a task between its siblings and nudge swaps neighbours, never across parents", () => {
    const s = mod.store;
    s.recs.list.L9 = rec("list", "L9", "L9", { name: "Order", position: "z" }); // a list of its own: other fixtures use positions that are not valid keys
    for (const [id, p] of [["O1", "a0"], ["O2", "a1"], ["O3", "a2"]]) s.recs.task[id!] = rec("task", id!, "L9", { title: id!, position: p });
    s.recs.task.OK = rec("task", "OK", "L9", { title: "kid", position: "a0", parent_id: "O1" });
    const t = (id: string) => s.tasks.find((x) => x.id === id)!;
    const order = () => s.tasks.filter((x) => x.listId === "L9" && !x.parentId).sort((a, b) => (a.position < b.position ? -1 : 1)).map((x) => x.id);
    s.move(t("O3"), t("O1"), "before");
    expect(order()).toEqual(["O3", "O1", "O2"]);
    s.nudge(t("O3"), 1);
    expect(order()).toEqual(["O1", "O3", "O2"]);
    s.nudge(t("O1"), -1); // already first: nothing
    expect(order()).toEqual(["O1", "O3", "O2"]);
    pushed.length = 0;
    s.move(t("OK"), t("O2"), "after"); // different parent: refused
    expect(pushed).toHaveLength(0);
  });
});

describe("calendar in the store (D-098)", () => {
  it("parses calendar routes with a mode and a date", () => {
    expect(mod.parseHash("#/calendar/month/2026-12-01")).toEqual({ kind: "calendar", mode: "month", date: "2026-12-01" });
    expect(mod.parseHash("#/calendar").kind).toBe("calendar");
    expect(mod.parseHash("#/calendar/week/2026-13-45")).toMatchObject({ kind: "calendar", mode: "week" });
  });
  it("pulls calendar records under their calendar_id and drops a removed calendar with its events", async () => {
    const s = mod.store;
    calls.length = 0;
    (s as any).apply({
      records: [
        { entity: "calendar", id: "C1", calendar_id: "C1", seq: 10, deleted: null, fields: { name: { v: "Osobní", hlc: h }, position: { v: "a", hlc: h }, color: { v: "#0071e3", hlc: h } } },
        { entity: "calendar_member", id: "CM1", calendar_id: "C1", seq: 11, deleted: null, fields: { user_id: { v: "u1", hlc: h }, role: { v: "owner", hlc: h }, default_alarms: { v: { timed: [-10], all_day: [] }, hlc: h } } },
        { entity: "calendar", id: "C2", calendar_id: "C2", seq: 12, deleted: null, fields: { name: { v: "Jana", hlc: h }, position: { v: "b", hlc: h } } },
        { entity: "calendar_member", id: "CM2", calendar_id: "C2", seq: 13, deleted: null, fields: { user_id: { v: "u1", hlc: h }, role: { v: "busy", hlc: h } } },
        { entity: "event", id: "E2", calendar_id: "C2", seq: 14, deleted: null, busy: true, fields: { start: { v: "2026-12-17T14:00", hlc: h } } },
        { entity: "link", id: "K1", list_id: "K1", seq: 15, deleted: null, fields: { kind: { v: "related", hlc: h } } },
      ],
      list_removed: [], next_cursor: 15, has_more: false, server_hlc: "2000.0000.srv",
    });
    expect(s.recs.event.E2!.list_id).toBe("C2");
    expect(s.recs.event.E2!.busy).toBe(true);
    expect(s.recs.link.K1!.list_id).toBe("K1");
    expect(s.calendars.map((c) => [c.name, c.role])).toEqual([["Osobní", "owner"], ["Jana", "busy"]]);
    expect(s.defaultCalendar?.id).toBe("C1");
    expect(s.canEdit("C2")).toBe(false);
    (s as any).apply({ records: [], list_removed: [], calendar_removed: [{ calendar_id: "C2", seq: 16 }], next_cursor: 16, has_more: false, server_hlc: "2000.0000.srv" });
    expect(s.recs.event.E2).toBeUndefined();
    expect(s.recs.calendar.C2).toBeUndefined();
    expect(s.recs.calendar.C1).toBeDefined();
  });
  it("pushes a new event with calendar_id and the member's default alarms in one batch", () => {
    const s = mod.store;
    pushed.length = 0;
    const id = s.createEvent("C1", { uid: "x@remio", title: "Zubař", start: "2026-12-16T17:00", start_tz: "Europe/Prague", end: "2026-12-16T18:00", end_tz: "Europe/Prague" });
    const batch = pushed.at(-1)!;
    expect(batch.map((c: any) => [c.entity, c.calendar_id, c.list_id])).toEqual([["event", "C1", undefined], ["event_alarm", "C1", undefined]]);
    expect(batch[1].fields.event_id.v).toBe(id);
    expect(batch[1].fields.offset_min.v).toBe(-10);
  });
});

describe("calendar step 2: tasks layer, links and conversion (D-094, D-095)", () => {
  it("toggles a list off the layer and remembers it", () => {
    const s = mod.store;
    s.recs.task.T9 = rec("task", "T9", "L2", { title: "Call", position: "c", remind_date: "2026-12-17", remind_time: "10:30" });
    expect(s.taskLayer("2026-12-14", "2026-12-21").map((x) => x.task.id)).toContain("T9");
    s.toggleTaskLayer("L2");
    expect(s.taskLayer("2026-12-14", "2026-12-21").map((x) => x.task.id)).not.toContain("T9");
    expect(JSON.parse(localStorage.getItem("remio.cal.tasksOff")!)).toEqual(["L2"]);
    s.toggleTaskLayer("L2");
    expect(s.calTasksOff.size).toBe(0);
  });
  it("moving a task pushes its new date and time, and nothing when it stays", () => {
    const s = mod.store;
    const x = s.tasks.find((q) => q.id === "T9")!;
    pushed.length = 0;
    s.moveTask(x, "2026-12-17", "10:30");
    expect(pushed).toHaveLength(0);
    s.moveTask(x, "2026-12-18", null);
    const c = pushed.at(-1)![0];
    expect([c.entity, c.id, c.fields.remind_date.v, c.fields.remind_time.v]).toEqual(["task", "T9", "2026-12-18", null]);
  });
  it("a task becomes an event in the default calendar, joined by a link without a container", () => {
    const s = mod.store;
    pushed.length = 0;
    const x = s.tasks.find((q) => q.id === "T9")!;
    s.convertTaskToEvent(x);
    const batch = pushed.at(-1)!;
    // all-day now (moved above), and the member has no default alarm for all-day events
    expect(batch.map((c: any) => c.entity)).toEqual(["event", "link"]);
    const [ev, link] = batch;
    expect([ev.calendar_id, ev.fields.start.v, ev.fields.end.v]).toEqual(["C1", "2026-12-18", "2026-12-19"]);
    expect(ev.fields.title.v).toBe("Call");
    expect(link.list_id).toBeUndefined();
    expect(link.calendar_id).toBeUndefined();
    expect(link.fields).toMatchObject({ source_type: { v: "task" }, source_id: { v: "T9" }, target_type: { v: "event" }, target_id: { v: ev.id }, kind: { v: "converted" } });
    expect(s.linksOf("task", "T9")).toEqual([{ linkId: link.id, type: "event", id: ev.id, kind: "converted" }]);
    expect(s.linksOf("event", ev.id).map((l) => l.id)).toEqual(["T9"]);
    expect(s.calSel).toEqual({ id: ev.id, rid: null });
  });
  it("links to records that are gone are left out", () => {
    const s = mod.store;
    s.recs.link.K9 = rec("link", "K9", "K9", { source_type: "task", source_id: "T9", target_type: "event", target_id: "nope", kind: "related" });
    expect(s.linksOf("task", "T9").map((l) => l.id)).not.toContain("nope");
  });
});
