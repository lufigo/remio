import { mergeAttributes, Node, Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { gitHubEmojis } from "@tiptap/extension-emoji";
import { t } from "../../lib/i18n.svelte";
import { popup } from "./popup";

/** Highlighted box. `kind` only changes the color class (CSP: no inline styles). */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() { return { kind: { default: "info" } }; },
  parseHTML() { return [{ tag: "div[data-callout]", getAttrs: (el) => ({ kind: (el as HTMLElement).dataset.callout || "info" }) }]; },
  renderHTML({ node, HTMLAttributes }) { return ["div", mergeAttributes(HTMLAttributes, { "data-callout": node.attrs.kind, class: `callout callout-${node.attrs.kind}` }), 0]; },
});

/** File (not image) attached to the note: a block with a download link. The bytes are in note_files. */
export const Attachment = Node.create({
  name: "attachment",
  group: "block",
  atom: true,
  draggable: true,
  addOptions() { return { base: "/api/v1/notes/files/" }; }, // the public page serves the same files under its own address
  addAttributes() { return { id: { default: "" }, name: { default: "" }, size: { default: 0 } }; },
  parseHTML() { return [{ tag: "a[data-attachment]", getAttrs: (el) => { const a = el as HTMLElement; return { id: a.dataset.attachment, name: a.textContent ?? "", size: Number(a.dataset.size) || 0 }; } }]; },
  renderHTML({ node }) {
    const base = this.options.base;
    // the id comes from whoever edited the note: only a real file id may end up in an address (no `../` into other routes)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(node.attrs.id))) return ["span", { class: "attach" }, String(node.attrs.name)];
    const size = node.attrs.size ? ` (${node.attrs.size < 1024 * 1024 ? `${Math.max(1, Math.round(node.attrs.size / 1024))} kB` : `${(node.attrs.size / 1048576).toFixed(1)} MB`})` : "";
    return ["a", { class: "attach", href: `${base}${node.attrs.id}?download`, download: node.attrs.name, "data-attachment": node.attrs.id, "data-size": String(node.attrs.size) }, `${node.attrs.name}${size}`];
  },
});

const pick = (e: Editor, what: "image" | "file") => e.view.dom.dispatchEvent(new CustomEvent("pick-file", { detail: what }));

type Cmd = { id: string; label: () => string; words: string; icon: string; run: (e: Editor) => void };
const c = (e: Editor) => e.chain().focus();
export const COMMANDS: Cmd[] = [
  { id: "text", label: () => t("blkText"), words: "text paragraph odstavec", icon: "¶", run: (e) => c(e).setParagraph().run() },
  { id: "h1", label: () => t("blkH1"), words: "heading h1 nadpis", icon: "H1", run: (e) => c(e).setHeading({ level: 1 }).run() },
  { id: "h2", label: () => t("blkH2"), words: "heading h2 nadpis", icon: "H2", run: (e) => c(e).setHeading({ level: 2 }).run() },
  { id: "h3", label: () => t("blkH3"), words: "heading h3 nadpis", icon: "H3", run: (e) => c(e).setHeading({ level: 3 }).run() },
  { id: "bullets", label: () => t("blkBullets"), words: "bullet list seznam odrazky", icon: "•", run: (e) => c(e).toggleBulletList().run() },
  { id: "numbers", label: () => t("blkNumbers"), words: "numbered ordered list cisla", icon: "1.", run: (e) => c(e).toggleOrderedList().run() },
  { id: "tasks", label: () => t("blkTasks"), words: "todo task checklist ukoly", icon: "☑", run: (e) => c(e).toggleTaskList().run() },
  { id: "quote", label: () => t("blkQuote"), words: "quote citace", icon: "”", run: (e) => c(e).toggleBlockquote().run() },
  { id: "code", label: () => t("blkCode"), words: "code kod", icon: "</>", run: (e) => c(e).toggleCodeBlock().run() },
  { id: "divider", label: () => t("blkDivider"), words: "divider hr line oddelovac cara", icon: "—", run: (e) => c(e).setHorizontalRule().run() },
  { id: "table", label: () => t("blkTable"), words: "table tabulka", icon: "▦", run: (e) => c(e).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "image", label: () => t("blkImage"), words: "image picture obrazek foto", icon: "▣", run: (e) => pick(e, "image") },
  { id: "file", label: () => t("blkFile"), words: "file attachment priloha soubor", icon: "⎘", run: (e) => pick(e, "file") },
  { id: "info", label: () => t("blkInfo"), words: "callout info upozorneni", icon: "i", run: (e) => c(e).insertContent({ type: "callout", attrs: { kind: "info" }, content: [{ type: "paragraph" }] }).run() },
  { id: "warning", label: () => t("blkWarning"), words: "callout warning varovani", icon: "!", run: (e) => c(e).insertContent({ type: "callout", attrs: { kind: "warning" }, content: [{ type: "paragraph" }] }).run() },
  { id: "toggle", label: () => t("blkToggle"), words: "toggle details collapse sbaleni", icon: "▸", run: (e) => c(e).setDetails().run() },
];

export const matchCommands = (q: string) => {
  const s = q.trim().toLowerCase();
  return COMMANDS.filter((x) => !s || x.label().toLowerCase().includes(s) || x.words.includes(s));
};

/** `/` at the start of a block or after a space opens the block menu. */
export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    return [Suggestion<Cmd>({
      editor: this.editor, char: "/", startOfLine: false, allowSpaces: false,
      items: ({ query }) => matchCommands(query),
      command: ({ editor, range, props }: { editor: Editor; range: Range; props: Cmd }) => { editor.chain().focus().deleteRange(range).run(); props.run(editor); },
      render: popup<Cmd>((x, p) => ({ label: x.label(), icon: x.icon, run: () => p.command(x) })),
    })];
  },
});

export const emojiPicker = {
  char: ":",
  items: ({ query, editor }: { query: string; editor: Editor }) => {
    if (query.length < 2) return [];
    const q = query.toLowerCase();
    return (editor.storage.emoji.emojis as typeof gitHubEmojis).filter((e) => e.shortcodes.some((s) => s.startsWith(q)) || e.tags.some((g) => g.startsWith(q))).slice(0, 8);
  },
  render: popup<{ name: string; emoji?: string; shortcodes: string[] }>((x, p) => ({ label: `:${x.shortcodes[0]}:`, icon: x.emoji ?? "", run: () => p.command({ name: x.name }) })),
};
