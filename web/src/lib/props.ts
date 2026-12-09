import { generateKeyBetween } from "fractional-indexing";

// Properties of a note (D-062): definitions belong to their owner and apply to chosen collections or all of the owner's (D-063), values live in the note's Yjs map `props` under the definition id.
export const PROP_TYPES = ["text", "number", "date", "checkbox", "select", "multi", "url", "user", "note"] as const;
export type PropType = (typeof PROP_TYPES)[number];
export type PropOption = { name: string; color: string | null; was?: string };
export type PropDef = { id: string; name: string; type: PropType; options: PropOption[]; colored: boolean; is_global: boolean; default_value: unknown; position: string; used?: number; mine?: boolean; collections?: string[] };
export type NoteInfo = {
  created_at: string; updated_at: string; created_by: string; path: string[] | null; words: number;
  properties: PropDef[]; backlinks: { id: string; title: string }[];
};
export type PropValue = string | number | boolean | string[] | null;

export const TYPE_ICON: Record<PropType, "text" | "hash" | "cal" | "checkbox" | "select" | "tags" | "link" | "person" | "file"> = {
  text: "text", number: "hash", date: "cal", checkbox: "checkbox", select: "select", multi: "tags", url: "link", user: "person", note: "file",
};

/** The definitions a note shows: those it has a value key for (even an empty one), in the collection's order. */
export const shownDefs = (defs: PropDef[], values: Record<string, unknown>) => defs.filter((d) => d.id in values);

/** Key that sorts after every definition of the collection. */
export const nextPosition = (defs: { position: string }[]) => {
  const last = defs.reduce<string | null>((m, d) => (m === null || d.position > m ? d.position : m), null);
  try { return generateKeyBetween(last, null); } catch { return `${last ?? "a"}V`; }
};

/** What an editor shows for a stored value: anything that does not fit the type reads as empty. */
export function shape(type: PropType, v: unknown): PropValue {
  if (type === "multi") return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  if (type === "checkbox") return v === true;
  if (type === "number") return typeof v === "number" && Number.isFinite(v) ? v : null;
  return typeof v === "string" ? v : null;
}

/** Colors offered for the options of a choice; the mixer lets a person pick any other. */
export const OPTION_COLORS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#0f8b8d", "#0071e3", "#5856d6", "#af52de", "#ff2d55", "#8e8e93"];

/** Readable ink for text on a chip of this color (a quick luminance check). */
export const inkOn = (hex: string) => {
  const n = parseInt(hex.slice(1), 16), l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 150 ? "#1d1d1f" : "#ffffff";
};

/** A default as written into a new note: "@today" and "@author" are resolved here. */
export const resolveDefault = (v: unknown, me: string) => (v === "@today" ? new Date().toLocaleDateString("sv") : v === "@author" ? me : v);
