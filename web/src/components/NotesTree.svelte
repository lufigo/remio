<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { collapse } from "../lib/motion";
  import { notes } from "../lib/notes.svelte";
  import { descendsFrom, type Coll, type NNode } from "../lib/notes-tree";
  import { store, type MenuItem } from "../lib/store.svelte";
  import ListIcon from "./ListIcon.svelte";
  import Icon from "./Icon.svelte";

  type Entry = { id: string; kind: "collection" | "folder" | "note"; name: string; depth: number; collectionId: string; role: Coll["role"]; color?: string | null; icon?: string | null };
  type Zone = "before" | "after" | "into";

  $effect(() => { notes.ensure(); });
  let hint = $state<{ id: string; zone: Zone } | null>(null);
  let cancelled = false;

  const entryOf = (n: NNode, depth: number): Entry => ({ id: n.id, kind: n.kind, name: n.title, icon: n.icon, color: n.color, depth, collectionId: n.collection_id, role: notes.collectionOf(n)?.role ?? "viewer" });
  const collEntry = (c: Coll): Entry => ({ id: c.id, kind: "collection", name: c.name, depth: 0, collectionId: c.id, role: c.role, color: c.color, icon: c.icon });
  const writable = (e: Entry) => e.role !== "viewer";

  function menu(e: Entry): MenuItem[] {
    const add = (parent: string | null): MenuItem[] => [
      { label: t("newNote"), icon: "newnote", kbd: "N", run: () => notes.createNode(e.collectionId, parent, "note") },
      { label: t("newFolder"), icon: "newfolder", run: () => notes.createNode(e.collectionId, parent, "folder") },
    ];
    const templates = (): MenuItem[] => notes.nodes.filter((n) => n.template && n.kind === "note" && n.collection_id === e.collectionId).slice(0, 8)
      .map((n) => ({ label: t("fromTemplate", n.title || t("untitled")), icon: "newtemplate" as const, run: () => void notes.fromTemplate(n.id, e.kind === "collection" ? null : e.id) }));
    const coll = notes.collections.find((c) => c.id === e.id);
    const node = notes.node(e.id);
    const members: MenuItem = { label: e.role === "owner" ? t("share") : t("membersAction"), icon: "share", run: () => notes.openShare({ kind: "collection", id: e.id }) };
    const exp: MenuItem = { label: t("exportMd"), icon: "download", run: () => void notes.exportMd(e.kind === "collection" ? "collection" : "node", e.id) };
    const imp: MenuItem = { label: t("importMd"), icon: "upload", run: () => notes.importMd(e.collectionId, e.kind === "collection" ? null : e.id) };
    if (!writable(e)) return e.kind === "collection" ? [exp, members, { label: t("leaveCollection"), icon: "leave", danger: true, run: () => void notes.leave({ kind: "collection", id: e.id }) }] : [];
    // what is done often first, the rest behind More, delete apart at the end (Hick)
    const look: MenuItem = { label: t("lookIconColor"), icon: "palette", run: () => (notes.styleId = e.id) };
    const rename: MenuItem = { label: t("rename"), icon: "edit", kbd: "F2", run: () => (e.kind === "note" ? store.go({ kind: "notes", id: e.id }) : (notes.renaming = e.id)) };
    const move: MenuItem = { label: t("moveTo"), icon: "move", run: () => (notes.moving = e.id) };
    const dup: MenuItem = { label: t("duplicate"), icon: "copy", run: () => node && void notes.duplicate(node) };
    if (e.kind === "collection") {
      const own = e.role === "owner";
      return [...add(null), ...templates(), "sep" as const, members, ...(own ? [{ label: t("rename"), icon: "edit", kbd: "F2", run: () => (notes.renaming = e.id) }] : []),
        { more: [...(own ? [look] : []), imp, exp] }, "sep" as const,
        own ? { label: t("deleteCollection"), icon: "trash", danger: true, run: () => coll && notes.removeCollection(coll) }
          : { label: t("leaveCollection"), icon: "leave", danger: true, run: () => void notes.leave({ kind: "collection", id: e.id }) }];
    }
    const del: MenuItem = { label: t("deleteNode"), icon: "trash", danger: true, run: () => node && notes.removeNode(node) };
    if (e.kind === "folder") return [...add(e.id), ...templates(), "sep" as const, rename, move, { more: [{ label: t("share"), icon: "share", run: () => notes.openShare({ kind: "folder", id: e.id }) }, look, dup, imp, exp] }, "sep" as const, del];
    return [{ label: t("share"), icon: "share", run: () => notes.openShare({ kind: "note", id: e.id }) }, rename, move, dup,
      { more: [{ label: node?.template ? t("unmarkTemplate") : t("markTemplate"), icon: "newtemplate", run: () => node && notes.setTemplate(node, !node.template) }, look, exp] },
      "sep" as const, del];
  }
  const ctx = (ev: MouseEvent, e: Entry) => { const items = menu(e); if (items.length) store.openMenu(ev, items); else ev.preventDefault(); };
  const addMenu = (ev: MouseEvent, e: Entry) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    store.menu = { x: r.left, y: r.bottom + 4, items: menu(e).filter((i) => i === "sep" || "more" in i ? false : i.icon.startsWith("new")) };
  };

  function click(e: Entry) {
    if (e.kind === "note") store.go({ kind: "notes", id: e.id }); else notes.toggle(e.id);
  }
  function key(ev: KeyboardEvent, e: Entry) {
    const n = notes.node(e.id);
    if (!ev.altKey && !ev.metaKey && !ev.ctrlKey && writable(e)) {
      if (ev.key === "F2") { ev.preventDefault(); if (e.kind === "note") store.go({ kind: "notes", id: e.id }); else notes.renaming = e.id; return; }
      if ((ev.key === "n" || ev.key === "N") && !ev.shiftKey) { ev.preventDefault(); notes.createNode(e.collectionId, e.kind === "folder" || e.kind === "collection" ? (e.kind === "folder" ? e.id : null) : n?.parent_id ?? null, "note"); return; }
    }
    if (!ev.altKey || !n || !writable(e) || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) return;
    ev.preventDefault();
    notes.nudge(n, ev.key === "ArrowUp" ? -1 : 1);
  }

  // ---- drag and drop: the row's height decides before / into / after ----
  function over(ev: DragEvent, e: Entry) {
    const drag = notes.dragId;
    if (!drag || !writable(e) || (e.kind !== "collection" && descendsFrom(notes.nodes, e.id, drag))) return;
    ev.preventDefault();
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (ev.clientY - r.top) / r.height;
    const zone: Zone = e.kind === "collection" ? "into" : e.kind === "folder" ? (y < 0.25 ? "before" : y > 0.75 ? "after" : "into") : y < 0.5 ? "before" : "after";
    if (hint?.id !== e.id || hint.zone !== zone) hint = { id: e.id, zone };
  }
  function drop(ev: DragEvent, e: Entry) {
    ev.preventDefault();
    const zone = hint?.id === e.id ? hint.zone : null, id = notes.dragId;
    hint = null; notes.dragId = null;
    if (!zone || !id) return;
    const others = (c: string, p: string | null) => notes.kids(c, p).filter((x) => x.id !== id);
    if (e.kind === "collection") return notes.move(id, e.id, null, others(e.id, null).length);
    const n = notes.node(e.id)!;
    if (zone === "into") return notes.move(id, n.collection_id, n.id, others(n.collection_id, n.id).length);
    const at = others(n.collection_id, n.parent_id).findIndex((x) => x.id === n.id);
    notes.move(id, n.collection_id, n.parent_id, zone === "before" ? at : at + 1);
  }
  const end = () => { hint = null; notes.dragId = null; };

  function commit(ev: FocusEvent, e: Entry) {
    const v = (ev.currentTarget as HTMLInputElement).value;
    if (cancelled) { cancelled = false; notes.renaming = null; return; }
    if (e.kind === "collection") notes.renameCollection(e.id, v); else notes.renameNode(e.id, v);
  }
  const selectAll = (el: HTMLInputElement) => { el.focus(); el.select(); };
