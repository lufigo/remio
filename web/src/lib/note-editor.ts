// Tiptap setup for notes (D-060): block set of docs/NOTES.md stage 1, Yjs collaboration, own caret rendering (no inline CSS, CSP).
import { Extension, mergeAttributes, Node, type Editor, type Range } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import type * as Y from "yjs";

export const Callout = Node.create({
  name: "callout", group: "block", content: "block+", defining: true,
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-callout": "" }), 0],
});

export type SlashItem = { key: string; icon: string; run: (e: Editor, r: Range) => void };
type Chain = ReturnType<Editor["chain"]>;
const at = (e: Editor, r: Range, f: (c: Chain) => Chain) => f(e.chain().focus().deleteRange(r)).run();
export const SLASH: SlashItem[] = [
  { key: "h1", icon: "h1", run: (e, r) => at(e, r, (c) => c.setNode("heading", { level: 1 })) },
  { key: "h2", icon: "h2", run: (e, r) => at(e, r, (c) => c.setNode("heading", { level: 2 })) },
  { key: "h3", icon: "h3", run: (e, r) => at(e, r, (c) => c.setNode("heading", { level: 3 })) },
  { key: "bullet", icon: "list", run: (e, r) => at(e, r, (c) => c.toggleBulletList()) },
  { key: "ordered", icon: "olist", run: (e, r) => at(e, r, (c) => c.toggleOrderedList()) },
  { key: "task", icon: "checkbox", run: (e, r) => at(e, r, (c) => c.toggleTaskList()) },
  { key: "table", icon: "table", run: (e, r) => at(e, r, (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })) },
  { key: "code", icon: "code", run: (e, r) => at(e, r, (c) => c.toggleCodeBlock()) },
  { key: "quote", icon: "quote", run: (e, r) => at(e, r, (c) => c.toggleBlockquote()) },
  { key: "divider", icon: "minus", run: (e, r) => at(e, r, (c) => c.setHorizontalRule()) },
  { key: "callout", icon: "alertc", run: (e, r) => at(e, r, (c) => c.wrapIn("callout")) },
  { key: "toggle", icon: "details", run: (e, r) => at(e, r, (c) => c.setDetails()) },
];

export type SlashState = { items: SlashItem[]; index: number; props: SuggestionProps<SlashItem, SlashItem> };

/** The "/" menu: the editor only reports state, the Svelte component draws it. */
export function slashExtension(filter: (query: string) => SlashItem[], onState: (s: SlashState | null) => void, onKey: (key: string) => boolean) {
  return Extension.create({
    name: "slashMenu",
    addProseMirrorPlugins() {
      let index = 0;
      return [Suggestion<SlashItem, SlashItem>({
        editor: this.editor, char: "/", allowSpaces: false,
        items: ({ query }) => filter(query),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => ({
          onStart: (props) => { index = 0; onState({ items: props.items, index, props }); },
          onUpdate: (props) => { index = Math.min(index, Math.max(0, props.items.length - 1)); onState({ items: props.items, index, props }); },
          onKeyDown: ({ event }) => onKey(event.key),
          onExit: () => onState(null),
        }),
      })];
    },
  });
}

const COLORS = ["#c0204a", "#0a6cff", "#1b8a3d", "#c46f00", "#8e3fc8", "#0f8b8d"];

export function extensions(o: { ydoc: Y.Doc; provider: HocuspocusProvider; me: string; slash: Extension }) {
  return [
    StarterKit.configure({ undoRedo: false }), // Yjs keeps its own undo history
    TaskList, TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }), TableRow, TableHeader, TableCell, // column dragging sets inline styles, which our CSP refuses
    Details, DetailsSummary, DetailsContent,
    Callout,
    Collaboration.configure({ document: o.ydoc }),
    CollaborationCaret.configure({
      provider: o.provider,
      user: { name: o.me, color: COLORS[o.ydoc.clientID % COLORS.length] },
      render: (user) => { // style.setProperty is CSSOM and allowed, a style attribute is not
        const caret = document.createElement("span");
        caret.className = "caret";
        caret.style.setProperty("--c", user.color);
        const label = document.createElement("div");
        label.className = "caret-label";
        label.textContent = user.name;
        caret.append(label);
        return caret;
      },
    }),
    o.slash,
  ];
}
