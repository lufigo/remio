<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { collapse } from "../lib/motion";
  import { notes, type TrashRow } from "../lib/notes.svelte";
  import Icon from "./Icon.svelte";

  const left = (r: TrashRow) => t("n_trashLeft", t("days", String(Math.max(0, 30 - Math.floor((Date.now() - new Date(r.deleted_at).getTime()) / 86_400_000)))));
  const days = (r: TrashRow) => Math.max(0, 30 - Math.floor((Date.now() - new Date(r.deleted_at).getTime()) / 86_400_000));
</script>

<section class="main">
  <h1>{t("n_trash")}</h1>
  <p class="hint">{t("n_trashHint")}</p>
  <ul>
    {#each notes.trash as r (r.id)}
      <li out:collapse|local>
        <Icon name={r.kind === "note" ? "file" : "folder"} size={20} />
        <div class="what"><span class="title">{r.name}</span><span class="meta">{r.where_ ?? ""}</span></div>
        <span class="left" class:warn={days(r) <= 3}>{left(r)}</span>
        <button class="btn sm" onclick={() => void notes.restore(r.kind === "collection" ? "collection" : "node", r.id)}>{t("restore")}</button>
      </li>
    {/each}
  </ul>
  {#if notes.trash.length === 0}<p class="hint">{t("n_trashEmpty")}</p>{/if}
</section>

<style>
  .main{padding:1.625rem 2rem;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:0.75rem}
  .main{transition:opacity 140ms var(--ease-out)}
  @starting-style{.main{opacity:0}}
  h1{font-size:2.125rem;font-weight:800;letter-spacing:-.03em;margin:0.5rem 0 0}
  .hint{color:var(--muted);margin:0;max-width:40rem}
  ul{list-style:none;margin:0;padding:0}
  li{display:flex;align-items:center;gap:0.75rem;padding:0.6875rem 0.25rem;border-bottom:1px solid var(--line)}
  li :global(.i){color:var(--muted)}
  .what{display:grid;gap:2px;min-width:0;flex:1}
  .title{font-weight:600;overflow-wrap:anywhere}
  .meta,.left{color:var(--muted);font-size:0.8125rem}
  .left.warn{color:var(--red)}
</style>
