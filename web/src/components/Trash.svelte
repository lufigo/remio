<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import type { TrashItem } from "../lib/store.svelte";
  import { store } from "../lib/store.svelte";
  import Search from "./Search.svelte";

  const lists = $derived(store.trash.filter((x) => x.kind === "list"));
  const tasks = $derived(store.trash.filter((x) => x.kind === "task"));
  const ago = (x: TrashItem) => {
    const d = Math.floor((Date.now() - x.deletedAt) / 86_400_000);
    return t("deletedAgo", d === 0 ? "0" : t("days", String(d)), t("days", String(x.daysLeft)));
  };
  const restore = (x: TrashItem) => (x.kind === "list" ? store.restoreList(x.id) : store.restoreTask(x.id));
</script>

<section class="main">
  <Search />
  <h1>{t("trash")}</h1>
  <p class="hint">{t("trashHint")}</p>
  {#each [[t("trashLists"), lists], [t("trashTasks"), tasks]] as [label, items] (label)}
    {#if (items as TrashItem[]).length}
      <h2>{label}</h2>
      <ul>
        {#each items as TrashItem[] as x (x.id)}
          <li>
            <div class="what">
              <span class="title">{x.title}</span>
              <span class="meta">{ago(x)}{#if x.where} · {x.where}{/if}{#if x.kind === "list" && x.subtasks} · {t("withTasks", String(x.subtasks))}{:else if x.subtasks} · {t("withSubtasks", String(x.subtasks))}{/if}</span>
            </div>
            <button class="btn" onclick={() => restore(x)}>{t("restore")}</button>
          </li>
        {/each}
      </ul>
    {/if}
  {/each}
  {#if store.trash.length === 0}<p class="hint">{t("trashEmpty")}</p>{/if}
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
