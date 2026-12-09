<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { notes } from "../lib/notes.svelte";

  $effect(() => { notes.ensure(); void notes.loadTrash(); });
  const TRASH_DAYS = 30; // D-015
  const ago = (iso: string) => {
    const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
    const left = Math.max(0, TRASH_DAYS - d);
    return t("deletedAgo", d === 0 ? "0" : t("days", String(d)), t("days", String(left)));
  };
  const where = (id: string) => notes.collections.find((c) => c.id === id)?.name ?? "";
  const empty = $derived(!notes.trash.collections.length && !notes.trash.nodes.length);
</script>

<section class="main">
  <h1>{t("trash")}</h1>
  <p class="hint">{t("notesTrashHint")}</p>
  {#if notes.trash.collections.length}
    <h2>{t("trashCollections")}</h2>
    <ul>
      {#each notes.trash.collections as c (c.id)}
        <li><div class="what"><span class="title">{c.name}</span><span class="meta">{ago(c.deleted_at)}</span></div>
          <button class="btn" onclick={() => void notes.restore("collections", c.id)}>{t("restore")}</button></li>
      {/each}
    </ul>
  {/if}
  {#if notes.trash.nodes.length}
    <h2>{t("trashNodes")}</h2>
    <ul>
      {#each notes.trash.nodes as n (n.id)}
        <li><div class="what"><span class="title">{n.title || t("untitled")}</span><span class="meta">{ago(n.deleted_at)} · {where(n.collection_id)}</span></div>
          <button class="btn" onclick={() => void notes.restore("nodes", n.id)}>{t("restore")}</button></li>
      {/each}
    </ul>
  {/if}
  {#if empty}<p class="hint">{t("trashEmpty")}</p>{/if}
</section>

<style>
  .main{padding:1.625rem 2rem;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:0.75rem}
  h1{font-size:2.125rem;font-weight:800;letter-spacing:-.03em;margin-top:0.5rem}
  h2{font-size:0.8125rem;font-weight:700;color:var(--muted);margin-top:0.75rem;padding-bottom:0.375rem;border-bottom:1px solid var(--line)}
  .hint{color:var(--muted)}
  ul{list-style:none;margin:0;padding:0;display:grid}
  li{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:0.625rem 0.25rem;border-bottom:1px solid var(--line)}
  .what{display:grid;gap:2px;min-width:0}
  .title{overflow-wrap:anywhere}
  .meta{color:var(--muted);font-size:0.8125rem}
</style>
