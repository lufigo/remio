import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/db/index.js";
import { pull } from "../src/modules/sync/engine.js";
import { f, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;

// Runs `write` once, right after the first query matching `after` on this pool, before the next one starts.
let hook: { after: RegExp; write: () => Promise<void> } | undefined;
class HookedClient extends pg.Client {
  override query(...args: any[]): any {
    const cb = typeof args.at(-1) === "function" ? args.pop() : undefined;
    const text: string = typeof args[0] === "string" ? args[0] : args[0].text;
    const run = (super.query as any).apply(this, args).then(async (res: unknown) => {
      if (hook?.after.test(text)) {
        const { write } = hook;
        hook = undefined;
        await write();
      }
      return res;
    });
    if (!cb) return run;
    run.then((res: unknown) => cb(undefined, res), cb);
  }
}

describe.skipIf(!url)("pull reads one snapshot", () => {
  let pool: pg.Pool;
  beforeAll(async () => { h = await setup(); pool = new pg.Pool({ connectionString: url, Client: HookedClient }); });
  beforeEach(async () => { hook = undefined; await h.reset(); });
  afterAll(async () => { await pool.end(); await h.close(); });

  const userId = async () => (await h.pool.query("select id from users")).rows[0].id as string;
  const maxSeq = async () => Number((await h.pool.query("select last_value from change_seq")).rows[0].last_value);

  /** A pull with `write` committed in the middle, followed by one from its cursor: the ids the client ends up with. */
  async function syncAround(s: Session, after: RegExp, write: () => Promise<void>) {
    const user = await userId();
    const cursor = await maxSeq();
    const db = createDb(pool);
    hook = { after, write };
    const first = await pull(db, user, cursor, 500, ["tasks", "calendar"]);
    expect(hook, "the write did not run").toBeUndefined();
    const second = await pull(db, user, first.next_cursor, 500, ["tasks", "calendar"]);
    return [...first.records, ...second.records].map((r: any) => `${r.entity}:${r.id}`);
  }

  const push = async (s: Session, changes: any[]) => {
    const r = await h.call("POST", "/sync/push", { device_id: s.device_id, changes }, s.access_token);
    expect(r.body.results.map((x: any) => x.status)).toEqual(changes.map(() => "applied"));
  };

  it("does not skip a calendar made while the pull runs", async () => {
    const a = await h.login("alice");
    let calendar = "";
    const got = await syncAround(a, /from "calendar_members" where \("calendar_members"\."seq" >/, async () => {
      const r = await h.call("POST", "/calendars/holidays", { region: "CZ" }, a.access_token);
      expect(r.status).toBe(201);
      calendar = r.body.calendar_id;
    });
    const events = (await h.pool.query("select id from events where calendar_id = $1", [calendar])).rows;
    expect(got).toContain(`calendar:${calendar}`);
    expect(got.filter((x) => x.startsWith("calendar_member:"))).toHaveLength(1);
    expect(got.filter((x) => x.startsWith("event:"))).toHaveLength(events.length);
  });

  it("does not skip a list made while the pull runs", async () => {
    const a = await h.login("alice");
    const list = uid(), task = uid();
    const hlc = `${Date.now()}.0000.aaaa`;
    const got = await syncAround(a, /from "list_members" where \("list_members"\."seq" >/, () => push(a, [
      { change_id: uid(), entity: "list", id: list, list_id: list, fields: { name: f("Nákup", hlc), position: f("a", hlc) } },
      { change_id: uid(), entity: "task", id: task, list_id: list, fields: { title: f("Mléko", hlc), position: f("a", hlc) } },
    ]));
    expect(got).toContain(`list:${list}`);
    expect(got).toContain(`task:${task}`);
  });
});
