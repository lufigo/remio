import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { bySibling, descendsFrom, positionAt, type NNode } from "../src/lib/notes-tree";

const node = (id: string, parent_id: string | null, position: string, kind: NNode["kind"] = "note", collection_id = "C"): NNode =>
  ({ id, collection_id, parent_id, kind, title: id, icon: null, position });

describe("tree helpers", () => {
  it("sorts siblings by position and breaks ties by id", () => {
    expect([node("b", null, "a1"), node("c", null, "a0"), node("a", null, "a1")].sort(bySibling).map((n) => n.id)).toEqual(["c", "a", "b"]);
  });
  it("knows what lies below a node, the node itself included", () => {
    const all = [node("f", null, "a0", "folder"), node("g", "f", "a0", "folder"), node("n", "g", "a0"), node("x", null, "a1")];
    expect(descendsFrom(all, "n", "f")).toBe(true);
    expect(descendsFrom(all, "f", "f")).toBe(true);
    expect(descendsFrom(all, "x", "f")).toBe(false);
    expect(descendsFrom(all, null, "f")).toBe(false); // top level is below nothing
  });
  it("finds a key between neighbours, at both ends, and survives equal keys", () => {
    const sib = [{ position: "a0" }, { position: "a1" }];
    expect(positionAt([], 0)).toBe("a0");
    expect(positionAt(sib, 0) < "a0").toBe(true);
    expect(positionAt(sib, 1) > "a0" && positionAt(sib, 1) < "a1").toBe(true);
    expect(positionAt(sib, 2) > "a1").toBe(true);
    expect(() => positionAt([{ position: "a0" }, { position: "a0" }], 1)).not.toThrow();
  });
});

let mod: typeof import("../src/lib/store.svelte");
let notes: typeof import("../src/lib/notes.svelte").notes;
const calls: { url: string; method: string; body: any }[] = [];
let tree = { collections: [] as any[], nodes: [] as any[] };
let offline = false;

beforeAll(async () => {
  const mem = new Map<string, string>();
  vi.stubGlobal("location", { hash: "" });
  vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
  vi.stubGlobal("navigator", { language: "en" });
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string; method?: string }) => {
    if (offline) throw new TypeError("Failed to fetch");
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : undefined });
    const json = url.endsWith("/notes/tree") ? tree : url.endsWith("/notes/trash") ? { collections: [], nodes: [] } : null;
    return { ok: true, status: json ? 200 : 204, json: async () => json };
  });
  mod = await import("../src/lib/store.svelte");
  ({ notes } = await import("../src/lib/notes.svelte"));
  mod.store.me = { id: "u1", display_name: "U", role: "user", device_id: "d1", prefs: { locale: "en", all_day_time: "09:00", notify_assigned: true }, email: null, has_password: false, oidc: true };
});
afterEach(() => { calls.length = 0; vi.useRealTimers(); });

