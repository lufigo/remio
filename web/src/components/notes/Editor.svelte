<script lang="ts">
  import { HocuspocusProvider } from "@hocuspocus/provider";
  import { Editor } from "@tiptap/core";
  import Collaboration from "@tiptap/extension-collaboration";
  import CollaborationCaret from "@tiptap/extension-collaboration-caret";
  import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
  import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
  import { Emoji, gitHubEmojis } from "@tiptap/extension-emoji";
  import Placeholder from "@tiptap/extension-placeholder";
  import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
  import TaskItem from "@tiptap/extension-task-item";
  import TaskList from "@tiptap/extension-task-list";
  import StarterKit from "@tiptap/starter-kit";
  import { common, createLowlight } from "lowlight";
  import Image from "@tiptap/extension-image";
  import { Attachment, Callout, emojiPicker, CommentAnchors, drawAnchors, Embed, LinkPickers, Mention, NoteLink, SlashCommand, TaskConvert, TaskRef, type Anchor, type LinkHooks } from "./extensions";
  import { insertFiles } from "./files";
  import { api } from "../../lib/api";
  import { notes } from "../../lib/notes.svelte";
  import { t } from "../../lib/i18n.svelte";

  // With `doc` the editor only shows that document (public page): no connection, no cursors, no slash menu.
  // `files` is the address files are served under, in place of the signed-in one.
  let { name = "", user = "", editable = true, doc, files, ondoc, links, oneditor, anchors, onthread, ontask, onstate }: { onstate?: (s: { synced: boolean; saving: boolean; peers: { name: string; color: string }[] }) => void; name?: string; user?: string; editable?: boolean; doc?: object; files?: string; ondoc?: (d: import("yjs").Doc) => void; links?: LinkHooks; oneditor?: (e: Editor) => void; anchors?: { id: string; anchor: Anchor | null; resolved: boolean }[]; onthread?: (id: string) => void; ontask?: (text: string, apply: (taskId: string) => void) => void } = $props();
  // images may only point at a note file (a UUID under the files route); anything else is dropped, on this page and on the public one
  const FILE = /^\/api\/v1\/notes\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
  const fileSrc = (v: string) => { const m = FILE.exec(v); return m ? (files ? `${files}${m[1]}` : v) : ""; };
  const rewrite = (n: any): any => (n && typeof n === "object"
    ? Array.isArray(n) ? n.map(rewrite)
      : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, k === "src" && typeof v === "string" ? fileSrc(v) : rewrite(v)]))
    : n);

  // classes, not inline colors: the CSP (style-src 'self') blocks style attributes on selection decorations
  const COLORS = ["#0a7aff", "#ff3b30", "#34c759", "#af52de", "#ff9500", "#00a3a3"];
  let synced = $state(false);
  let peers: { name: string; color: string }[] = [];
  let saving = false;
  const report = () => onstate?.({ synced, saving, peers });
  let picker: HTMLInputElement;
  let live = $state.raw<Editor>();
  $effect(() => { if (live && anchors) drawAnchors(live, anchors); });

  /**
   * An image that still has to arrive from the network is revealed top to bottom once it loads (450 ms); one the
   * browser already has shows at once. Reduced motion skips the reveal.
   */
  function reveal(root: HTMLElement) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const watch = (img: HTMLImageElement) => {
      if (img.complete || img.dataset.reveal) return;
      img.dataset.reveal = "wait";
      img.addEventListener("load", () => { img.dataset.reveal = "go"; }, { once: true });
      img.addEventListener("error", () => { delete img.dataset.reveal; }, { once: true });
    };
    root.querySelectorAll("img").forEach(watch);
    const mo = new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) {
        if (n instanceof HTMLImageElement) watch(n);
        else if (n instanceof HTMLElement) n.querySelectorAll("img").forEach(watch);
      }
    });
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }

  /**
   * Ticking a checklist line or a task made from a line confirms itself: the box pops and a ring pulses out once.
   * Only a tick the user makes plays it (not lines that load ticked); reduced motion skips it.
   */
  function pulse(root: HTMLElement) {
    const play = (el: Element | null) => {
      if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      el.classList.remove("pulse"); void (el as HTMLElement).offsetWidth; el.classList.add("pulse");
      setTimeout(() => el.classList.remove("pulse"), 520);
    };
    const change = (e: Event) => {
      const box = e.target as HTMLInputElement;
      if (box.type === "checkbox" && box.checked && box.closest('ul[data-type="taskList"]')) play(box.closest("label"));
    };
    const click = (e: MouseEvent) => {
      const box = (e.target as Element).closest?.(".taskref .tbox");
      if (box && !box.closest(".taskref")!.classList.contains("done")) play(box);
    };
    root.addEventListener("change", change, true);
    root.addEventListener("click", click, true);
    return () => { root.removeEventListener("change", change, true); root.removeEventListener("click", click, true); };
  }

  function mount(element: HTMLElement) {
    const color = COLORS[Math.floor(Math.random() * COLORS.length)]!;
    const provider = doc ? null : new HocuspocusProvider({
      url: `${location.origin.replace(/^http/, "ws")}/api/v1/notes/ws`,
      name,
      onSynced: () => { synced = true; report(); },
      onUnsyncedChanges: ({ number }) => { saving = number > 0; report(); },
      // the server ends the socket when the access token expires; api() refreshes the cookie before the reconnect
      onDisconnect: () => { synced = false; report(); void api("/me").catch(() => {}); },
    });
    if (provider) {
      ondoc?.(provider.document);
      const aw = provider.awareness;
      aw?.on("change", () => {
        peers = [...aw.getStates()].filter(([id, s]) => id !== aw.clientID && s.user).map(([, s]) => ({ name: String(s.user.name ?? ""), color: String(s.user.color ?? "") }));
        report();
      });
    }
    const editor: Editor = new Editor({
      element,
      editable: editable && !doc,
      injectCSS: false,
      ...(doc ? { content: rewrite(doc) } : {}),
      editorProps: {
        handlePaste: (_v, ev) => { const f = [...(ev.clipboardData?.files ?? [])]; if (!f.length) return false; void insertFiles(editor, name, f); return true; },
        handleDrop: (view, ev) => {
          const f = [...(ev.dataTransfer?.files ?? [])];
          if (!f.length) return false;
          ev.preventDefault();
          void insertFiles(editor, name, f, view.posAtCoords({ left: ev.clientX, top: ev.clientY })?.pos);
          return true;
        },
      },
      extensions: [
        StarterKit.configure({ undoRedo: false, codeBlock: false, link: { openOnClick: false } }), // Collaboration brings its own history
        CodeBlockLowlight.configure({ lowlight: createLowlight(common) }),
        TaskList, TaskItem.configure({ nested: true }),
        Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
        Details.configure({ persist: true }), DetailsSummary, DetailsContent,
        Image.configure({ allowBase64: false }), Attachment.configure(files ? { base: files } : {}), Callout, Embed.configure({ allowed: () => notes.embeds, plain: !!doc }),
        NoteLink.configure({ hooks: links, plain: !!doc }), TaskRef.configure({ hooks: links, plain: !links }), Mention,
        Emoji.configure({ emojis: gitHubEmojis, enableEmoticons: false, ...(doc ? {} : { suggestion: emojiPicker as never }) }),
        ...(provider ? [
          SlashCommand,
          ...(editable && ontask ? [TaskConvert] : []),
          CommentAnchors.configure({ open: (id) => onthread?.(id) }),
          ...(links ? [LinkPickers.configure({ hooks: links })] : []),
          Placeholder.configure({ placeholder: () => t("editorHint") }),
          Collaboration.configure({ document: provider.document }),
          CollaborationCaret.configure({
            provider,
            user: { name: user, color },
            selectionRender: (u) => ({ class: `peer-sel peer-sel-${Math.max(0, COLORS.indexOf(u.color))}` }),
          }),
        ] : []),
      ],
    });
    const onPick = (ev: Event) => {
      picker.accept = (ev as CustomEvent<string>).detail === "image" ? "image/png,image/jpeg,image/gif,image/webp" : "";
      picker.click();
    };
    // "task from line": the text of the block the cursor is in becomes a task, and the block a reference to it
    const onTask = () => {
      const at = editor.state.selection.$from;
      if (!at.parent.isTextblock) return;
      const text = at.parent.textContent.trim(), from = at.start(), to = at.end();
      ontask?.(text, (taskId) => {
        const same = editor.state.doc.textBetween(from, Math.min(to, editor.state.doc.content.size), " ").trim() === text; // the line may have moved while the list was being picked
        editor.chain().focus().insertContentAt(same ? { from, to } : editor.state.selection.to, [{ type: "taskRef", attrs: { taskId, title: text } }]).run();
      });
    };
    element.addEventListener("make-task", onTask);
    live = editor;
    oneditor?.(editor);
    element.addEventListener("pick-file", onPick);
    return () => { element.removeEventListener("pick-file", onPick); element.removeEventListener("make-task", onTask); editor.destroy(); provider?.destroy(); live = undefined; };
  }
