import { embedUrl } from "../../lib/embed";
import { mergeAttributes, Node, Extension, type Editor, type Range } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from "@tiptap/y-tiptap";
import * as Y from "yjs";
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

/**
 * A page of another site shown in a frame (D-062). The frame is sandboxed without same-origin, sends no referrer and loads lazily; where
 * frames are off (admin switch, public page) or the address is not acceptable, the block is a plain link.
 */
export const Embed = Node.create<{ allowed: () => boolean; plain: boolean }>({
  name: "embed", group: "block", atom: true, draggable: true, selectable: true,
  addOptions() { return { allowed: () => true, plain: false }; },
  addAttributes() { return { url: { default: "" } }; },
  parseHTML() { return [{ tag: "a[data-embed]", getAttrs: (el) => ({ url: (el as HTMLElement).dataset.embed ?? "" }) }]; },
  renderHTML({ node }) {
    const u = embedUrl(node.attrs.url);
    return u ? ["a", { class: "embed-link", href: u, rel: "noopener noreferrer nofollow", target: "_blank", "data-embed": u }, u] : ["span", { class: "embed-link" }, ""];
  },
  addNodeView() {
    const { allowed, plain } = this.options;
    return ({ node, editor, getPos }) => {
      const dom = document.createElement("div");
      dom.className = "embed";
      const link = (u: string) => { const a = document.createElement("a"); a.href = u; a.rel = "noopener noreferrer nofollow"; a.target = "_blank"; a.textContent = u; return a; };
      const u = embedUrl(node.attrs.url);
      if (u) {
        if (plain || !allowed()) dom.append(link(u));
        else {
          const f = document.createElement("iframe");
          f.src = u; f.loading = "lazy"; f.referrerPolicy = "no-referrer"; f.title = new URL(u).hostname;
          f.setAttribute("sandbox", "allow-scripts allow-popups allow-presentation"); // no allow-same-origin: the page is cut off from our origin and cookies
          dom.append(f, link(u));
        }
      } else if (editor.isEditable && !plain) {
        const input = document.createElement("input"), go = document.createElement("button");
        input.type = "url"; input.placeholder = "https://"; input.setAttribute("aria-label", t("embedUrl"));
        go.textContent = t("embedInsert"); go.type = "button"; go.className = "btn";
        const submit = () => {
          const v = embedUrl(input.value);
          if (!v) { input.setCustomValidity(t("embedBad")); input.reportValidity(); return; }
          const pos = getPos();
          if (typeof pos === "number") editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { url: v }));
        };
        go.onclick = submit;
        input.onkeydown = (e) => { input.setCustomValidity(""); if (e.key === "Enter") { e.preventDefault(); submit(); } e.stopPropagation(); };
        dom.append(input, go);
      }
      return { dom, stopEvent: () => !u }; // while the address is typed, the editor leaves the keys alone
    };
  },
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

const pick = (e: Editor, what: "image" | "file") => e.view.dom.dispatchEvent(new CustomEvent("pick-file", { detail: what, bubbles: true }));

type Cmd = { id: string; label: () => string; words: string; icon: string; run: (e: Editor) => void; group?: string };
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
  { id: "task", label: () => t("blkTask"), words: "ukol z radku line convert", icon: "☑", run: (e) => e.view.dom.dispatchEvent(new CustomEvent("make-task", { bubbles: true })) },
  { id: "embed", label: () => t("blkEmbed"), words: "vlozit stranku embed web iframe", icon: "⧉", run: (e) => c(e).insertContent({ type: "embed", attrs: { url: "" } }).run() },
  { id: "toggle", label: () => t("blkToggle"), words: "toggle details collapse sbaleni", icon: "▸", run: (e) => c(e).setDetails().run() },
];

export const matchCommands = (q: string) => {
  const s = q.trim().toLowerCase();
  return COMMANDS.filter((x) => !s || x.label().toLowerCase().includes(s) || x.words.includes(s));
};
/** What the menu shows: the matches under the query, then (while typing) the rest of the blocks. */
export function menuCommands(q: string): Cmd[] {
  const hit = matchCommands(q), s = q.trim();
  if (!s) return hit.map((x) => ({ ...x, group: t("blkGroup") }));
  const rest = COMMANDS.filter((x) => !hit.includes(x));
  return [...hit.map((x) => ({ ...x, group: t("blkGroupFor", s) })), ...rest.map((x) => ({ ...x, group: t("blkMore") }))];
}
export const subOf = (id: string) => t(`blkSub_${id}` as never);

