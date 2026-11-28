<script lang="ts">
  import { addDays } from "../lib/dates";
  import { i18n, t } from "../lib/i18n.svelte";
  import type { Task } from "../lib/model";
  import { store } from "../lib/store.svelte";

  let { task, depth = 0, showList = false }: { task: Task; depth?: number; showList?: boolean } = $props();
  const listName = $derived(store.lists.find((l) => l.id === task.listId)?.name ?? "");
  const tags = $derived(store.tagsOf.get(task.id) ?? []);
  const who = $derived(store.sharedLists.has(task.listId) && task.assigneeId ? store.nameOf(task.listId, task.assigneeId) : "");
  const late = $derived(!task.completedAt && task.remindDate != null && task.remindDate < store.today);
  const when = $derived.by(() => {
    const d = task.remindDate;
    if (!d) return "";
    const base = d === store.today ? t("today") : d === addDays(store.today, 1) ? t("tomorrow")
      : new Intl.DateTimeFormat(i18n.lang, { day: "numeric", month: "short" }).format(new Date(`${d}T12:00:00`));
    return task.remindTime ? `${base} ${task.remindTime}` : base;
  });
</script>

<div class="row" class:sel={store.selectedId === task.id} class:done={!!task.completedAt} class:sub={depth > 0}>
  <button class="check" role="checkbox" aria-checked={!!task.completedAt} aria-label={t("completed")} onclick={() => store.toggleDone(task)}>
    {#if task.completedAt}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>{/if}
  </button>
  <button class="body" onclick={() => (store.selectedId = task.id)}>
    <span class="title">{#if task.recurring}<span class="rep" role="img" aria-label={t("repeat")}>↻</span>{/if}{#if task.urgent}<b class="urg" aria-label={t("urgent")}>!</b>{/if}{task.title}</span>
    {#if showList || when || task.flagged || tags.length || who}
      <span class="meta">
        {#if showList}<span>{listName}</span>{/if}
        {#if when}<span class:late>{when}</span>{/if}
        {#each tags as g (g.id)}<span class="tag">#{g.name}</span>{/each}
        {#if who}<span>→ {who}</span>{/if}
        {#if task.flagged}<span class="flag" aria-label={t("flagged")}>⚑</span>{/if}
      </span>
    {/if}
  </button>
</div>

<style>
  .row{display:flex;gap:12px;align-items:flex-start;padding:8px 10px;border-radius:10px}
  .row.sub{margin-left:30px}
  .row.sel{background:var(--fill)}
  .check{width:22px;height:22px;border-radius:50%;border:1.5px solid var(--check);flex:none;margin-top:1px;display:grid;place-items:center;transition:background-color 140ms ease,border-color 140ms ease,transform 120ms var(--ease-out)}
  .done .check{background:var(--accent);border-color:var(--accent)}
  .check svg{width:14px;height:14px;fill:none;stroke:#fff;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
  .body{flex:1;min-width:0;display:grid;gap:1px}
  .title{overflow-wrap:anywhere;transition:color 160ms ease}
  .done .title{color:var(--muted);text-decoration:line-through}
  .rep{color:var(--muted);margin-right:6px}
  .urg{color:var(--orange);margin-right:6px}
  .meta{display:flex;gap:10px;font-size:13px;color:var(--muted)}
  .late{color:var(--red)}
  .tag{color:var(--accent)}
  .flag{color:var(--orange)}
</style>
