<script lang="ts">
  import { tick } from "svelte";
  import { t } from "../lib/i18n.svelte";
  import { collapse } from "../lib/motion";
  import { notes } from "../lib/notes.svelte";
  import type { NCollection, NNode } from "../lib/notes-tree";
  import { store, type MenuItem } from "../lib/store.svelte";
  import Icon from "./Icon.svelte";
  import ModuleSwitch from "./ModuleSwitch.svelte";
  import SideFooter from "./SideFooter.svelte";

  let { onsearch }: { onsearch: () => void } = $props();
  let addingCollection = $state(false);
  let drop = $state<string | null>(null); // id of the folder or collection under the dragged item
  let dragId: string | null = null;
  let dragging = $state<string | null>(null); // the row being dragged, drawn dimmed
  const view = $derived(store.view);
  const curId = $derived(view.kind === "notes" && view.page === "note" ? view.id : null);
  const trashCur = $derived(view.kind === "notes" && view.page === "trash");

  const nodeMenu = (n: NNode): MenuItem[] => [
    ...(n.kind === "folder" ? [
      { label: t("n_newNote"), icon: "fileplus", run: () => void notes.createNode(n.collection_id, n.id, "note") },
      { label: t("n_newFolder"), icon: "folderplus", run: () => void notes.createNode(n.collection_id, n.id, "folder") },
      "sep" as const,
    ] : []),
    { label: t("n_rename"), icon: "edit", run: () => { notes.renaming = n.id; } },
    "sep",
    { label: t(n.kind === "note" ? "n_deleteNote" : "n_deleteFolder"), icon: "trash", danger: true, run: () => void notes.deleteNode(n) },
  ];
  const collectionMenu = (c: NCollection): MenuItem[] => [
    { label: t("n_newNote"), icon: "fileplus", run: () => void notes.createNode(c.id, null, "note") },
    { label: t("n_newFolder"), icon: "folderplus", run: () => void notes.createNode(c.id, null, "folder") },
    "sep",
    { label: t("n_rename"), icon: "edit", run: () => { notes.renaming = c.id; } },
    "sep",
    { label: t("n_deleteCollection"), icon: "trash", danger: true, run: () => void notes.deleteCollection(c) },
  ];

  const focusIn = (el: HTMLInputElement) => { void tick().then(() => { el.focus(); el.select(); }); };
  const dragStart = (e: DragEvent, id: string) => { dragId = id; dragging = id; e.dataTransfer?.setData("text/plain", id); if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"; };
  const over = (e: DragEvent, id: string) => { if (dragId) { e.preventDefault(); drop = id; } };
  function dropOn(e: DragEvent, collectionId: string, parentId: string | null) {
    e.preventDefault();
    const id = dragId; dragId = null; dragging = null; drop = null;
    if (id) void notes.move(id, collectionId, parentId);
  }
  function submitCollection(e: SubmitEvent) {
    e.preventDefault();
    const input = (e.currentTarget as HTMLFormElement).elements.namedItem("name") as HTMLInputElement;
    const name = input.value.trim();
    addingCollection = false;
    if (name) void notes.createCollection(name);
  }
</script>

{#snippet row(n: NNode, depth: number)}
  {@const isFolder = n.kind === "folder"}
  {@const kids = isFolder ? notes.children(n.collection_id, n.id) : []}
  <li out:collapse|local>
    <div class="tn" class:cur={curId === n.id} class:dragging={dragging === n.id} class:drop={drop === n.id} style:--d={depth}
      draggable="true" role="treeitem" tabindex="-1" aria-selected={curId === n.id} aria-expanded={isFolder ? notes.isOpen(n.id) : undefined}
      ondragstart={(e) => dragStart(e, n.id)} ondragend={() => { dragId = null; dragging = null; drop = null; }}
      ondragover={isFolder ? (e) => over(e, n.id) : undefined} ondragleave={() => { if (drop === n.id) drop = null; }}
      ondrop={isFolder ? (e) => dropOn(e, n.collection_id, n.id) : undefined}
      oncontextmenu={(e) => store.openMenu(e, nodeMenu(n))}>
      {#if isFolder}
        <button class="ch" class:open={notes.isOpen(n.id)} aria-label={n.name} onclick={() => notes.toggle(n.id)}><Icon name="chevright" size={14} /></button>
      {:else}<span class="ch"></span>{/if}
      {#if notes.renaming === n.id}
        <Icon name={isFolder ? "folder" : "file"} size={18} />
        <input class="rn" value={n.name} maxlength="200" aria-label={t("n_rename")} use:focusIn onblur={(e) => void notes.renameNode(n.id, e.currentTarget.value)}
          onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { notes.renaming = null; } }} />
      {:else}
        <button class="nm" onclick={() => (isFolder ? notes.toggle(n.id) : notes.go(n.id))}><Icon name={isFolder ? "folder" : "file"} size={18} /><span>{n.name}</span></button>
      {/if}
    </div>
    {#if isFolder && notes.isOpen(n.id) && kids.length}
      <ul role="group" out:collapse|local>{#each kids as k (k.id)}{@render row(k, depth + 1)}{/each}</ul>
    {/if}
  </li>
{/snippet}

<nav class="side" aria-label={t("sidebar")}>
  <ModuleSwitch current="notes" />
  <button class="sbs" onclick={onsearch}><Icon name="search" size={16} />{t("g_search")}<kbd>⌘K</kbd></button>

  <div class="sech"><h2>{t("n_collections")}</h2><button class="plus" aria-label={t("n_newCollection")} onclick={() => (addingCollection = true)}><Icon name="plus" size={16} /></button></div>
  <ul role="tree" aria-label={t("n_collections")}>
    {#each notes.collections as c (c.id)}
      {@const kids = notes.children(c.id, null)}
      <li>
        <div class="tn" class:drop={drop === c.id} style:--d="0" role="treeitem" tabindex="-1" aria-selected="false" aria-expanded={notes.isOpen(c.id)}
          ondragover={(e) => over(e, c.id)} ondragleave={() => { if (drop === c.id) drop = null; }} ondrop={(e) => dropOn(e, c.id, null)}
          oncontextmenu={(e) => store.openMenu(e, collectionMenu(c))}>
          <button class="ch" class:open={notes.isOpen(c.id)} aria-label={c.name} onclick={() => notes.toggle(c.id)}><Icon name="chevright" size={14} /></button>
          {#if notes.renaming === c.id}
            <i class="cb" style:background={c.color}><Icon name="file" size={13} /></i>
            <input class="rn" value={c.name} maxlength="200" aria-label={t("n_rename")} use:focusIn onblur={(e) => void notes.renameCollection(c.id, e.currentTarget.value)}
              onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { notes.renaming = null; } }} />
          {:else}
            <button class="nm" onclick={() => notes.toggle(c.id)}><i class="cb" style:background={c.color}><Icon name="file" size={13} /></i><span>{c.name}</span></button>
          {/if}
        </div>
        {#if notes.isOpen(c.id)}
          <ul role="group" out:collapse|local>
            {#each kids as k (k.id)}{@render row(k, 1)}{/each}
            {#if !kids.length}<li class="none">{t("n_empty")}</li>{/if}
          </ul>
        {/if}
      </li>
    {/each}
  </ul>
  {#if addingCollection}
    <form class="newc" onsubmit={submitCollection}>
      <input name="name" placeholder={t("n_collectionPh")} aria-label={t("n_collectionPh")} maxlength="200" use:focusIn onblur={(e) => { if (!e.currentTarget.value.trim()) addingCollection = false; }}
        onkeydown={(e) => { if (e.key === "Escape") addingCollection = false; }} />
    </form>
  {/if}

  <button class="tn trash" class:cur={trashCur} onclick={() => store.go({ kind: "notes", page: "trash", id: null })}>
    <span class="ch"></span><Icon name="trash" size={18} /><span class="nm2">{t("n_trash")}</span><span class="c">{notes.trash.length || ""}</span>
  </button>
  <SideFooter />
</nav>

<style>
  .side{background:var(--side);border-right:1px solid var(--line);padding:1rem 0.875rem;display:flex;flex-direction:column;overflow:auto;min-height:0}
  .sbs{display:flex;align-items:center;gap:0.5rem;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:0.4375rem 0.625rem;color:var(--muted);font-size:0.875rem;margin-bottom:0.375rem;width:100%;text-align:left}
  .sbs kbd{margin-left:auto;font:inherit;font-size:0.6875rem;background:var(--fill);border-radius:5px;padding:1px 6px}
  .sech{display:flex;align-items:center;margin:1rem 0.375rem 0.25rem}
  h2{font-size:0.75rem;font-weight:600;color:var(--muted);margin:0}
  .plus{margin-left:auto;width:24px;height:24px;border-radius:7px;display:grid;place-items:center;color:var(--muted)}
  ul{list-style:none;margin:0;padding:0;transition:opacity 150ms var(--ease-out),transform 150ms var(--ease-out)}
  /* a folder opening: its children fade in from just above, closing is the collapse exit */
  @starting-style{ul[role="group"]{opacity:0;transform:translateY(-4px)}}
  .none{color:var(--muted);font-size:0.8125rem;padding:0.25rem 0.5rem 0.25rem calc(0.5rem + 2.25rem)}
  .tn{display:flex;align-items:center;gap:0.375rem;padding:0 0.5rem 0 calc(0.25rem + var(--d, 0) * 1rem);border-radius:9px;min-height:32px;font-size:0.875rem;font-weight:500;width:100%;text-align:left}
  .tn.cur{background:color-mix(in srgb,var(--accent) 12%,transparent);font-weight:600}
  .tn{transition:background-color 120ms ease,box-shadow 120ms ease,opacity 120ms ease}
  .tn.dragging{opacity:.45}
  .tn.drop{background:color-mix(in srgb,var(--accent) 14%,transparent);box-shadow:inset 0 0 0 2px var(--accent)}
  @media (hover:hover) and (pointer:fine){.tn:not(.cur):not(.drop):hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}}
  .ch{width:18px;height:22px;display:grid;place-items:center;color:var(--muted);flex:none;transition:transform 140ms var(--ease-out)}
  .ch.open{transform:rotate(90deg)}
  .nm{display:flex;align-items:center;gap:0.4375rem;flex:1;min-width:0;padding:0.3125rem 0;text-align:left}
  .nm span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nm :global(.i){color:var(--muted)}
  .rn{flex:1;min-width:0;font:inherit;padding:0.125rem 0.375rem;border:1px solid var(--accent);border-radius:6px;background:var(--bg);outline:none}
  .cb{width:22px;height:22px;border-radius:7px;display:grid;place-items:center;color:#fff;flex:none}
  .cb :global(.i){color:#fff}
  .trash{margin-top:0.5rem}
  .trash :global(.i){color:var(--muted)}
  .nm2{flex:1}
  .c{color:var(--muted);font-size:0.75rem}
  .newc input{width:100%;font:inherit;padding:0.375rem 0.625rem;border:1px solid var(--accent);border-radius:9px;background:var(--bg);outline:none;margin-top:0.25rem}
  @media (max-width:760px){
    .side{position:fixed;inset:0 18% 0 0;z-index:8;max-height:none;transform:translateX(-102%);transition:transform 220ms var(--ease-out);box-shadow:4px 0 24px rgba(0,0,0,.25)}
    :global(.app.navopen) .side{transform:none}
    .tn{min-height:44px}
  }
  @media (max-width:760px) and (prefers-reduced-motion:reduce){.side{transition:none}}
  @media (prefers-reduced-motion:reduce){@starting-style{ul[role="group"]{transform:none}}.ch{transition:none}}
</style>
