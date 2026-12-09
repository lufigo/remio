import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sweepOrphans } from "../src/jobs/cleanup.js";
import { sniffImage } from "../src/modules/notes/files.js";
import { setup, uid, url, type Session } from "./helpers.js";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("rest")]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe("sniffImage", () => {
  it("knows the four raster formats by their first bytes and nothing else", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(Buffer.from("GIF89a..."))).toBe("image/gif");
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(SVG)).toBeNull();
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WAVEfmt "))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

let h: Awaited<ReturnType<typeof setup>>;
describe.skipIf(!url)("note files", () => {
  beforeAll(async () => { h = await setup({ config: { MAX_ATTACHMENT_BYTES: 1000 } }); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  const api = (s: Session, method: string, p: string, body?: object) => h.call(method, `/notes${p}`, body, s.access_token);
  async function note(s: Session) {
    const c = uid(), n = uid();
    await api(s, "POST", "/collections", { id: c, name: "C", position: "a0" });
    await api(s, "POST", "/nodes", { id: n, collection_id: c, parent_id: null, kind: "note", title: "N", position: "a0" });
    return { c, n };
  }
  const upload = (s: Session, n: string, name: string, data: Buffer) => h.raw("POST", `/notes/nodes/${n}/files?name=${encodeURIComponent(name)}`, s.access_token, data);

  it("stores an image by its bytes, whatever the name claims, and serves it inline with its real type", async () => {
    const a = await h.login("alice");
    const { n } = await note(a);
    const up = await upload(a, n, "x.txt", PNG);
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject({ name: "x.txt", kind: "image", size: PNG.length });
    const get = await h.raw("GET", `/notes/files/${up.json().id}`, a.access_token);
    expect(get.headers["content-type"]).toBe("image/png");
    expect(get.headers["content-disposition"]).toMatch(/^inline/);
    expect(get.headers["content-security-policy"]).toContain("sandbox");
    expect(get.rawPayload.equals(PNG)).toBe(true);
  });

  it("never treats SVG as an image: it is a download, served as opaque bytes", async () => {
    const a = await h.login("alice");
    const { n } = await note(a);
    const up = await upload(a, n, "evil.svg", SVG);
    expect(up.json().kind).toBe("file");
    const get = await h.raw("GET", `/notes/files/${up.json().id}`, a.access_token);
    expect(get.headers["content-type"]).toBe("application/octet-stream");
    expect(get.headers["content-disposition"]).toMatch(/^attachment/);
  });

  it("gives strangers 404, viewers read-only, and refuses empty, oversized and trashed uploads", async () => {
    const a = await h.login("alice"), b = await h.login("bob");
    const { c, n } = await note(a);
    const id = (await upload(a, n, "p.png", PNG)).json().id;
    expect((await upload(b, n, "p.png", PNG)).statusCode).toBe(404);
    expect((await h.raw("GET", `/notes/files/${id}`, b.access_token)).statusCode).toBe(404);
    const bob = (await h.call("GET", "/me", undefined, b.access_token)).body.id;
    await h.pool.query("insert into note_members values ($1, $2, 'viewer')", [c, bob]);
    expect((await h.raw("GET", `/notes/files/${id}`, b.access_token)).statusCode).toBe(200);
    expect((await upload(b, n, "p.png", PNG)).statusCode).toBe(403);
    expect((await upload(a, n, "e.bin", Buffer.alloc(0))).statusCode).toBe(422);
    const base = await h.listen(); // a real connection: inject cannot show a dropped upload
    const big = await fetch(`${base}/notes/nodes/${n}/files?name=big.bin`, { method: "POST", body: Buffer.alloc(5000, 1), headers: { authorization: `Bearer ${a.access_token}`, "content-type": "application/octet-stream" } }).catch(() => ({ status: 413 }));
    expect(big.status).toBe(413);
    expect((await h.pool.query("select 1 from note_files where name = 'big.bin'")).rowCount).toBe(0);
    await api(a, "DELETE", `/nodes/${n}`);
    expect((await h.raw("GET", `/notes/files/${id}`, a.access_token)).statusCode).toBe(404);
    expect((await upload(a, n, "p.png", PNG)).statusCode).toBe(409);
  });

  it("keeps note files in the orphan sweep and removes them once their note is gone", async () => {
    const a = await h.login("alice");
    const { n } = await note(a);
    const id = (await upload(a, n, "p.png", PNG)).json().id;
    const file = path.join(h.dataDir, "attachments", "notes", id);
    const later = new Date(Date.now() + 2 * 86_400_000);
    await sweepOrphans(h.db, path.join(h.dataDir, "attachments"), later); // leftovers of earlier tests go first
    expect(existsSync(file)).toBe(true); // known to note_files, so it stays
    await h.pool.query("delete from note_nodes where id = $1", [n]); // what the 30-day purge does (cascade drops the row)
    expect(await sweepOrphans(h.db, path.join(h.dataDir, "attachments"), later)).toBe(1);
    expect(existsSync(file)).toBe(false);
  });
});
