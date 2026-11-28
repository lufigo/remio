import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { f, setup, uid, url, type Session } from "./helpers.js";

// Simulator: virtual devices with skewed clocks push random edits in random order and interleavings.
// Oracle: per field the op with the highest HLC wins, a delete wins over everything. The server must
// match it exactly (convergence), and a fresh device must pull the same state.

const mulberry = (a: number) => () => {
  a |= 0; a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

class Device {
  counter = 0;
  outbox: any[] = [];
  constructor(public s: Session, public name: string, public skew: number) {}
  hlc() { return `${Date.now() + this.skew}.${String(this.counter++).padStart(4, "0")}.${this.name}`; }
}

describe.skipIf(!url)("sync simulator", () => {
  let h: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { h = await setup(); await h.reset(); });
  afterAll(() => h.close());

  for (const seed of [1, 2, 3, 4, 5]) {
    it(`converges to the oracle (seed ${seed})`, async () => {
      const rnd = mulberry(seed);
      const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
      const owner = await h.login(`sim-${seed}`);
      const listId = uid();
      const mk = async (n: string, skew: number) => new Device(await h.login(`sim-${seed}`), n, skew);
      // three devices of one user (sharing is stage 4), clocks off by up to a minute
      const devs = [await mk("d1", 0), await mk("d2", 45_000), await mk("d3", -45_000)];
      const push = (d: Device, changes: any[]) =>
        h.call("POST", "/sync/push", { device_id: d.s.device_id, changes }, d.s.access_token);

      const t0 = devs[0]!.hlc();
      await push(devs[0]!, [{ change_id: uid(), entity: "list", id: listId, list_id: listId, fields: { name: f("L", t0), position: f("a", t0) } }]);

      const tasks = Array.from({ length: 3 }, () => uid());
      const oracle = new Map<string, { fields: Record<string, { v: unknown; hlc: string }>; deleted: string | null; restored: string | null }>();
      const better = (a: string, b: string) => { // same order as the server
        const p = (s: string) => s.split(".");
        const [aw, ac, ad] = p(a) as [string, string, string], [bw, bc, bd] = p(b) as [string, string, string];
        return Number(aw) - Number(bw) || Number(ac) - Number(bc) || (ad < bd ? -1 : ad > bd ? 1 : 0);
      };
      const record = (id: string, name: string, v: unknown, hlc: string) => {
        const o = oracle.get(id)!;
        if (!o.fields[name] || better(hlc, o.fields[name]!.hlc) > 0) o.fields[name] = { v, hlc };
      };
      for (const id of tasks) {
        const d = devs[0]!, a = d.hlc(), b = d.hlc();
        oracle.set(id, { fields: {}, deleted: null, restored: null });
        record(id, "title", "t", a); record(id, "position", "a", b);
        await push(d, [{ change_id: uid(), entity: "task", id, list_id: listId, fields: { title: f("t", a), position: f("a", b) } }]);
      }

      // random edits, each device queues them locally; delivery order and batching are random
      for (let i = 0; i < 60; i++) {
        const d = pick(devs), id = pick(tasks);
        const hl = d.hlc();
        if (rnd() < 0.05) {
          const o = oracle.get(id)!;
          if (!o.deleted || better(hl, o.deleted) > 0) o.deleted = hl;
          d.outbox.push({ change_id: uid(), entity: "task", id, list_id: listId, fields: {}, deleted: hl });
        } else if (rnd() < 0.08) { // restore from the trash: an independent register, the later of the two decides
          const o = oracle.get(id)!;
          if (!o.restored || better(hl, o.restored) > 0) o.restored = hl;
          d.outbox.push({ change_id: uid(), entity: "task", id, list_id: listId, fields: {}, restored: hl });
        } else {
          const name = pick(["title", "notes", "priority", "flagged"]);
          const v = name === "priority" ? Math.floor(rnd() * 4) : name === "flagged" ? rnd() < 0.5 : `${name}-${i}`;
          record(id, name, v, hl);
          d.outbox.push({ change_id: uid(), entity: "task", id, list_id: listId, fields: { [name]: f(v, hl) } });
        }
        if (rnd() < 0.3) { // a device syncs now, sometimes sending the same batch twice
          const batch = d.outbox.splice(0, d.outbox.length);
          await push(d, batch);
          if (rnd() < 0.3) await push(d, batch);
        }
      }
      for (const d of [...devs].sort(() => rnd() - 0.5)) await push(d, d.outbox.splice(0));

      const state = async (s: Session) => {
        const out = new Map<string, any>();
        let cursor = 0, more = true;
        while (more) {
          const p = (await h.call("GET", `/sync/pull?cursor=${cursor}&limit=7`, undefined, s.access_token)).body;
          for (const r of p.records) if (r.entity === "task") out.set(r.id, r);
          cursor = p.next_cursor; more = p.has_more;
        }
        return out;
      };
      const server = await state(owner);
      for (const id of tasks) {
        const rec = server.get(id), o = oracle.get(id)!;
        expect(rec.deleted).toBe(o.deleted);
        expect(rec.restored).toBe(o.restored);
        expect(rec.fields).toEqual(o.fields);
      }
      // a brand-new device sees the identical state
      const fresh = await state(await h.login(`sim-${seed}`));
      expect([...fresh.values()].map((r) => [r.id, r.fields, r.deleted, r.restored])).toEqual([...server.values()].map((r) => [r.id, r.fields, r.deleted, r.restored]));
    });
  }
});
