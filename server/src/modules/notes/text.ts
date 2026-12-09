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
