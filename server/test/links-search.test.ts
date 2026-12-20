import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Cleanup } from "../src/jobs/cleanup.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const now = Date.now();
const hl = (o = 0, dev = "aaaa") => `${now + o}.0000.${dev}`;

describe.skipIf(!url)("links between modules and search (D-101, D-095)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const push = (s: Session, changes: any[]) => h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
  const pull = (s: Session, cursor = 0, modules = "tasks,calendar,links") =>
    h.call("GET", `/sync/pull?cursor=${cursor}&modules=${modules}`, undefined, s.access_token);
  const meId = async (s: Session) => (await h.call("GET", "/me", undefined, s.access_token)).body.id as string;
  const linksIn = (body: any) => body.records.filter((r: any) => r.entity === "link");
  const listOf = (id: string) => ({ change_id: uid(), entity: "list", id, list_id: id, fields: { name: f("Úkoly", hl()), position: f("a", hl()) } });
  const task = (list: string, id: string, title = "Zavolat klientovi", notes = "") =>
    ({ change_id: uid(), entity: "task", id, list_id: list, fields: { title: f(title, hl()), notes: f(notes, hl()), position: f("a", hl()) } });
  const calendar = (id: string) => ({ change_id: uid(), entity: "calendar", id, calendar_id: id, fields: { name: f("Práce", hl()), position: f("a", hl()) } });
  const event = (cal: string, id: string, fields: any = {}) => ({
    change_id: uid(), entity: "event", id, calendar_id: cal, fields: {
      uid: f(`${id}@remio`, hl()), title: f("Porada týmu", hl()), start: f("2027-01-05T10:00:00", hl()), start_tz: f("Europe/Prague", hl()),
      end: f("2027-01-05T11:00:00", hl()), end_tz: f("Europe/Prague", hl()), ...fields,
    },
  });
  const link = (id: string, a: [string, string], b: [string, string], kind = "converted", extra: any = {}) => ({
    change_id: uid(), entity: "link", id, fields: {
      source_type: f(a[0], hl()), source_id: f(a[1], hl()), target_type: f(b[0], hl()), target_id: f(b[1], hl()), kind: f(kind, hl()),
    }, ...extra,
  });
  /** A note of the user's own collection, written straight to the database (the notes API needs Yjs). */
  const note = async (s: Session, title: string, text = "") => {
    const me = await meId(s), c = uid(), n = uid();
    await h.pool.query("insert into note_collections (id, owner_id, name, position) values ($1, $2, 'Poznámky', 'a')", [c, me]);
    await h.pool.query("insert into note_members (collection_id, user_id, role) values ($1, $2, 'owner')", [c, me]);
    await h.pool.query("insert into note_nodes (id, collection_id, kind, title, position, created_by) values ($1, $2, 'note', $3, 'a', $4)", [n, c, title, me]);
    await h.pool.query("insert into note_docs (note_id, state, text) values ($1, '\\x00', $2)", [n, text]);
    return { collection: c, id: n };
  };

  it("syncs a link to clients that ask for links and see both ends", async () => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    const l = uid(), t = uid(), c = uid(), e = uid(), ln = uid();
    await push(a, [listOf(l), task(l, t), calendar(c), event(c, e)]);
    expect((await push(a, [link(ln, ["task", t], ["event", e])])).body.results[0]).toEqual({ change_id: expect.any(String), status: "applied" });

    expect(linksIn((await pull(a)).body)).toEqual([expect.objectContaining({
      entity: "link", id: ln,
      fields: expect.objectContaining({ source_type: { v: "task", hlc: expect.any(String) }, kind: { v: "converted", hlc: expect.any(String) }, created_by: expect.anything() }),
    })]);
    expect(linksIn((await pull(a, 0, "tasks,calendar")).body)).toEqual([]); // older clients never get the entity

    // bob sees the task but not the event: no link, and he cannot make one either
    await h.call("POST", `/lists/${l}/members`, { user_id: await meId(b) }, a.access_token);
    const first = (await pull(b)).body;
    expect(linksIn(first)).toEqual([]);
    expect((await push(b, [link(uid(), ["task", t], ["event", e], "related")])).body.results[0].error.code).toBe("forbidden");

    // as Busy he still sees no content of the event, so no link
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(b), role: "busy" }, a.access_token);
    const second = (await pull(b, first.next_cursor)).body;
    expect(linksIn(second)).toEqual([]);
    // with Read the link reaches him from where his cursor stood
    await h.call("PATCH", `/calendars/${c}/members/${await meId(b)}`, { role: "read" }, a.access_token);
    const third = (await pull(b, second.next_cursor)).body;
    expect(linksIn(third).map((r: any) => r.id)).toEqual([ln]);

    // anyone who sees both ends may delete it; the tombstone reaches the others
    expect((await push(b, [{ ...link(ln, ["task", t], ["event", e]), fields: {}, deleted: hl(1000, "bbbb") }])).body.results[0].status).toBe("applied");
    expect(linksIn((await pull(a)).body)[0].deleted).toBe(hl(1000, "bbbb"));
  });

  it("checks the ends of a new link", async () => {
    const a = await h.login("alice");
    const l = uid(), t = uid(), t2 = uid(), n1 = await note(a, "A"), n2 = await note(a, "B");
    await push(a, [listOf(l), task(l, t), task(l, t2)]);
    const code = async (ch: any) => (await push(a, [ch])).body.results[0].error?.code ?? "ok";
    expect(await code(link(uid(), ["task", t], ["task", t]))).toBe("validation");
    expect(await code(link(uid(), ["note", n1.id], ["note", n2.id]))).toBe("validation");
    expect(await code({ ...link(uid(), ["task", t], ["task", t2]), fields: { source_type: f("task", hl()) } })).toBe("validation");
    expect(await code(link(uid(), ["task", t], ["event", uid()]))).toBe("forbidden"); // no such event
    expect(await code(link(uid(), ["task", t], ["note", n1.id], "meeting_notes"))).toBe("ok");
    const dup = await code(link(uid(), ["task", t], ["note", n1.id], "meeting_notes"));
    expect(dup).toBe("conflict");
    const other = await h.login("bob");
    expect((await push(other, [link(uid(), ["task", t], ["note", n1.id], "related")])).body.results[0].error.code).toBe("forbidden");
  });

  it("gives a link to a note only to who may open the note, and sends it when the note is shared", async () => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    const l = uid(), t = uid(), n = await note(a, "Zápis ze schůzky"), ln = uid();
    await push(a, [listOf(l), task(l, t)]);
    await h.call("POST", `/lists/${l}/members`, { user_id: await meId(b) }, a.access_token);
    await push(a, [link(ln, ["task", t], ["note", n.id], "meeting_notes")]);
    const first = (await pull(b)).body;
    expect(linksIn(first)).toEqual([]);
    expect((await h.call("PUT", `/notes/collections/${n.collection}/members/${await meId(b)}`, { role: "viewer" }, a.access_token)).status).toBe(204);
    expect(linksIn((await pull(b, first.next_cursor)).body).map((r: any) => r.id)).toEqual([ln]);
  });

  it("sends a link to the trash when one of its ends is purged", async () => {
    const a = await h.login("alice");
    const l = uid(), t = uid(), c = uid(), e = uid(), ln = uid();
    await push(a, [listOf(l), task(l, t), calendar(c), event(c, e), link(ln, ["task", t], ["event", e])]);
    await push(a, [{ ...task(l, t), fields: {}, deleted: hl(1000) }]);
    await h.pool.query("update tasks set deleted_at = now() - interval '31 days' where id = $1", [t]);
    await new Cleanup(h.db, h.dataDir).run();
    const [row] = (await h.pool.query("select deleted_at, deleted_hlc from links where id = $1", [ln])).rows;
    expect(row.deleted_at).not.toBeNull();
    expect(linksIn((await pull(a)).body)[0].deleted).toBe(row.deleted_hlc);
  });

  it("searches tasks, events and notes, without accents and by prefix", async () => {
    await h.login("root");
    const a = await h.login("alice"), b = await h.login("bob");
    const l = uid(), c = uid(), ownPrivate = uid();
    await push(a, [
      listOf(l), task(l, uid(), "Připravit poradu", "agenda pro tým"), task(l, uid(), "Nákup"),
      calendar(c), event(c, uid()), event(c, uid(), { title: f("Oběd", hl()), location: f("Restaurace u porady", hl()) }),
      event(c, ownPrivate, { title: f("Porada s lékařem", hl()), private: f(true, hl()) }),
    ]);
    await note(a, "Zápis", "Na poradě jsme probrali rozpočet.");

    const r = (await h.call("GET", `/search?q=${encodeURIComponent("porad")}`, undefined, a.access_token)).body;
    expect(r.tasks.map((x: any) => x.title)).toEqual(["Připravit poradu"]);
    // matches in the title first, the own private event included
    expect(r.events.map((x: any) => x.title).slice(0, 2).sort()).toEqual(["Porada s lékařem", "Porada týmu"]);
    expect(r.events[2].title).toBe("Oběd");
    expect(r.events.find((x: any) => x.title === "Oběd").snippet).toContain("Restaurace u porady");
    expect(r.notes.map((x: any) => x.title)).toEqual(["Zápis"]);
    expect((await h.call("GET", `/search?q=tym&modules=tasks`, undefined, a.access_token)).body).toEqual({
      tasks: [expect.objectContaining({ title: "Připravit poradu", snippet: "agenda pro tým", completed: false })],
    });

    // bob: as Busy nothing of the calendar; as Read everything but alice's private event
    await h.call("POST", `/calendars/${c}/members`, { user_id: await meId(b), role: "busy" }, a.access_token);
    expect((await h.call("GET", "/search?q=porada&modules=calendar", undefined, b.access_token)).body.events).toEqual([]);
    await h.call("PATCH", `/calendars/${c}/members/${await meId(b)}`, { role: "read" }, a.access_token);
    const seen = (await h.call("GET", "/search?q=porad&modules=calendar,tasks,notes", undefined, b.access_token)).body;
    expect(seen.events.map((x: any) => x.id)).not.toContain(ownPrivate);
    expect(seen.events).toHaveLength(2);
    expect(seen.tasks).toEqual([]);
    expect(seen.notes).toEqual([]);

    expect((await h.call("GET", "/search?q=%20%21%21", undefined, a.access_token)).body).toEqual({ tasks: [], events: [], notes: [] });
    expect((await h.call("GET", "/search?q=x&modules=mail", undefined, a.access_token)).status).toBe(400);
  });
});