const coll = { id: "C", name: "Docs", color: "#0a84ff", icon: null, position: "a0", role: "owner" };
const reload = async (nodes: NNode[]) => { tree = { collections: [coll], nodes }; await notes.load(); calls.length = 0; };
const sent = () => calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.url.replace("/api/v1", "")}`);

describe("notes routes", () => {
  it("parses the notes hashes", () => {
    expect(mod.parseHash("#/notes")).toEqual({ kind: "notes", id: null });
    expect(mod.parseHash("#/notes/abc-1")).toEqual({ kind: "notes", id: "abc-1" });
    expect(mod.parseHash("#/notes/trash")).toEqual({ kind: "notes-trash" });
    expect(mod.parseHash("#/notes/mentions")).toEqual({ kind: "notes-mentions" });
    expect(mod.parseHash("#/notes/a/b")).toEqual({ kind: "smart", smart: "today" });
  });
});

describe("notes store", () => {
  it("creates a note after its siblings and opens it, a folder in rename mode", async () => {
    await reload([node("f", null, "a0", "folder"), node("n", "f", "a0")]);
    notes.createNode("C", "f", "note");
    const made = notes.kids("C", "f");
    expect(made.map((x) => x.id)).toContain("n");
    expect(made.at(-1)!.position > "a0").toBe(true);
    expect(location.hash).toMatch(/^#\/notes\/.+/); // go() sets the hash, the view follows on hashchange
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/notes/nodes", body: { collection_id: "C", parent_id: "f", kind: "note", title: "" } });
    notes.createNode("C", null, "folder");
    expect(notes.renaming).toBe(notes.kids("C", null).at(-1)!.id);
  });

  it("moves a note into a folder with one request and refuses to put a folder into itself", async () => {
    await reload([node("f", null, "a0", "folder"), node("g", "f", "a0", "folder"), node("n", null, "a1")]);
    notes.move("n", "C", "g", 0);
    expect(notes.node("n")).toMatchObject({ parent_id: "g" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PATCH", url: "/api/v1/notes/nodes/n", body: { parent_id: "g" } });
    calls.length = 0;
    notes.move("f", "C", "g", 0);
    notes.move("f", "C", "f", 0);
    expect(calls).toHaveLength(0);
    expect(notes.node("f")!.parent_id).toBeNull();
  });

  it("carries a subtree along when it changes collection", async () => {
    await reload([node("f", null, "a0", "folder"), node("n", "f", "a0")]);
    notes.move("f", "D", null, 0);
    expect(notes.node("n")!.collection_id).toBe("D");
    expect(calls[0]!.body).toMatchObject({ collection_id: "D", parent_id: null });
  });

  it("deletes without asking, offers Undo, and Undo restores", async () => {
    await reload([node("f", null, "a0", "folder"), node("n", "f", "a0"), node("x", null, "a1")]);
    notes.removeNode(notes.node("f")!);
    expect(notes.nodes.map((x) => x.id)).toEqual(["x"]); // the folder takes what is inside along
    expect(sent()).toEqual(["DELETE /notes/nodes/f"]);
    expect(mod.store.toastAction?.label).toBe("Undo");
    tree = { collections: [coll], nodes: [node("f", null, "a0", "folder"), node("n", "f", "a0"), node("x", null, "a1")] };
    mod.store.toastAction!.run();
    await vi.waitFor(() => expect(notes.nodes).toHaveLength(3));
    expect(sent()).toContain("POST /notes/nodes/f/restore");
  });

  it("saves a typed title once after a pause and keeps it through a reload meanwhile", async () => {
    await reload([node("n", null, "a0")]);
    vi.useFakeTimers();
    notes.setTitle("n", "H"); notes.setTitle("n", "Hel"); notes.setTitle("n", "Hello");
    tree = { collections: [coll], nodes: [node("n", null, "a0")] }; // the server still has the old title
    await notes.load();
    expect(notes.node("n")!.title).toBe("Hello");
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    vi.advanceTimersByTime(600);
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ title: "Hello" }]);
  });

  it("steps one place with the keyboard and stops at the ends", async () => {
    await reload([node("a", null, "a0"), node("b", null, "a1"), node("c", null, "a2")]);
    notes.nudge(notes.node("c")!, 1);
    expect(calls).toHaveLength(0);
    notes.nudge(notes.node("c")!, -1);
    expect(notes.kids("C", null).map((x) => x.id)).toEqual(["a", "c", "b"]);
  });
});

describe("slash menu", () => {
  it("filters blocks by label or keyword and lists everything for a bare slash", async () => {
    const { matchCommands, COMMANDS } = await import("../src/components/notes/extensions");
    expect(matchCommands("")).toHaveLength(COMMANDS.length);
    expect(matchCommands("tab").map((x) => x.id)).toEqual(["table"]);
    expect(matchCommands("TODO").map((x) => x.id)).toEqual(["tasks"]);
    expect(matchCommands("nadpis").map((x) => x.id)).toEqual(["h1", "h2", "h3"]);
    expect(matchCommands("zzz")).toEqual([]);
  });
});

describe("file blocks", () => {
  it("offers image and file in the slash menu", async () => {
    const { matchCommands } = await import("../src/components/notes/extensions");
    expect(matchCommands("obraz").map((x) => x.id)).toEqual(["image"]);
    expect(matchCommands("file").map((x) => x.id)).toEqual(["file"]);
  });
  it("rejects empty and oversized files before any request", async () => {
    const { uploadFile } = await import("../src/components/notes/files");
    calls.length = 0;
    expect(await uploadFile("n", new File([], "e.txt"))).toBeNull();
    expect(await uploadFile("n", { size: 26 * 1024 * 1024, name: "big" } as File)).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe("notes sharing", () => {
  const sharedNote = { id: "s1", title: "Shared", icon: null, role: "viewer" as const, shared_by: "Alice", updated_at: "" };
  it("loads shared notes and derives what may be done: collection roles and single shares differ", async () => {
    tree = { collections: [{ ...coll, role: "viewer" }], nodes: [node("n", null, "a0")], shared: [sharedNote] } as any;
    await notes.load();
    mod.store.view = { kind: "notes", id: "n" };
    expect(notes.access).toEqual({ edit: false, tree: false }); // viewer of the collection
    tree = { collections: [{ ...coll, role: "editor" }], nodes: [node("n", null, "a0")], shared: [] } as any;
    await notes.load();
    expect(notes.access).toEqual({ edit: true, tree: true });
    mod.store.view = { kind: "notes", id: "s1" };
    tree = { collections: [], nodes: [], shared: [{ ...sharedNote, role: "editor" }] } as any;
    await notes.load();
    expect(notes.currentShared?.title).toBe("Shared");
    expect(notes.access).toEqual({ edit: true, tree: false }); // may write the text, not rename or delete
    mod.store.view = { kind: "notes", id: null };
  });

  it("adds, changes and removes people through the right endpoint for a collection and for a note", async () => {
    tree = { collections: [coll], nodes: [node("n", null, "a0")], shared: [] } as any;
    await notes.load(); calls.length = 0;
    notes.openShare({ kind: "collection", id: "C" });
    await notes.setPerson("u2", "editor");
    await notes.removePerson("u2");
    notes.openShare({ kind: "note", id: "n" });
    await notes.setPerson("u3", "viewer");
    expect(sent()).toEqual(["PUT /notes/collections/C/members/u2", "DELETE /notes/collections/C/members/u2", "PUT /notes/nodes/n/shares/u3"]);
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ role: "editor" });
    notes.closeShare();
    expect(notes.shareTarget).toBeNull();
  });

  it("leaves a collection as the current user", async () => {
    tree = { collections: [{ ...coll, role: "editor" }], nodes: [], shared: [] } as any;
    await notes.load(); calls.length = 0;
    await notes.leave({ kind: "collection", id: "C" });
    expect(sent()).toEqual(["DELETE /notes/collections/C/members/u1"]);
  });

  it("changes the color and icon of a collection at once and tells the server", async () => {
    tree = { collections: [coll], nodes: [], shared: [] } as any;
    await notes.load(); calls.length = 0;
    notes.setCollectionStyle(notes.collections[0]!, { color: "#34c759" });
    notes.setCollectionStyle(notes.collections[0]!, { icon: "rocket" });
    expect(notes.collections[0]).toMatchObject({ color: "#34c759", icon: "rocket" });
    await Promise.resolve();
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ color: "#34c759" }, { icon: "rocket" }]);
  });

  it("takes a tree change back when it cannot reach the server", async () => {
    await reload([node("f", null, "a0", "folder"), node("n", null, "a1"), node("x", null, "a2")]);
    offline = true;
    onTestFinished(() => { offline = false; });
    notes.move("n", "C", "f", 0);
    notes.setNodeStyle(notes.node("f")!, { color: "#ff3b30" });
    notes.removeNode(notes.node("x")!);
    // shown at once
    expect(notes.node("n")!.parent_id).toBe("f");
    expect(notes.node("f")!.color).toBe("#ff3b30");
    expect(notes.node("x")).toBeNull();
    // and taken back when the requests fail
    await vi.waitFor(() => expect(notes.node("x")).toBeTruthy());
    expect(notes.node("n")!.parent_id).toBeNull();
    expect(notes.node("f")!.color ?? null).toBeNull();
  });

  it("marks a template at once, and makes a note from it at the end of the folder asked for, then opens it", async () => {
    await reload([node("tpl", null, "a0"), node("f", null, "a1", "folder"), node("old", "f", "a0")]);
    notes.setTemplate(notes.node("tpl")!, true);
    expect(notes.node("tpl")!.template).toBe(true);
    await Promise.resolve();
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([["PATCH", "/api/v1/notes/nodes/tpl", { template: true }]]);
    calls.length = 0;
    await notes.fromTemplate("tpl", "f");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/v1/notes/nodes/tpl/instantiate");
    expect(post.body).toMatchObject({ parent_id: "f" });
    expect(post.body.position > "a0").toBe(true);
    expect(location.hash).toBe(`#/notes/${post.body.id}`);
  });
});

