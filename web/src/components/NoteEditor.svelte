<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Editor } from "@tiptap/core";
  import { HocuspocusProvider } from "@hocuspocus/provider";
  import * as Y from "yjs";
  import { refresh } from "../lib/api";
  import { t } from "../lib/i18n.svelte";
  import { extensions, slashExtension, SLASH, type SlashState } from "../lib/note-editor";
  import { notes } from "../lib/notes.svelte";
  import { fold, pathOf, type NNode } from "../lib/notes-tree";
  import { store } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";

  let { node }: { node: NNode } = $props(); // keyed by id in Notes.svelte: one editor and one connection per open note
  let host: HTMLElement | undefined = $state();
  let editor: Editor | undefined = $state();
  let status = $state<"connecting" | "connected" | "disconnected">("connecting");
  let unsynced = $state(false);
  let others = $state(0);
  let empty = $state(true);
  let slash = $state<SlashState | null>(null);
  // svelte-ignore state_referenced_locally
  let title = $state(node.name);
  const collection = $derived(notes.collections.find((c) => c.id === node.collection_id));
  const readOnly = $derived(collection?.role === "viewer");
  const crumbs = $derived(pathOf(notes.nodes, node.id).slice(0, -1));
  const state_ = $derived(status !== "connected" ? (status === "connecting" ? "connecting" : "offline") : unsynced ? "saving" : "saved");

  $effect(() => { title = node.name; });

  onMount(() => {
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: `${location.origin.replace(/^http/, "ws")}/api/v1/notes/ws`, name: node.id, document: ydoc,
      token: "cookie", // the session cookie authenticates the handshake, the server checks Origin; any non-empty token makes the client send its auth message
    });
    provider.on("status", (e: { status: typeof status }) => { status = e.status; });
    provider.on("unsyncedChanges", () => { unsynced = provider.hasUnsyncedChanges; });
    provider.on("awarenessChange", () => { others = Math.max(0, (provider.awareness?.getStates().size ?? 1) - 1); });
    let retried = false;
    provider.on("authenticationFailed", async () => { // the access cookie may just have expired: refresh once, then reconnect
      if (retried) return;
      retried = true;
      if (await refresh()) { provider.disconnect(); await provider.connect(); retried = false; }
    });

    let index = 0;
    const filter = (q: string) => { const f = fold(q); return SLASH.filter((i) => !f || fold(t(`sl_${i.key}` as never)).includes(f) || i.key.includes(f)); };
    const pick = (i: number) => { const s = slash; if (s?.items[i]) s.items[i]!.run(s.props.editor, s.props.range); };
    const onKey = (key: string) => {
      if (!slash) return false;
      const n = slash.items.length;
      if (key === "ArrowDown" || key === "ArrowUp") { index = n ? (index + (key === "ArrowDown" ? 1 : n - 1)) % n : 0; slash = { ...slash, index }; return true; }
      if (key === "Enter" || key === "Tab") { pick(index); return true; }
      return false;
    };
    const slashExt = slashExtension(filter, (s) => { if (s) { index = Math.min(index, Math.max(0, s.items.length - 1)); slash = { ...s, index }; } else { slash = null; index = 0; } }, onKey);

    const ed = new Editor({
      element: host, editable: !readOnly, injectCSS: false,
      extensions: extensions({ ydoc, provider, me: t("n_otherWindow"), slash: slashExt }),
      editorProps: { attributes: { "aria-label": title || t("n_titlePh"), spellcheck: "true" } },
      onTransaction: ({ editor: e }) => { empty = e.isEmpty; },
    });
    editor = ed;
    return () => { ed.destroy(); provider.destroy(); ydoc.destroy(); };
  });

  function commitTitle() { void notes.renameNode(node.id, title); if (!title.trim()) title = node.name; }
  const menuDown = (e: MouseEvent) => e.preventDefault(); // keep the text selection when a toolbar button is pressed
  function slashAt() { editor?.chain().focus().insertContent("/").run(); }
  const label = (k: string) => t(`sl_${k}` as never), hint = (k: string) => t(`sl_${k}d` as never);
  // the menu opens at the caret; clientRect comes from ProseMirror
  const pos = $derived.by(() => {
    const r = slash?.props.clientRect?.();
    if (!r) return null;
    const h = Math.min(360, innerHeight * 0.5);
    return { x: Math.max(8, Math.min(r.left, innerWidth - 328)), y: r.bottom + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4 };
  });
