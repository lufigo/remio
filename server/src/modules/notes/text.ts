import * as Y from "yjs";

/** Plain text of a note, one line per block, for search. "default" is the field Tiptap's Collaboration writes to. */
export function plainText(doc: Y.Doc) {
  const lines: string[] = [];
  const walk = (parent: Y.XmlFragment) => {
    for (const n of parent.toArray()) {
      if (n instanceof Y.XmlText) lines.push(n.toDelta().map((d: { insert?: unknown }) => (typeof d.insert === "string" ? d.insert : "")).join(""));
      else if (n instanceof Y.XmlElement) walk(n);
    }
  };
  walk(doc.getXmlFragment("default"));
  return lines.join("\n");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REFS = 500;

/** Links to notes (`noteLink`), mentions of people (`mention`) and tasks made from lines (`taskRef`) in a note: what the store keeps for backlinks and the mention list. */
export function refsOf(doc: Y.Doc) {
  const notes = new Set<string>(), users = new Set<string>(), tasks = new Set<string>();
  const KINDS: Record<string, [string, Set<string>]> = { noteLink: ["noteId", notes], mention: ["userId", users], taskRef: ["taskId", tasks] };
  const walk = (parent: Y.XmlFragment | Y.XmlElement) => {
    for (const n of parent.toArray()) {
      if (!(n instanceof Y.XmlElement)) continue;
      const k = KINDS[n.nodeName], a = k ? n.getAttribute(k[0]) : undefined;
      if (k && typeof a === "string" && UUID.test(a) && notes.size + users.size + tasks.size < MAX_REFS) k[1].add(a.toLowerCase());
      walk(n);
    }
  };
  walk(doc.getXmlFragment("default"));
  return { notes: [...notes], users: [...users], tasks: [...tasks] };
}

export type PM = { type: string; attrs?: Record<string, unknown>; content?: PM[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] };

/** ProseMirror JSON of a note (what Tiptap's generateHTML renders), read straight from the Yjs tree so the server needs no editor schema. */
export function docJson(doc: Y.Doc): PM {
  const nodes = (parent: Y.XmlFragment | Y.XmlElement): PM[] => parent.toArray().flatMap((n): PM[] => {
    if (n instanceof Y.XmlText) {
      return n.toDelta().filter((d: { insert?: unknown }) => typeof d.insert === "string" && d.insert !== "").map((d: { insert: string; attributes?: Record<string, unknown> }) => ({
        type: "text", text: d.insert,
        ...(d.attributes ? { marks: Object.entries(d.attributes).map(([type, a]) => (a && typeof a === "object" ? { type, attrs: a as Record<string, unknown> } : { type })) } : {}),
      }));
    }
    if (n instanceof Y.XmlElement) {
      const attrs = n.getAttributes(), content = nodes(n);
      return [{ type: n.nodeName, ...(Object.keys(attrs).length ? { attrs } : {}), ...(content.length ? { content } : {}) }];
    }
    return [];
  });
  return { type: "doc", content: nodes(doc.getXmlFragment("default")) };
}