</script>

<div class="body" {@attach mount} {@attach reveal} {@attach pulse}></div>
<input bind:this={picker} type="file" multiple hidden onchange={() => { if (live) void insertFiles(live, name, [...(picker.files ?? [])]); picker.value = ""; }} />

<style>
  /* what Tiptap would inject (injectCSS: false) */
  .body :global(.ProseMirror) { position: relative; min-height: 50vh; outline: none; white-space: break-spaces; word-wrap: break-word; font-variant-ligatures: none; }
  .body :global(.ProseMirror-separator) { display: inline !important; width: 0 !important; height: 0 !important; }
  .body :global(.ProseMirror) { font-size: 1rem; line-height: 1.6; }
  .body :global(.ProseMirror p) { margin: 0 0 0.625rem; }
  .body :global(.ProseMirror h1) { font-size: 1.75rem; margin: 1.5rem 0 0.5rem; letter-spacing: -0.02em; }
  .body :global(.ProseMirror h2) { font-size: 1.4375rem; margin: 1.375rem 0 0.5rem; letter-spacing: -0.02em; }
  .body :global(.ProseMirror h3) { font-size: 1.125rem; margin: 1rem 0 0.5rem; }
  .body :global(.ProseMirror ul), .body :global(.ProseMirror ol) { padding-left: 1.5rem; }
  .body :global(.ProseMirror blockquote) { margin: 0.625rem 0; padding: 0.125rem 0 0.125rem 1rem; border-left: 3px solid var(--check); color: var(--ink); }
  .body :global(.ProseMirror code) { background: var(--fill); border-radius: 0.3rem; padding: 0.1rem 0.3rem; font-size: 0.875em; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .body :global(.ProseMirror pre) { background: #1c1c1e; color: #e5e5ea; border-radius: 12px; padding: 0.875rem 1rem; overflow-x: auto; margin: 0.625rem 0; font-size: 0.8125rem; line-height: 1.6; }
  .body :global(.ProseMirror pre code) { background: none; padding: 0; }
  .body :global(.ProseMirror hr) { border: 0; border-top: 1px solid var(--line); margin: 1.25rem 0; }
  .body :global(.collaboration-carets__caret) { position: relative; margin: 0 -1px; border-left: 1px solid; border-right: 1px solid; pointer-events: none; }
  .body :global(.collaboration-carets__label) { position: absolute; top: -1.4em; left: -1px; padding: 0 0.3rem; border-radius: 0.2rem 0.2rem 0.2rem 0; color: #fff; font-size: 0.75rem; white-space: nowrap; user-select: none; }
  .body :global(.peer-sel-0) { background: #0a7aff40; }
  .body :global(.peer-sel-1) { background: #ff3b3040; }
  .body :global(.peer-sel-2) { background: #34c75940; }
  .body :global(.peer-sel-3) { background: #af52de40; }
  .body :global(.peer-sel-4) { background: #ff950040; }
  .body :global(.peer-sel-5) { background: #00a3a340; }
  .body :global(.ProseMirror p.is-editor-empty:first-child::before) { content: attr(data-placeholder); color: var(--check); float: left; height: 0; pointer-events: none; }
  .body :global(ul[data-type="taskList"]) { list-style: none; padding-left: 0.25rem; }
  .body :global(ul[data-type="taskList"] li) { display: flex; gap: 0.5rem; align-items: flex-start; }
  .body :global(ul[data-type="taskList"] li > label) { margin-top: 0.1875rem; flex: none; display: grid; position: relative; }
  /* the box is small: the area around it takes the click too (Fitts), the line does not move */
  .body :global(ul[data-type="taskList"] li > label::before) { content: ""; position: absolute; inset: -0.375rem; }
  @media (pointer: coarse) { .body :global(ul[data-type="taskList"] li > label::before) { inset: -0.625rem; } }
  .body :global(ul[data-type="taskList"] li > label.pulse input) { animation: box-pop 320ms cubic-bezier(.34,1.56,.64,1); }
  .body :global(ul[data-type="taskList"] li > label.pulse::after), .body :global(.taskref .tbox.pulse::before) { content: ""; position: absolute; inset: 0; border-radius: inherit; border: 1.5px solid var(--accent); pointer-events: none; animation: box-ring 500ms var(--ease-out) forwards; }
  .body :global(ul[data-type="taskList"] li > label.pulse::after) { border-radius: 0.375rem; }
  .body :global(.taskref .tbox.pulse) { animation: box-pop 320ms cubic-bezier(.34,1.56,.64,1); }
  .body :global(.taskref .tbox::before) { content: ""; position: absolute; inset: -0.5rem; }
  @keyframes box-pop { from { transform: scale(.7); } to { transform: scale(1); } }
  @keyframes box-ring { from { transform: scale(1); opacity: .7; } to { transform: scale(1.8); opacity: 0; } }
  .body :global(ul[data-type="taskList"] input[type="checkbox"]) { appearance: none; -webkit-appearance: none; width: 1.25rem; height: 1.25rem; margin: 0; padding: 0; border: 1.5px solid var(--check); border-radius: 0.375rem; background: var(--bg); cursor: pointer; display: grid; place-items: center; }
  .body :global(ul[data-type="taskList"] input[type="checkbox"]:checked) { background: var(--accent); border-color: var(--accent); }
  .body :global(ul[data-type="taskList"] input[type="checkbox"]:checked::after) { content: ""; width: 0.3125rem; height: 0.5625rem; margin-top: -0.125rem; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
  .body :global(.to-task) { margin-left: 0.625rem; font: inherit; font-size: 0.75rem; font-weight: 600; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); border-radius: 99px; padding: 0.0625rem 0.625rem; opacity: 0; transition: opacity 125ms var(--ease-out); cursor: pointer; user-select: none; white-space: nowrap; }
  @media (hover: hover) and (pointer: fine) { .body :global(li:hover > div .to-task) { opacity: 1; } }
  .body :global(.to-task:focus-visible) { opacity: 1; }
  .body :global(ul[data-type="taskList"] li > div) { flex: 1; min-width: 0; }
  .body :global(ul[data-type="taskList"] li[data-checked="true"] > div) { color: var(--muted); text-decoration: line-through; }
  .body :global(table) { border-collapse: collapse; margin: 0.75rem 0; width: 100%; table-layout: fixed; overflow: hidden; }
  .body :global(th), .body :global(td) { border: 1px solid var(--line); padding: 0.5rem 0.75rem; vertical-align: top; position: relative; }
  .body :global(th) { background: var(--side); text-align: left; font-size: 0.8125rem; font-weight: 600; }
  .body :global(td p), .body :global(th p) { margin: 0; }
  .body :global(.selectedCell::after) { content: ""; position: absolute; inset: 0; background: color-mix(in srgb, var(--accent) 18%, transparent); pointer-events: none; }
  .body :global(.callout) { margin: 0.625rem 0; padding: 0.625rem 0.875rem; border-radius: 12px; background: color-mix(in srgb, var(--accent) 10%, var(--bg)); border: 0; font-size: 0.9375rem; line-height: 1.5; }
  .body :global(.callout-warning) { background: color-mix(in srgb, var(--orange) 14%, var(--bg)); }
  .body :global(.callout > :first-child) { margin-top: 0; }
  .body :global(.callout > :last-child) { margin-bottom: 0; }
  .body :global([data-type="details"]) { display: flex; gap: 0.25rem; margin: 0.5rem 0; }
  .body :global([data-type="details"] > button) { flex: none; width: 1.5rem; height: 1.75rem; color: var(--muted); font-size: 1rem; }
  .body :global([data-type="details"] > button::before) { content: "▸"; }
  .body :global([data-type="details"].is-open > button::before) { content: "▾"; }
  .body :global([data-type="details"] > div) { flex: 1; min-width: 0; }
  .body :global([data-type="details"] > div > [data-type="detailsContent"]) { display: none; }
  .body :global([data-type="details"].is-open > div > [data-type="detailsContent"]) { display: block; }
  .body :global(.emoji) { font-style: normal; }
  .body :global(.nlink) { background: color-mix(in srgb, var(--accent) 14%, var(--bg)); border-radius: 99px; padding: 0.0625rem 0.5625rem; color: var(--accent); font-size: 0.875em; font-weight: 600; cursor: pointer; }
  .body :global(.nlink.plain) { color: inherit; cursor: default; }
  .body :global(.cmt) { background: color-mix(in srgb, var(--orange) 28%, transparent); border-radius: 0.2rem; cursor: pointer; }
  .body :global(.cmt.done) { background: color-mix(in srgb, var(--muted) 16%, transparent); }
  .body :global(.embed) { display: grid; gap: 0.375rem; margin: 0.5rem 0; }
  .body :global(.embed iframe) { width: 100%; height: 24rem; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); }
  .body :global(.embed a) { font-size: 0.8125rem; color: var(--muted); overflow-wrap: anywhere; }
  .body :global(.embed input) { width: 100%; }
  .body :global(.taskref) { display: inline-flex; align-items: baseline; gap: 0.375rem; }
  .body :global(.taskref .tbox) { flex: none; width: 0.9375rem; height: 0.9375rem; border: 1.5px solid var(--muted); border-radius: 50%; align-self: center; cursor: pointer; position: relative; }
  .body :global(.taskref.done .tbox) { background: var(--accent); border-color: var(--accent); }
  .body :global(.taskref.done .tbox::after) { content: ""; position: absolute; left: 0.25rem; top: 0.0625rem; width: 0.25rem; height: 0.5rem; border: solid #fff; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
  .body :global(.taskref.done > span:last-child) { color: var(--muted); text-decoration: line-through; }
  .body :global(.mention) { background: color-mix(in srgb, var(--accent) 14%, var(--bg)); border-radius: 0.4rem; padding: 0.0625rem 0.375rem; }
  .body :global(a) { color: var(--accent); }
  .body :global(.hljs-comment), .body :global(.hljs-quote) { color: #9a9aa1; }
  .body :global(.hljs-keyword), .body :global(.hljs-selector-tag), .body :global(.hljs-built_in) { color: #8fc3ff; }
  .body :global(.hljs-string), .body :global(.hljs-attr), .body :global(.hljs-addition) { color: #7fdc9a; }
  .body :global(.hljs-number), .body :global(.hljs-literal), .body :global(.hljs-title), .body :global(.hljs-name) { color: #ffb340; }
  .body :global(.hljs-deletion) { color: #ff6961; }
  .body :global(img) { max-width: 100%; height: auto; border-radius: 0.5rem; display: block; margin: 0.5rem 0; }
  .body :global(img[data-reveal="wait"]) { clip-path: inset(0 0 100% 0); }
  .body :global(img[data-reveal="go"]) { animation: img-reveal 450ms var(--ease-out); }
  @keyframes img-reveal { from { clip-path: inset(0 0 100% 0); } to { clip-path: inset(0 0 0 0); } }
  .body :global(img.ProseMirror-selectednode), .body :global(.attach.ProseMirror-selectednode) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .body :global(a.attach) { display: flex; align-items: center; gap: 0.5rem; width: fit-content; max-width: 100%; margin: 0.5rem 0; padding: 0.5rem 0.875rem; border-radius: 0.6rem; background: var(--fill); border: 1px solid var(--line); color: var(--ink); text-decoration: none; overflow-wrap: anywhere; }
  .body :global(a.attach::before) { content: "⎘"; color: var(--muted); }
  /* slash menu and emoji picker live on <body> */
  :global(.pop) { position: fixed; z-index: 40; min-width: 16rem; max-width: 21.25rem; max-height: 21rem; overflow: hidden; padding: 0.375rem; border-radius: 14px; background: var(--bg); border: 1px solid var(--line); box-shadow: 0 14px 36px rgba(0,0,0,.18), 0 0 0 1px rgba(0,0,0,.06); display: flex; flex-direction: column; }
  :global(.pop .lst) { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--ink) 25%, transparent) transparent; display: grid; gap: 1px; min-height: 0; }
  :global(.pop button) { display: flex; align-items: center; gap: 0.75rem; padding: 0.375rem 0.625rem; border-radius: 9px; font-size: 0.875rem; width: 100%; }
  :global(.pop button.on) { background: var(--sel); }
  :global(.pop .ic) { width: 2.125rem; height: 2.125rem; display: grid; place-items: center; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); font-weight: 600; flex: none; }
  :global(.pop .tx) { display: grid; min-width: 0; text-align: left; }
  :global(.pop .lb) { font-weight: 600; }
  :global(.pop .sb) { font-size: 0.75rem; color: var(--muted); }
  :global(.pop .gh) { font-size: 0.6875rem; font-weight: 700; color: var(--muted); letter-spacing: 0.03em; text-transform: uppercase; padding: 0.5rem 0.625rem 0.25rem; }
  :global(.pop .ft) { font-size: 0.6875rem; color: var(--muted); border-top: 1px solid var(--line); margin-top: 0.25rem; padding: 0.5rem 0.625rem 0.25rem; white-space: pre; flex: none; }
  :global(.pop .ht) { margin-left: auto; color: var(--muted); font-size: 0.75rem; }
</style>