</script>

<section class="main">
  <header class="etop">
    <div class="crumb">
      <Icon name="folder" size={16} />{collection?.name ?? ""}
      {#each crumbs as c (c.id)}<Icon name="chevright" size={14} /><span>{c.name}</span>{/each}
    </div>
    <span class="sp"></span>
    <span class="st" class:err={state_ === "offline"}><i class="led"></i>{t(state_ === "saved" ? "n_saved" : state_ === "saving" ? "n_saving" : state_ === "connecting" ? "n_connecting" : "n_offline")}</span>
    {#if readOnly}<span class="pres">{t("n_readOnly")}</span>{/if}
    {#if others > 0}<span class="pres"><span class="av sm" style:--c="var(--pink, #c0204a)">{(store.me?.display_name ?? "?").charAt(0).toUpperCase()}</span>{t("n_otherWindow")}</span>{/if}
  </header>
  <div class="scroll">
    <div class="page">
      <input class="nt" bind:value={title} placeholder={t("n_titlePh")} aria-label={t("n_titlePh")} maxlength="200" readonly={readOnly}
        onblur={commitTitle} onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); editor?.commands.focus("start"); } }} />
      <div class="body">
        <div class="ed" bind:this={host}></div>
        {#if empty}<p class="ph" aria-hidden="true">{t("n_blockPh")}</p>{/if}
      </div>
    </div>
  </div>
  {#if !readOnly}
    <div class="tools" role="toolbar" aria-label={t("n_insert")}>
      <button onmousedown={menuDown} onclick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} aria-label={label("h2")}><Icon name="h2" size={20} /></button>
      <button onmousedown={menuDown} onclick={() => editor?.chain().focus().toggleBold().run()} aria-label="Bold"><Icon name="bold" size={20} /></button>
      <button onmousedown={menuDown} onclick={() => editor?.chain().focus().toggleItalic().run()} aria-label="Italic"><Icon name="italic" size={20} /></button>
      <button onmousedown={menuDown} onclick={() => editor?.chain().focus().toggleBulletList().run()} aria-label={label("bullet")}><Icon name="list" size={20} /></button>
      <button onmousedown={menuDown} onclick={() => editor?.chain().focus().toggleTaskList().run()} aria-label={label("task")}><Icon name="checkbox" size={20} /></button>
      <button onmousedown={menuDown} onclick={slashAt} aria-label={t("n_insert")}><Icon name="plus" size={20} /></button>
    </div>
  {/if}
</section>

{#if slash && pos}
  <div class="slash" role="listbox" aria-label={t("n_insert")} style:left="{pos.x}px" style:top="{pos.y}px">
    {#each slash.items as it, i (it.key)}
      <button class="sli" class:sel={i === slash.index} role="option" aria-selected={i === slash.index} onmousedown={menuDown} onclick={() => it.run(slash!.props.editor, slash!.props.range)}>
        <span class="bx"><Icon name={it.icon as never} size={20} /></span><span><b>{label(it.key)}</b><small>{hint(it.key)}</small></span>
      </button>
    {/each}
    {#if !slash.items.length}<p class="none">{t("n_noMatch")}</p>{/if}
    <div class="ft">{t("n_slashHint")}</div>
  </div>
{/if}

<style>
  .main{display:flex;flex-direction:column;min-height:0;min-width:0;transition:opacity 140ms var(--ease-out)}
  @starting-style{.main{opacity:0}} /* switching notes happens often: a quiet fade, no movement */
  .etop{display:flex;align-items:center;gap:0.875rem;min-height:56px;padding:0 1.5rem;border-bottom:1px solid var(--line);font-size:0.8125rem;color:var(--muted);flex:none}
  .crumb{display:flex;align-items:center;gap:0.375rem;min-width:0;white-space:nowrap;overflow:hidden}
  .sp{flex:1}
  .st{display:flex;align-items:center;gap:0.375rem;font-size:0.75rem;white-space:nowrap}
  .led{width:7px;height:7px;border-radius:50%;background:var(--green)}
  .st.err .led{background:var(--red)}
  .pres{display:flex;align-items:center;gap:0.375rem;background:var(--fill);border-radius:99px;padding:0.1875rem 0.625rem 0.1875rem 0.1875rem;font-size:0.75rem;font-weight:600;color:var(--ink);white-space:nowrap}
  .pres:not(:has(.av)){padding-left:0.625rem}
  .scroll{overflow:auto;min-height:0;flex:1}
  .page{max-width:47.5rem;margin:0 auto;padding:2.5rem 2rem 6rem}
  .nt{display:block;width:100%;border:0;background:none;outline:none;font:inherit;font-size:2.5rem;font-weight:800;letter-spacing:-.03em;line-height:1.12;padding:0;margin-bottom:1.25rem}
  .body{position:relative}
  .ph{position:absolute;top:0;left:0;margin:0;color:var(--muted);pointer-events:none;font-size:1rem;line-height:1.6}
  .ed :global(.ProseMirror){outline:none;min-height:40vh;font-size:1rem;line-height:1.6;overflow-wrap:anywhere}
  .ed :global(.ProseMirror > *:first-child){margin-top:0}
  .ed :global(p){margin:0 0 0.625rem}
  .ed :global(h1){font-size:1.75rem;font-weight:800;letter-spacing:-.025em;margin:1.5rem 0 0.5rem}
  .ed :global(h2){font-size:1.4375rem;font-weight:700;letter-spacing:-.02em;margin:1.375rem 0 0.5rem}
  .ed :global(h3){font-size:1.1875rem;font-weight:700;margin:1.125rem 0 0.375rem}
  .ed :global(ul),.ed :global(ol){margin:0 0 0.625rem;padding-left:1.5rem}
  .ed :global(li > p){margin:0}
  .ed :global(ul[data-type="taskList"]){list-style:none;padding-left:0.125rem}
  .ed :global(ul[data-type="taskList"] li){display:flex;gap:0.625rem;align-items:flex-start;padding:0.125rem 0}
  .ed :global(ul[data-type="taskList"] li > label){flex:none;margin-top:0.3125rem}
  .ed :global(ul[data-type="taskList"] li > label input){width:1.125rem;height:1.125rem;accent-color:var(--accent);margin:0}
  .ed :global(ul[data-type="taskList"] li > div){flex:1;min-width:0}
  .ed :global(ul[data-type="taskList"] li[data-checked="true"] > div){color:var(--muted);text-decoration:line-through}
  .ed :global(blockquote){border-left:3px solid var(--line);margin:0.625rem 0;padding:0.125rem 0 0.125rem 1rem;color:var(--muted)}
  .ed :global(hr){border:0;border-top:1px solid var(--line);margin:1.125rem 0}
  .ed :global(code){font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.875em;background:var(--fill);border-radius:5px;padding:0.0625rem 0.3125rem}
  .ed :global(pre){background:#1c1c1e;color:#e5e5ea;border-radius:12px;padding:0.875rem 1rem;margin:0.625rem 0;overflow:auto}
  .ed :global(pre code){background:none;padding:0;color:inherit;font-size:0.8125rem}
  .ed :global(a){color:var(--accent)}
  .ed :global(div[data-callout]){display:flex;flex-direction:column;background:#fff6e0;color:#3a2a00;border-radius:12px;padding:0.75rem 0.875rem;margin:0.625rem 0}
  :global([data-theme="dark"]) .ed :global(div[data-callout]){background:#3a2f12;color:#f3e6c4}
  .ed :global(div[data-callout] > :last-child){margin-bottom:0}
  .ed :global(table){width:100%;border-collapse:collapse;margin:0.625rem 0;table-layout:fixed}
  .ed :global(th),.ed :global(td){border:1px solid var(--line);padding:0.5rem 0.75rem;text-align:left;vertical-align:top;position:relative}
  .ed :global(th){background:var(--side);font-weight:600;font-size:0.875rem}
  .ed :global(td > p),.ed :global(th > p){margin:0}
  .ed :global(.selectedCell){background:color-mix(in srgb,var(--accent) 14%,transparent)}
  .ed :global(div[data-type="details"]){display:flex;gap:0.375rem;margin:0.5rem 0}
  .ed :global(div[data-type="details"] > button){flex:none;width:1.5rem;height:1.75rem;display:grid;place-items:center;color:var(--muted)}
  .ed :global(div[data-type="details"] > button::before){content:"";border:solid currentColor;border-width:0 2px 2px 0;width:0.4375rem;height:0.4375rem;transform:rotate(-45deg);transition:transform 140ms var(--ease-out)}
  .ed :global(div[data-type="details"].is-open > button::before){transform:rotate(45deg)}
  .ed :global(div[data-type="details"] > div){flex:1;min-width:0}
  .ed :global(div[data-type="details"] summary){font-weight:600;list-style:none}
  .ed :global(div[data-type="detailsContent"]){display:none;padding:0.125rem 0 0.25rem}
  .ed :global(div[data-type="details"].is-open div[data-type="detailsContent"]){display:block}
  .ed :global(.caret){position:relative;border-left:2px solid var(--c);margin-left:-1px;margin-right:-1px;word-break:normal;pointer-events:none}
  .ed :global(.caret-label){position:absolute;bottom:100%;left:-2px;background:var(--c);color:#fff;font-size:0.6875rem;font-weight:600;line-height:1;padding:3px 6px;border-radius:5px 5px 5px 0;white-space:nowrap;user-select:none}
  .tools{display:none}
  .slash{position:fixed;z-index:25;width:20.5rem;max-height:min(22.5rem,50vh);overflow:auto;background:var(--bg);border-radius:14px;box-shadow:0 14px 36px rgba(0,0,0,.18),0 0 0 1px var(--line);padding:0.375rem}
  .sli{display:flex;align-items:center;gap:0.75rem;width:100%;text-align:left;padding:0.375rem 0.625rem;border-radius:9px}
  .sli.sel{background:color-mix(in srgb,var(--accent) 12%,transparent)}
  .bx{width:34px;height:34px;border-radius:8px;border:1px solid var(--line);display:grid;place-items:center;color:var(--ink);background:var(--bg);flex:none}
  .sli b{display:block;font-size:0.875rem;font-weight:600}
  .sli small{display:block;font-size:0.75rem;color:var(--muted)}
  .none{padding:0.5rem 0.625rem;color:var(--muted);margin:0}
  /* typed with "/", so frequent: a 100ms fade and 2% settle from where it opens */
  .slash{transition:opacity 100ms var(--ease-out),transform 100ms var(--ease-out);transform-origin:top left}
  @starting-style{.slash{opacity:0;transform:scale(.98)}}
  @media (prefers-reduced-motion:reduce){@starting-style{.slash{transform:none}}}
  .ft{border-top:1px solid var(--line);margin-top:0.25rem;padding:0.5rem 0.625rem 0.25rem;font-size:0.6875rem;color:var(--muted)}
  @media (prefers-reduced-motion:reduce){.tools button:active{transform:none}.ed :global(div[data-type="details"] > button::before){transition:none}}
  @media (max-width:760px){
    .etop{padding-left:3.5rem}
    .page{padding:1.25rem 1.125rem 5rem}
    .nt{font-size:1.875rem}
    .tools{display:flex;justify-content:space-around;border-top:1px solid var(--line);padding:0.25rem 0.5rem calc(0.25rem + env(safe-area-inset-bottom));background:var(--side);flex:none}
    .tools button{width:44px;height:44px;display:grid;place-items:center;border-radius:12px;transition:transform 120ms var(--ease-out),background-color 120ms ease}
    .tools button:active{transform:scale(.92);background:var(--fill)}
  }
</style>
