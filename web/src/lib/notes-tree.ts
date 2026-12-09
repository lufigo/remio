// Pure helpers for the notes tree (collections > folders > notes), see docs/NOTES.md.
export type NCollection = { id: string; name: string; color: string; icon: string; position: number; role: "owner" | "editor" | "viewer" };
export type NNode = { id: string; collection_id: string; parent_id: string | null; kind: "folder" | "note"; name: string; icon: string | null; position: number };

export const childrenOf = (nodes: NNode[], collectionId: string, parentId: string | null) =>
  nodes.filter((n) => n.collection_id === collectionId && n.parent_id === parentId)
    .sort((a, b) => (a.kind === b.kind ? a.position - b.position || a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1)); // folders first

/** Folders from the top down to the node itself, for the breadcrumb. */
export function pathOf(nodes: NNode[], id: string): NNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: NNode[] = [];
  for (let n = byId.get(id), guard = 0; n && guard < 100; n = n.parent_id ? byId.get(n.parent_id) : undefined, guard++) out.unshift(n);
  return out;
}

/** True when `target` is `id` itself or lies below it: a folder may not be dropped there. */
export function isInside(nodes: NNode[], id: string, target: string): boolean {
  return pathOf(nodes, target).some((n) => n.id === id);
}

/** Splits a typed query into the words the server matches by prefix, and marks them in a text (accent-insensitive). */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const words = [...new Set(fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
  const f = fold(text);
  if (!words.length || f.length !== text.length) return [{ text, hit: false }];
  const mark = new Array<boolean>(text.length).fill(false);
  for (const w of words) for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + 1)) {
    if (i > 0 && /[\p{L}\p{N}]/u.test(f[i - 1]!)) continue; // prefix of a word only, like the search
    mark.fill(true, i, i + w.length);
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === mark[i]) last.text += text[i]; else out.push({ text: text[i]!, hit: mark[i]! });
  }
  return out;
}
