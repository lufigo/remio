<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { exit } from "../lib/motion";
  import { notes } from "../lib/notes.svelte";
  import { descendsFrom } from "../lib/notes-tree";
  import Icon from "./Icon.svelte";

  const n = $derived(notes.node(notes.moving));
  const close = () => (notes.moving = null);
  type Row = { key: string; collectionId: string; parentId: string | null; depth: number; name: string; kind: "collection" | "folder"; here: boolean };
  // every collection you may edit and every folder in it, except the item itself, what is below it and where it already is
  const rows = $derived.by(() => {
    if (!n) return [] as Row[];
    const out: Row[] = [];
    const walk = (c: string, parent: string | null, depth: number) => {
      for (const f of notes.kids(c, parent)) {
        if (f.kind !== "folder" || descendsFrom(notes.nodes, f.id, n.id)) continue;
        out.push({ key: f.id, collectionId: c, parentId: f.id, depth, name: f.title || t("untitled"), kind: "folder", here: n.parent_id === f.id });
        walk(c, f.id, depth + 1);
      }
    };
    for (const c of notes.sortedCollections) {
      if (c.role === "viewer" || (c.id !== n.collection_id && !(c.role === "owner" && notes.collectionOf(n)?.role === "owner"))) continue; // between collections only the owner of both may move (server rule)
      out.push({ key: c.id, collectionId: c.id, parentId: null, depth: 0, name: c.name, kind: "collection", here: n.collection_id === c.id && !n.parent_id });
      walk(c.id, null, 1);
    }
    return out;
  });
  function pick(r: Row) {
    if (!n || r.here) return;
    notes.move(n.id, r.collectionId, r.parentId, notes.kids(r.collectionId, r.parentId).filter((x) => x.id !== n.id).length);
    close();
  }
</script>

<svelte:window onkeydown={(e) => { if (n && e.key === "Escape") close(); }} />
{#if n}
  <div class="back" out:exit role="presentation" onclick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div class="dlg" out:exit={{ scale: 0.97 }} role="dialog" aria-modal="true" aria-label={t("moveTitle", n.title || t("untitled"))}>
      <h2>{t("moveTitle", n.title || t("untitled"))}</h2>
      <ul>
        {#each rows as r (r.key)}
          <li><button class:here={r.here} disabled={r.here} onclick={() => pick(r)} style:padding-left="{0.5 + r.depth}rem">
            <Icon name={r.kind === "collection" ? "notebook" : "folder"} size={18} /><span class="name">{r.name}</span>{#if r.here}<Icon name="done" size={16} />{/if}
          </button></li>
        {:else}<li class="none">{t("moveNone")}</li>{/each}
      </ul>
      <div class="acts"><button class="btn" onclick={close}>{t("cancel")}</button></div>
    </div>
  </div>
{/if}

<style>
  .back{position:fixed;inset:0;background:rgba(0,0,0,.3);display:grid;place-items:center;z-index:30}
  .dlg{background:var(--bg);border-radius:16px;padding:1.25rem;width:min(24rem,calc(100vw - 1.5rem));max-height:80vh;display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:0.75rem}
  h2{font-size:1rem;margin:0;overflow-wrap:anywhere}
  ul{list-style:none;margin:0;padding:0;overflow:auto;display:grid;gap:1px;align-content:start}
  li button{display:flex;align-items:center;gap:0.5rem;width:100%;padding:0.4375rem 0.5rem;border-radius:9px;font-size:0.875rem;text-align:left}
  li button:disabled{color:var(--muted);cursor:default}
  .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  @media (hover:hover) and (pointer:fine){li button:not(:disabled):hover{background:var(--fill)}}
  li button:focus-visible{background:var(--fill)}
  .none{color:var(--muted);padding:0.5rem}
  .acts{display:flex;justify-content:flex-end}
</style>