describe("embedded pages", () => {
  it("accepts only https addresses of real host names", async () => {
    const { embedUrl } = await import("../src/lib/embed");
    expect(embedUrl("https://www.youtube.com/embed/x")).toBe("https://www.youtube.com/embed/x");
    for (const bad of ["http://example.com", "javascript:alert(1)", "https://localhost/", "https://intranet/", "https://10.0.0.1/", "https://[::1]/", "https://a:b@example.com/", "https://nas.local/", "https://x.internal/", "", "nonsense", 5]) expect(embedUrl(bad)).toBeNull();
  });
});

describe("search highlight", () => {
  it("matches the start of words, ignoring case and diacritics", async () => {
    const { matches, highlight } = await import("../src/lib/highlight");
    expect(matches("Plán vydání 0.2", "plan vyd")).toBe(true);
    expect(matches("Plán vydání", "dání")).toBe(false); // the middle of a word does not count
    expect(matches("Plán vydání", "plan xyz")).toBe(false);
    expect(highlight("Plán vydání 0.2", "plan vyd")).toEqual([
      { text: "Plán", mark: true }, { text: " ", mark: false }, { text: "vyd", mark: true }, { text: "ání 0.2", mark: false },
    ]);
    expect(highlight("nic", "")).toEqual([{ text: "nic", mark: false }]);
  });
});
