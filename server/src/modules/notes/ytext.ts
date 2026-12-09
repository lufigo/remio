import * as Y from "yjs";

/** Plain text of a Tiptap document (Yjs XML fragment "default"), blocks separated by newlines. Used for search. */
export function plainText(doc: Y.Doc): string {
  const out: string[] = [];
  const walk = (n: Y.XmlElement | Y.XmlText | Y.XmlFragment | Y.XmlHook) => {
    if (n instanceof Y.XmlText) { out.push((n.toDelta() as { insert: unknown }[]).map((d) => (typeof d.insert === "string" ? d.insert : "")).join("")); return; }
    if (n instanceof Y.XmlElement || n instanceof Y.XmlFragment) {
      for (const c of n.toArray()) walk(c as never);
      out.push("\n");
    }
  };
  walk(doc.getXmlFragment("default"));
  return out.join("").replace(/\n{2,}/g, "\n").trim();
}