</script>

{#snippet branch(collectionId: string, parentId: string | null, depth: number)}
  {#each notes.kids(collectionId, parentId) as n (n.id)}
    {@render item(entryOf(n, depth))}
  {/each}
{/snippet}

{#snippet item(e: Entry)}
  {@const isOpen = e.kind !== "note" && notes.isOpen(e.id)}
  {@const editing = notes.renaming === e.id}
  {@const cur = e.kind === "note" && store.view.kind === "notes" && store.view.id === e.id}
  <li out:collapse|local>
    <div class="row" class:cur class:drag={notes.dragId === e.id} class:into={hint?.id === e.id && hint.zone === "into"}
      class:before={hint?.id === e.id && hint.zone === "before"} class:after={hint?.id === e.id && hint.zone === "after"}
      style:padding-left="{0.25 + e.depth}rem" role="presentation"
      draggable={e.kind !== "collection" && writable(e) && !editing}
      ondragstart={(ev) => { notes.dragId = e.id; ev.dataTransfer!.effectAllowed = "move"; ev.dataTransfer!.setData("text/plain", e.id); }}
      ondragover={(ev) => over(ev, e)} ondragleave={() => { if (hint?.id === e.id) hint = null; }} ondrop={(ev) => drop(ev, e)} ondragend={end}
      oncontextmenu={(ev) => ctx(ev, e)}>
      {#if editing}
        <input class="rn" value={e.name} maxlength="200" aria-label={t("rename")} {@attach selectAll} onblur={(ev) => commit(ev, e)}
          onkeydown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); else if (ev.key === "Escape") { cancelled = true; ev.currentTarget.blur(); } }} />
      {:else}
        <button class="si" aria-expanded={e.kind === "note" ? undefined : isOpen} aria-current={cur ? "page" : undefined} onclick={() => click(e)} onkeydown={(ev) => key(ev, e)}>
          {#if e.kind === "note"}<span class="sp"></span>{:else}<span class="chev" class:open={isOpen}><Icon name="chev" size={14} /></span>{/if}
          {#if e.kind === "collection"}<i class="badge" style:background={e.color ?? "#8e8e93"}>{#if e.icon}<ListIcon name={e.icon} size={14} />{:else}<Icon name="notebook" size={14} />{/if}</i>
          {:else}<span class="ni" style:color={e.color ?? undefined}>{#if e.icon}<ListIcon name={e.icon} size={18} />{:else}<Icon name={e.kind === "folder" ? "folder" : notes.node(e.id)?.template ? "newtemplate" : "file"} size={18} />{/if}</span>{/if}
          <span class="name" class:ph={!e.name}>{e.name || t("untitled")}</span>
        </button>
        {#if e.kind !== "note" && writable(e)}<button class="add" aria-label={t("addInside")} onclick={(ev) => addMenu(ev, e)}><Icon name="plus" size={14} /></button>{/if}
      {/if}
    </div>
    {#if isOpen}<ul>{@render branch(e.collectionId, e.kind === "collection" ? null : e.id, e.depth + 1)}</ul>{/if}
  </li>
{/snippet}

<button class="search" onclick={() => (store.globalSearch = true)} aria-label={t("globalSearch")}><Icon name="search" size={16} /><span class="ph">{t("notesSearchPh")}</span><kbd aria-hidden="true">⌘K</kbd></button>

<h2 class="sech">{t("collections")}<button class="plus" aria-label={t("newCollection")} onclick={() => notes.createCollection()}><Icon name="plus" size={14} /></button></h2>
<ul class="tree">
  {#each notes.sortedCollections as c (c.id)}{@render item(collEntry(c))}{/each}
</ul>
{#if notes.loaded && !notes.collections.length}<p class="none">{t("notesNone")}</p>{/if}


{#if notes.shared.length}
  <h2 class="sh">{t("sharedWithMe")}</h2>
  <ul class="tree">
    {#each notes.shared as s (s.id)}
      <li out:collapse|local>
        <div class="row" class:cur={store.view.kind === "notes" && store.view.id === s.id} role="presentation"
          oncontextmenu={(ev) => store.openMenu(ev, [{ label: t("leaveNote"), icon: "leave", danger: true, run: () => void notes.leave({ kind: "note", id: s.id }) }])}>
          <button class="si" onclick={() => store.go({ kind: "notes", id: s.id })} aria-current={store.view.kind === "notes" && store.view.id === s.id ? "page" : undefined}>
            <span class="sp"></span><Icon name="file" size={18} /><span class="name" class:ph={!s.title}>{s.title || t("untitled")}</span>
          </button>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<div class="foot">
<button class="si trash" class:cur={store.view.kind === "notes-mentions"} onclick={() => store.go({ kind: "notes-mentions" })}>
  <Icon name="mention" size={18} /><span class="name">{t("mentions")}</span>{#if notes.mentions.length}<span class="cnt">{notes.mentions.length}</span>{/if}
</button>
<button class="si trash" class:cur={store.view.kind === "notes-trash"} onclick={() => store.go({ kind: "notes-trash" })}>
  <Icon name="trash" size={18} /><span class="name">{t("trash")}</span>{#if notes.trashCount}<span class="cnt">{notes.trashCount}</span>{/if}
</button>
</div>

<style>
  .cnt{margin-left:auto;font-size:0.75rem;color:var(--muted)}
  .search{display:flex;align-items:center;gap:0.5rem;width:100%;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:0.4375rem 0.625rem;color:var(--muted);font-size:0.875rem;margin:0 0 0.375rem;text-align:left}
  .search .ph{flex:1}
  .search kbd{font:inherit;font-size:0.6875rem;background:var(--fill);border-radius:5px;padding:1px 6px}
  @media (hover:hover) and (pointer:fine){.search:hover{border-color:var(--muted)}}
  h2.sh{margin-top:1rem}
  h2.sech{display:flex;align-items:center;margin:1rem 0.375rem 0.25rem}
  .plus{margin-left:auto;width:24px;height:24px;border-radius:7px;display:grid;place-items:center;color:var(--muted)}
  @media (hover:hover) and (pointer:fine){.plus:hover{background:color-mix(in srgb,var(--ink) 8%,transparent)}}
  h2{font-size:0.75rem;font-weight:600;color:var(--muted);margin:0.25rem 0.375rem 0.375rem}
  ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:1px}
  li{transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
  @starting-style{li{opacity:0;transform:translateY(-4px)}}
  .row{display:flex;align-items:center;border-radius:9px;position:relative;padding-right:0.25rem;transition:background-color 140ms ease}
  .row.cur{background:color-mix(in srgb,var(--accent) 12%,transparent)}.row.cur .name{font-weight:600}
  .row.drag{opacity:.4}
  .row.into{background:var(--sel);box-shadow:inset 0 0 0 2px var(--accent)}
  .row.before::before,.row.after::after{content:"";position:absolute;left:0.5rem;right:0.5rem;height:2px;border-radius:1px;background:var(--accent)}
  .row.before::before{top:-1px}
  .row.after::after{bottom:-1px}
  @media (hover:hover) and (pointer:fine){.row:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}.row:hover .add{opacity:1}}
  .si{flex:1;display:flex;align-items:center;gap:0.5rem;min-width:0;padding:0.375rem 0.25rem;border-radius:9px;font-size:0.875rem;font-weight:500}
  .si:active{transform:scale(.98)}
  .chev,.sp{width:14px;height:14px;display:grid;place-items:center;flex:none;color:var(--muted)}
  .chev{transition:transform 140ms var(--ease-out)}
  .chev.open{transform:rotate(90deg)}
  .badge{width:22px;height:22px;border-radius:7px;display:grid;place-items:center;color:#fff;flex:none;font-style:normal}
  .badge :global(svg){stroke:#fff}
  .ni{display:grid;color:var(--muted)}
  .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
  .name.ph{color:var(--muted)}
  .add{opacity:0;width:24px;height:24px;border-radius:7px;display:grid;place-items:center;color:var(--muted);flex:none}
  .add:focus-visible{opacity:1}
  /* small buttons: the area around them takes the click too (Fitts), nothing moves */
  .add,.plus{position:relative}
  .add::before,.plus::before{content:"";position:absolute;inset:-6px}
  @media (pointer:coarse){.add::before,.plus::before{inset:-10px}}
  @media (pointer:coarse){.add{opacity:1}}
  .rn{flex:1;margin:0.125rem 0;padding:0.25rem 0.5rem}
  .none{color:var(--muted);font-size:0.8125rem;margin:0.5rem 0.375rem}
  .foot{margin-top:auto;padding-top:0.5rem;display:grid;gap:1px;flex:none}
  .trash{flex:none;margin-top:0.25rem;color:var(--muted);padding:0.4375rem 0.5rem;width:100%}
  .trash.cur{background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--ink);font-weight:600}
  @media (prefers-reduced-motion:reduce){.si:active{transform:none}@starting-style{li{transform:none}}}
</style>