/** `/` at the start of a block or after a space opens the block menu. */
export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    return [Suggestion<Cmd>({
      editor: this.editor, char: "/", startOfLine: false, allowSpaces: false,
      items: ({ query }) => menuCommands(query),
      command: ({ editor, range, props }: { editor: Editor; range: Range; props: Cmd }) => { editor.chain().focus().deleteRange(range).run(); props.run(editor); },
      render: popup<Cmd>((x, p) => ({ label: x.label(), icon: x.icon, sub: subOf(x.id), group: x.group, run: () => p.command(x) }), { footer: true }),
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

// ---- links to notes and mentions of people (D-062) ----
/** What the editor needs from the app to link: kept out of the editor so the public page (no store) can use it too. */
export type LinkHooks = {
  title: (id: string) => string | null; // live title of a linked note, null when unknown (the title stored in the node is shown)
  open: (id: string) => void;
  notes: (q: string) => { id: string; title: string }[];
  people: (q: string) => { id: string; name: string }[];
  task: (id: string) => { title: string | null; done: boolean } | null; // a task made from a line: its state as far as the user can see it
  toggle: (id: string) => void;
  watch: (cb: () => void) => () => void; // called when task state may have changed
};
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An inline chip for another note. shortcut: the title shown follows renames only when the view is drawn again (reopening the note), the stored title is the fallback. */
export const NoteLink = Node.create<{ hooks?: LinkHooks; plain: boolean }>({
  name: "noteLink", group: "inline", inline: true, atom: true, selectable: true,
  addOptions() { return { hooks: undefined, plain: false }; },
  addAttributes() { return { noteId: { default: "" }, title: { default: "" } }; },
  parseHTML() { return [{ tag: "span[data-note-link]", getAttrs: (el) => ({ noteId: (el as HTMLElement).dataset.noteLink, title: el.textContent ?? "" }) }]; },
  renderHTML({ node }) { return ["span", { class: "nlink", "data-note-link": String(node.attrs.noteId) }, String(node.attrs.title) || "…"]; },
  addNodeView() {
    const { hooks, plain } = this.options;
    return ({ node }) => {
      const dom = document.createElement("span");
      dom.className = plain ? "nlink plain" : "nlink";
      dom.textContent = (hooks?.title(node.attrs.noteId) ?? node.attrs.title) || "…";
      if (!plain && ID.test(node.attrs.noteId)) dom.onclick = () => hooks?.open(node.attrs.noteId);
      return { dom };
    };
  },
});

/** A line made into a task (D-058): the text stays in the note, the state is the task's. Without access to the task's list only the done state is shown. */
export const TaskRef = Node.create<{ hooks?: LinkHooks; plain: boolean }>({
  name: "taskRef", group: "inline", inline: true, atom: true, selectable: true,
  addOptions() { return { hooks: undefined, plain: false }; },
  addAttributes() { return { taskId: { default: "" }, title: { default: "" } }; },
  parseHTML() { return [{ tag: "span[data-task-ref]", getAttrs: (el) => ({ taskId: (el as HTMLElement).dataset.taskRef, title: el.textContent ?? "" }) }]; },
  renderHTML({ node }) { return ["span", { class: "taskref", "data-task-ref": String(node.attrs.taskId) }, String(node.attrs.title)]; },
  addNodeView() {
    const { hooks, plain } = this.options;
    return ({ node }) => {
      const dom = document.createElement("span"), box = document.createElement("span"), label = document.createElement("span");
      dom.className = "taskref";
      box.className = "tbox";
      box.setAttribute("role", "checkbox");
      dom.append(box, label);
      const paint = () => {
        const s = hooks?.task(node.attrs.taskId);
        label.textContent = s?.title ?? node.attrs.title;
        dom.classList.toggle("done", !!s?.done);
        box.setAttribute("aria-checked", String(!!s?.done));
      };
      paint();
      const off = !plain && hooks ? hooks.watch(paint) : undefined;
      if (!plain && hooks && ID.test(node.attrs.taskId)) box.onclick = () => hooks.toggle(node.attrs.taskId);
      return { dom, destroy: () => off?.() };
    };
  },
});

export const Mention = Node.create({
  name: "mention", group: "inline", inline: true, atom: true, selectable: true,
  addAttributes() { return { userId: { default: "" }, name: { default: "" } }; },
  parseHTML() { return [{ tag: "span[data-mention]", getAttrs: (el) => ({ userId: (el as HTMLElement).dataset.mention, name: (el.textContent ?? "").replace(/^@/, "") }) }]; },
  renderHTML({ node }) { return ["span", { class: "mention", "data-mention": String(node.attrs.userId) }, `@${node.attrs.name}`]; },
});

/** `[[` offers the notes of the collection, `@` its members. */
export const LinkPickers = Extension.create<{ hooks: LinkHooks }>({
  name: "linkPickers",
  addOptions() { return { hooks: undefined as never }; },
  addProseMirrorPlugins() {
    const { hooks } = this.options;
    return [
      Suggestion<{ id: string; title: string }>({
        pluginKey: new PluginKey("noteLinkPicker"), editor: this.editor, char: "[[", allowSpaces: true, allowedPrefixes: null,
        items: ({ query }) => hooks.notes(query),
        command: ({ editor, range, props }) => { editor.chain().focus().insertContentAt(range, [{ type: "noteLink", attrs: { noteId: props.id, title: props.title } }, { type: "text", text: " " }]).run(); },
        render: popup<{ id: string; title: string }>((x, p) => ({ label: x.title || t("untitled"), icon: "↗", run: () => p.command(x) })),
      }),
      Suggestion<{ id: string; name: string }>({
        pluginKey: new PluginKey("mentionPicker"), editor: this.editor, char: "@", allowSpaces: false,
        items: ({ query }) => hooks.people(query),
        command: ({ editor, range, props }) => { editor.chain().focus().insertContentAt(range, [{ type: "mention", attrs: { userId: props.id, name: props.name } }, { type: "text", text: " " }]).run(); },
        render: popup<{ id: string; name: string }>((x, p) => ({ label: x.name, icon: "@", run: () => p.command(x) })),
      }),
    ];
  },
});

// ---- comment anchors (D-062) ----
// The anchor of a comment is a pair of Yjs relative positions kept on the server, not in the text: a reader who may not edit can comment,
// and the anchor follows the words through edits. The editor only draws them.
export type Anchor = { from: string; to: string };
type Drawn = { id: string; from: Y.RelativePosition; to: Y.RelativePosition; resolved: boolean };
const anchorKey = new PluginKey<Drawn[]>("commentAnchors");
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The selection as an anchor with the words it covers, null when nothing is selected or the editor is not connected. */
export function selectionAnchor(editor: Editor): (Anchor & { quote: string }) | null {
  const ys = ySyncPluginKey.getState(editor.state), { from, to } = editor.state.selection;
  if (!ys || from === to) return null;
  const enc = (p: number) => b64(Y.encodeRelativePosition(absolutePositionToRelativePosition(p, ys.type, ys.binding.mapping)));
  return { from: enc(from), to: enc(to), quote: editor.state.doc.textBetween(from, to, " ").slice(0, 300) };
}

/** Hands the editor the anchors to draw; an anchor that does not decode is skipped. */
export function drawAnchors(editor: Editor, items: { id: string; anchor: Anchor | null; resolved: boolean }[]) {
  const drawn: Drawn[] = [];
  for (const it of items) {
    if (!it.anchor) continue;
    try { drawn.push({ id: it.id, from: Y.decodeRelativePosition(unb64(it.anchor.from)), to: Y.decodeRelativePosition(unb64(it.anchor.to)), resolved: it.resolved }); } catch { /* damaged anchor: the comment still lists, without a highlight */ }
  }
  editor.view.dispatch(editor.state.tr.setMeta(anchorKey, drawn));
}

export const CommentAnchors = Extension.create<{ open: (id: string) => void }>({
  name: "commentAnchors",
  addOptions() { return { open: () => {} }; },
  addProseMirrorPlugins() {
    const open = this.options.open;
    return [new Plugin<Drawn[]>({
      key: anchorKey,
      state: { init: () => [], apply: (tr, v) => tr.getMeta(anchorKey) ?? v },
      props: {
        decorations(state) {
          const items = anchorKey.getState(state), ys = ySyncPluginKey.getState(state);
          if (!items?.length || !ys) return null;
          const decos: Decoration[] = [];
          for (const it of items) {
            const a = relativePositionToAbsolutePosition(ys.doc, ys.type, it.from, ys.binding.mapping), b = relativePositionToAbsolutePosition(ys.doc, ys.type, it.to, ys.binding.mapping);
            if (a !== null && b !== null && a < b && b <= state.doc.content.size) decos.push(Decoration.inline(a, b, { class: it.resolved ? "cmt done" : "cmt", "data-thread": it.id }));
          }
          return DecorationSet.create(state.doc, decos);
        },
        handleDOMEvents: { click: (_v, e) => { const id = (e.target as HTMLElement).closest?.("[data-thread]")?.getAttribute("data-thread"); if (id) open(id); return false; } },
      },
    })];
  },
});

/**
 * A "convert to task" button at the end of a checklist line (shown on hover or focus). It sets the cursor in the line and asks the
 * editor for the same flow as the slash command; the button itself is a decoration, nothing of it is saved in the note.
 */
export const TaskConvert = Extension.create({
  name: "taskConvert",
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey("taskConvert"),
      props: {
        decorations: (state) => {
          const out: Decoration[] = [];
          state.doc.descendants((node, pos) => {
            if (node.type.name !== "taskItem") return;
            const first = node.firstChild;
            if (!first?.isTextblock || !first.textContent.trim()) return;
            let ref = false;
            first.descendants((c) => { if (c.type.name === "taskRef") ref = true; });
            if (ref) return;
            const end = pos + 2 + first.content.size; // taskItem open + paragraph open
            out.push(Decoration.widget(end, (view) => {
              const b = document.createElement("button");
              b.type = "button"; b.className = "to-task"; b.contentEditable = "false"; b.textContent = t("toTask");
              b.onmousedown = (e) => {
                e.preventDefault();
                if (!view.editable) return;
                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.min(end, view.state.doc.content.size))));
                view.dom.dispatchEvent(new CustomEvent("make-task", { bubbles: true }));
              };
              return b;
            }, { side: 1, key: `tc${end}${first.textContent}`, ignoreSelection: true }));
          });
          return DecorationSet.create(state.doc, out);
        },
      },
    })];
  },
});
