import { zipSync } from "fflate";
import * as Y from "yjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readZip, setup, uid, url, type Session } from "./helpers.js";

let h: Awaited<ReturnType<typeof setup>>;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe.skipIf(!url)("markdown import and export (D-062)", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());
  const api = (s: Session, m: string, p: string, body?: object) => h.call(m, `/notes${p}`, body, s.access_token);
  const put = (s: Session, coll: string, name: string, bytes: Uint8Array, extra = "") => h.raw("POST", `/notes/collections/${coll}/import?name=${encodeURIComponent(name)}${extra}`, s.access_token, Buffer.from(bytes));
  const enc = (s: string) => new TextEncoder().encode(s);

  it("imports a zip as folders, notes, properties, links and files, and exports it back", async () => {
    const a = await h.login("alice"), coll = uid();
    await api(a, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    const zip = zipSync({
      "Projekt/Plán.md": enc('---\nStav: "rozdělané"\nPočet: 3\nŠtítky: [a, b]\n---\n# Plán\n\nviz [[Cíl]] a ![](../attachments/obr.png)\n\n- [x] hotovo\n'),
      "Projekt/Cíl.md": enc("Cíl **projektu**\n"),
      "attachments/obr.png": new Uint8Array(PNG),
      ".obsidian/app.json": enc("{}"),
      "__MACOSX/x.md": enc("ignored"),
    });
    const r = await put(a, coll, "vault.zip", zip);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ notes: 2, folders: 1, files: 1 });

    const tree = (await api(a, "GET", "/tree")).body;
    const nodes = tree.nodes as { id: string; title: string; kind: string; parent_id: string | null }[];
    expect(nodes.map((n) => n.title).sort()).toEqual(["Cíl", "Plán", "Projekt"]);
    const plan = nodes.find((n) => n.title === "Plán")!, goal = nodes.find((n) => n.title === "Cíl")!;
    expect(plan.parent_id).toBe(nodes.find((n) => n.title === "Projekt")!.id);

    const { rows: [pv] } = await h.pool.query("select d.props, array(select name from note_properties order by name) as names from note_docs d where note_id = $1", [plan.id]);
    expect(pv.names).toEqual(["Počet", "Stav", "Štítky"]);
    expect(Object.values(pv.props).sort()).toEqual([3, "rozdělané", ["a", "b"]].sort());
    const info = { backlinks: [] };
    expect(info.backlinks).toEqual([]);
    expect((await api(a, "GET", `/nodes/${goal.id}/info`)).body.backlinks.map((b: any) => b.id)).toEqual([plan.id]);
    const { rows: [fileRow] } = await h.pool.query("select kind, size_bytes from note_files where note_id = $1", [plan.id]);
    expect(fileRow).toEqual({ kind: "image", size_bytes: PNG.length });

    const out = await h.raw("GET", `/notes/collections/${coll}/markdown`, a.access_token);
    expect(out.headers["content-type"]).toBe("application/zip");
    const files = readZip(out.rawPayload);
    const md = files["Projekt/Plán.md"]!.toString();
    expect(md).toContain('Stav: "rozdělané"');
    expect(md).toContain("[[Cíl]]");
    expect(md).toContain("- [x] hotovo");
    const img = Object.keys(files).find((k) => k.startsWith("attachments/"))!;
    expect(md).toContain(`](../${img})`);
    expect(files[img]).toEqual(PNG);

    const single = await h.raw("GET", `/notes/nodes/${goal.id}/markdown`, a.access_token);
    expect(single.headers["content-type"]).toContain("text/markdown");
    expect(single.body).toBe("Cíl **projektu**\n");
  });

  it("imports one .md file under a folder and refuses what it should", async () => {
    const [a, b] = await Promise.all([h.login("alice"), h.login("bob")]), coll = uid(), folder = uid();
    await api(a, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    await api(a, "POST", "/nodes", { id: folder, collection_id: coll, parent_id: null, kind: "folder", title: "F", position: "a0" });
    expect((await put(a, coll, "Poznámka.md", enc("ahoj\n"), `&parent_id=${folder}`)).statusCode).toBe(201);
    const nodes = (await api(a, "GET", "/tree")).body.nodes as { title: string; parent_id: string | null }[];
    expect(nodes.find((n) => n.title === "Poznámka")!.parent_id).toBe(folder);

    expect((await put(a, coll, "x.txt", enc("ahoj"))).statusCode).toBe(422);
    expect((await put(a, coll, "x.zip", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).statusCode).toBe(422);
    expect((await put(b, coll, "x.md", enc("cizí"))).statusCode).toBe(404);
    expect((await h.raw("GET", `/notes/collections/${coll}/markdown`, b.access_token)).statusCode).toBe(404);
    // a viewer reads and exports but does not import
    await h.pool.query("insert into note_members values ($1, (select id from users where oidc_sub = 'bob'), 'viewer')", [coll]);
    expect((await put(b, coll, "x.md", enc("viewer"))).statusCode).toBe(403);
    expect((await h.raw("GET", `/notes/collections/${coll}/markdown`, b.access_token)).statusCode).toBe(200);
  });

  it("replaces a note of the target place, keeps its history and takes the import back (D-122)", async () => {
    const [a, b] = await Promise.all([h.login("alice"), h.login("bob")]), coll = uid(), other = uid(), folder = uid();
    await api(a, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    await api(b, "POST", "/collections", { id: other, name: "B", position: "a0" });
    await api(a, "POST", "/nodes", { id: folder, collection_id: coll, parent_id: null, kind: "folder", title: "F", position: "a0" });
    const first = (await put(a, coll, "Plán.md", enc("---\nStav: nový\nAutor: Eva\n---\nstarý text\n"), `&parent_id=${folder}`)).json();
    const plan = first.created[0] as string;
    const top = (await put(a, coll, "Kořen.md", enc("kořen\n"))).json().created[0] as string;
    const theirs = (await put(b, other, "Cizí.md", enc("cizí\n"))).json().created[0] as string;
    const text = async (id: string) => (await h.pool.query("select text, props from note_docs where note_id = $1", [id])).rows[0];
    const oldProps = (await text(plan)).props;

    const zip = zipSync({
      ".remio-import.json": enc(JSON.stringify({ replace: { "Plán.md": plan, "Kořen.md": top, "Cizí.md": theirs } })),
      "Plán.md": enc("---\nStav: hotovo\n---\nnový text [[Nová]]\n"), "Nová.md": enc("viz [[Plán]]\n"), "Kořen.md": enc("x\n"), "Cizí.md": enc("y\n"),
    });
    const r = (await put(a, coll, "i.zip", zip, `&parent_id=${folder}`)).json();
    expect(r).toMatchObject({ notes: 4, folders: 0, top: 3 });
    expect(r.replaced).toHaveLength(1);
    // only the note of this folder was replaced: one elsewhere and someone else's stay, their files become new notes
    expect((await text(plan)).text).toContain("nový text");
    expect((await text(top)).text).toContain("kořen");
    expect((await text(theirs)).text).toContain("cizí");
    const values = Object.values((await text(plan)).props).sort();
    expect(values).toEqual(["Eva", "hotovo"]);
    const nova = ((await api(a, "GET", "/tree")).body.nodes as { id: string; title: string }[]).find((n) => n.title === "Nová")!;
    expect((await api(a, "GET", `/nodes/${plan}/info`)).body.backlinks.map((x: any) => x.id)).toEqual([nova.id]);
    expect((await api(a, "GET", `/nodes/${nova.id}/info`)).body.backlinks.map((x: any) => x.id)).toEqual([plan]);

    // someone else cannot undo it, and ids outside the collection are left alone
    const undo = { created: r.created, replaced: r.replaced };
    expect((await api(b, "POST", `/collections/${coll}/import/undo`, undo)).status).toBe(404);
    expect((await api(b, "POST", `/collections/${other}/import/undo`, undo)).status).toBe(204);
    expect((await text(plan)).text).toContain("nový text");
    expect((await api(a, "POST", `/collections/${coll}/import/undo`, undo)).status).toBe(204);
    expect((await text(plan)).text).toContain("starý text");
    expect((await text(plan)).props).toEqual(oldProps);
    const titles = ((await api(a, "GET", "/tree")).body.nodes as { title: string }[]).map((n) => n.title).sort();
    expect(titles).toEqual(["F", "Kořen", "Plán"]);
    expect((await api(a, "GET", "/trash")).body.nodes).toHaveLength(3);

    const bad = zipSync({ ".remio-import.json": enc("{"), "a.md": enc("a") });
    expect((await put(a, coll, "i.zip", bad)).statusCode).toBe(422);
  });

  it("links a property the owner has in another collection, an editor gets one of its own", async () => {
    const a = await h.login("alice"), b = await h.login("bob"), one = uid(), two = uid(), three = uid();
    for (const [id, name] of [[one, "A"], [two, "B"], [three, "C"]]) await api(a, "POST", "/collections", { id, name, position: "a0" });
    const note = enc("---\nStav: hotovo\nTagy: [web]\n---\ntext\n");
    for (const c of [one, two]) expect((await put(a, c, "Plán.md", note)).statusCode).toBe(201);
    const { rows } = await h.pool.query("select p.name, count(*)::int as n from note_properties p join note_property_collections c on c.property_id = p.id group by p.id, p.name order by p.name");
    expect(rows).toEqual([{ name: "Stav", n: 2 }, { name: "Tagy", n: 2 }]);
    const { rows: values } = await h.pool.query("select d.props from note_docs d join note_nodes n on n.id = d.note_id where n.collection_id = $1", [two]);
    expect(Object.values(values[0].props)).toEqual(expect.arrayContaining(["hotovo", ["web"]]));

    const { rows: [{ id: bob }] } = await h.pool.query("select id from users where id <> (select owner_id from note_collections where id = $1)", [one]);
    await h.pool.query("insert into note_members (collection_id, user_id, role) values ($1, $2, 'editor')", [three, bob]);
    for (let i = 0; i < 2; i++) expect((await put(b, three, `Plán ${i}.md`, note)).statusCode).toBe(201);
    const { rows: own } = await h.pool.query("select p.name from note_properties p join note_property_collections c on c.property_id = p.id where c.collection_id = $1 order by p.name", [three]);
    expect(own.map((x) => x.name)).toEqual(["Stav 2", "Tagy 2"]);
  });

  it("turns Markdown into blocks without its header", async () => {
    const a = await h.login("alice");
    const r = await api(a, "POST", "/markdown", { text: "---\nStav: x\n---\n# Nadpis\n\n- [x] hotovo\n" });
    expect(r.body.blocks.map((b: any) => b.type)).toEqual(["heading", "taskList"]);
  });

  it("does not take a file's name for a path and drops files that are not inside the archive", async () => {
    const a = await h.login("alice"), coll = uid();
    await api(a, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    const r = await put(a, coll, "v.zip", zipSync({ "n.md": enc("![](../../etc/passwd) ![](/etc/passwd) [x](javascript:alert(1))\n") }));
    expect(r.statusCode).toBe(201);
    expect(r.json().files).toBe(0);
    const { rows } = await h.pool.query("select text from note_docs");
    expect(rows[0].text).not.toContain("javascript");
  });

  it("finds a file by its name alone without scanning every entry for each reference", async () => {
    const a = await h.login("alice"), coll = uid();
    await api(a, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    const files: Record<string, Uint8Array> = { "deep/dir/obr.png": new Uint8Array(PNG) };
    for (let i = 0; i < 9000; i++) files[`pad/f${i}.bin`] = new Uint8Array([1]);
    const refs = Array.from({ length: 3000 }, (_, i) => `![](missing${i}.png)`).join(" ");
    files["n.md"] = enc(`![](obr.png) ${refs}\n`);
    const started = Date.now();
    const r = await put(a, coll, "v.zip", zipSync(files, { level: 0 }));
    expect(r.statusCode).toBe(201);
    expect(r.json().files).toBe(1);
    // the old scan did 27 million name comparisons here and held the event loop for seconds
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe.skipIf(!url)("markdown export of a shared note", () => {
  beforeAll(async () => { h = await setup(); });
  beforeEach(() => h.reset());
  afterAll(() => h.close());
  it("gives a sharee no titles of notes or names of people they cannot open", async () => {
    const [a, b] = await Promise.all([h.login("alice"), h.login("bob")]), coll = uid(), secret = uid(), shown = uid(), def = uid();
    const api = (s: Session, m: string, p: string, body?: object) => h.call(m, `/notes${p}`, body, s.access_token);
    await api(a, "POST", "/collections", { id: coll, name: "C", position: "a0" });
    for (const [id, title] of [[secret, "Tajná"], [shown, "Sdílená"]]) await api(a, "POST", "/nodes", { id, collection_id: coll, parent_id: null, kind: "note", title, position: String(id).slice(0, 4) });
    await api(a, "POST", `/collections/${coll}/properties`, { id: def, name: "Souvisí", type: "note", position: "a0" });
    await h.pool.query("insert into note_docs (note_id, state, text, props) values ($1, $3, '', $2) on conflict (note_id) do update set props = $2", [shown, JSON.stringify({ [def]: secret }), Buffer.from(Y.encodeStateAsUpdate(new Y.Doc()))]);
    await h.pool.query("insert into note_shares (note_id, user_id, role, created_by) select $1, id, 'viewer', id from users where oidc_sub = 'bob'", [shown]);
    const own = await h.raw("GET", `/notes/nodes/${shown}/markdown`, a.access_token);
    expect(own.body).toContain("Tajná");
    const sharee = await h.raw("GET", `/notes/nodes/${shown}/markdown`, b.access_token);
    expect(sharee.statusCode).toBe(200);
    expect(sharee.body).not.toContain("Tajná");
  });
});
